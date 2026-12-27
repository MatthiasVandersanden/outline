import { action, makeObservable, observable } from "mobx";
import { Observer } from "mobx-react";
import { Plugin, TextSelection } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { getEventTargetElement } from "@shared/editor/lib/eventTarget";
import type { WidgetProps } from "@shared/editor/lib/Extension";
import Extension from "@shared/editor/lib/Extension";
import type { MenuPosition } from "../components/BlockContextMenu";
import { BlockContextMenu } from "../components/BlockContextMenu";

/**
 * The elements that keep the menu of the browser: links, form controls,
 * media, tables, code and the blocks that are not text.
 */
const nativeTargets =
  "a, input, textarea, select, button, img, video, audio, td, th, pre, code, [data-interactive], [contenteditable='false']";

/**
 * Opens a menu with the actions for a block when it is right-clicked. The
 * menu of the browser stays for selected text, so that copying and spelling
 * suggestions keep working, and it opens anywhere with the Shift key held.
 */
export default class BlockContextMenuExtension extends Extension {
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

  constructor(options: Partial<object> = {}) {
    super(options);
    makeObservable(this);
  }

  @observable
  position: MenuPosition | undefined = undefined;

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
      const current = view.state.selection;

      // Selected text keeps the menu of the browser, a selected node does not.
      if (
        !view.editable ||
        event.shiftKey ||
        (current instanceof TextSelection && !current.empty)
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
      if (!selection.$from.parent.isTextblock) {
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
