import { action, makeObservable, observable } from "mobx";
import { Observer } from "mobx-react";
import { Plugin, TextSelection } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { getEventTargetElement } from "@shared/editor/lib/eventTarget";
import type { WidgetProps } from "@shared/editor/lib/Extension";
import Extension from "@shared/editor/lib/Extension";
import type { MenuPosition } from "~/editor/components/BlockContextMenu";
import { BlockContextMenu } from "~/editor/components/BlockContextMenu";

/**
 * The elements that keep the menu of the browser: links, form controls,
 * media, tables, code and the blocks that are not text.
 */
const nativeTargets =
  "a, input, textarea, select, button, img, video, audio, td, th, pre, code, [data-interactive], [contenteditable='false']";

/**
 * Opens a menu with the actions for a block when it is right-clicked. The
 * menu of the browser stays for a selection, so that copying and spelling
 * suggestions keep working, for touch and pen, where a long press selects
 * text, and it opens anywhere with the Shift key held.
 */
export default class BlockContextMenuExtension extends Extension {
  constructor(options: Partial<object> = {}) {
    super(options);
    makeObservable(this);
  }

  @observable
  position: MenuPosition | undefined = undefined;

  get name() {
    return "block-context-menu";
  }

  get plugins(): Plugin[] {
    return [
      new Plugin({
        props: {
          handleDOMEvents: {
            contextmenu: (view, event) => this.handleContextMenu(view, event),
          },
        },
      }),
    ];
  }

  widget = ({ rtl }: WidgetProps) => (
    <Observer>
      {() => (
        <BlockContextMenu
          position={this.position}
          rtl={rtl}
          isTemplate={this.editor.props.template === true}
          onClose={this.handleClose}
        />
      )}
    </Observer>
  );

  private handleContextMenu = action(
    (view: EditorView, event: MouseEvent): boolean => {
      // Any selection keeps the menu of the browser: text, a node or all.
      if (!view.editable || event.shiftKey || !view.state.selection.empty) {
        return false;
      }
      if (
        typeof PointerEvent !== "undefined" &&
        event instanceof PointerEvent &&
        (event.pointerType === "touch" || event.pointerType === "pen")
      ) {
        return false;
      }
      if (getEventTargetElement(event)?.closest(nativeTargets)) {
        return false;
      }

      const found = view.posAtCoords({
        left: event.clientX,
        top: event.clientY,
      });
      if (!found) {
        return false;
      }

      const selection = TextSelection.near(view.state.doc.resolve(found.pos));
      const { $from } = selection;
      if (!$from.parent.isTextblock || $from.depth === 0) {
        return false;
      }

      // A click in the padding of the page or below the last block resolves
      // to the nearest block. The menu only opens for a click on the block.
      const block = view.nodeDOM($from.before($from.depth));
      if (!(block instanceof HTMLElement)) {
        return false;
      }
      const box = block.getBoundingClientRect();
      if (
        event.clientX < box.left ||
        event.clientX > box.right ||
        event.clientY < box.top ||
        event.clientY > box.bottom
      ) {
        return false;
      }

      view.dispatch(view.state.tr.setSelection(selection));
      event.preventDefault();
      this.position = { left: event.clientX, top: event.clientY };
      return true;
    }
  );

  private handleClose = action(() => {
    this.position = undefined;
  });
}
