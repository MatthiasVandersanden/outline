import { action, observable } from "mobx";
import { Plugin } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { getEventTargetElement } from "@shared/editor/lib/eventTarget";
import Extension from "@shared/editor/lib/Extension";
import { suggestionIdAt } from "@shared/editor/lib/suggestions";
import type { SuggestionResolution } from "@shared/editor/lib/suggestions";
import { SuggestionToolbar } from "~/editor/components/SuggestionToolbar";

/** The selector of the elements that suggestion marks are rendered as. */
const suggestionSelector = "[data-suggestion-id]";

/** How long the toolbar stays after the pointer left, in milliseconds. */
const closeDelay = 300;

/** What made the toolbar appear. */
type Source = "hover" | "cursor";

/**
 * Shows a toolbar at the suggested change that the pointer is over or that
 * the cursor was moved into, to accept or reject it. Only people who can edit
 * the document get the toolbar, others see the suggestions without it.
 */
export class SuggestionToolbarExtension extends Extension {
  state: { element: HTMLElement | null } = observable(
    { element: null },
    { element: observable.ref }
  );

  get name() {
    return "suggestion-toolbar";
  }

  get plugins() {
    return [
      new Plugin({
        props: {
          handleDOMEvents: {
            mouseover: (_view: EditorView, event: MouseEvent) => {
              const target =
                getEventTargetElement(event)?.closest(suggestionSelector);
              if (target instanceof HTMLElement) {
                this.show(target, "hover");
              }
              return false;
            },
            mouseout: (_view: EditorView, event: MouseEvent) => {
              if (getEventTargetElement(event)?.closest(suggestionSelector)) {
                this.scheduleClose();
              }
              return false;
            },
          },
        },
        view: () => ({
          update: (view, prevState) => {
            const { state } = view;
            if (!prevState.doc.eq(state.doc)) {
              // The toolbar would get in the way of typing a suggestion.
              if (
                this.source === "cursor" ||
                !this.state.element?.isConnected
              ) {
                this.close();
              }
              return;
            }
            if (!prevState.selection.eq(state.selection)) {
              this.followCursor(view);
            }
          },
          destroy: this.close,
        }),
      }),
    ];
  }

  widget = () => (
    <SuggestionToolbar
      element={this.state.element}
      onResolve={this.handleResolve}
      onClose={this.close}
      onPointerEnter={this.cancelClose}
      onPointerLeave={this.scheduleClose}
    />
  );

  private source: Source | undefined;

  private closeTimeout: ReturnType<typeof setTimeout> | undefined;

  private show = action((element: HTMLElement, source: Source) => {
    this.cancelClose();
    this.source = source;
    this.state.element = element;
  });

  private close = action(() => {
    this.cancelClose();
    this.source = undefined;
    this.state.element = null;
  });

  private cancelClose = () => {
    clearTimeout(this.closeTimeout);
    this.closeTimeout = undefined;
  };

  private scheduleClose = () => {
    this.cancelClose();
    this.closeTimeout = setTimeout(this.close, closeDelay);
  };

  private handleResolve = (resolution: SuggestionResolution, id: string) => {
    this.close();
    if (resolution === "accept") {
      this.editor.commands.acceptSuggestion({ id });
    } else {
      this.editor.commands.rejectSuggestion({ id });
    }
    this.editor.view.focus();
  };

  /** Shows the toolbar at the suggestion that the cursor was moved into. */
  private followCursor(view: EditorView) {
    const { selection, doc } = view.state;
    const id =
      selection.empty && view.hasFocus()
        ? suggestionIdAt(doc, selection.head)
        : undefined;

    if (!id) {
      if (this.source === "cursor") {
        this.close();
      }
      return;
    }

    const { node } = view.domAtPos(selection.head);
    const parent = node instanceof HTMLElement ? node : node.parentElement;
    const element =
      parent?.closest(suggestionSelector) ??
      view.dom.querySelector(`[data-suggestion-id="${CSS.escape(id)}"]`);

    if (element instanceof HTMLElement) {
      this.show(element, "cursor");
    }
  }
}
