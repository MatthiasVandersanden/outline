import type { Command, EditorState, Transaction } from "prosemirror-state";
import { Plugin } from "prosemirror-state";
import type { CommandFactory } from "../lib/Extension";
import Extension from "../lib/Extension";
import type { SuggestionResolution } from "../lib/suggestions";
import {
  resolveSuggestions,
  suggestionsKey,
  trackChanges,
} from "../lib/suggestions";

/**
 * Records edits as suggestions while the editor is in suggesting mode, and
 * provides the commands to accept and reject suggestions. The mode is the
 * `suggesting` prop of the editor.
 *
 * Only edits to inline content are recorded, see `trackChanges` for the
 * changes that are applied directly.
 */
export class SuggestChanges extends Extension {
  get name() {
    return "suggestChanges";
  }

  get plugins() {
    return [
      new Plugin({
        key: suggestionsKey,
        props: {
          handleDOMEvents: {
            compositionend: (view) => {
              // An empty transaction lets the plugin record the composed
              // text when the editor has no change of its own left to make.
              window.setTimeout(() => {
                if (this.composition && !view.isDestroyed && !view.composing) {
                  view.dispatch(view.state.tr);
                }
              }, compositionFlushDelay);
              return false;
            },
          },
        },
        appendTransaction: (transactions, oldState, newState) => {
          const { suggesting, userId, readOnly } = this.editor.props;
          if (!suggesting || !userId || readOnly) {
            this.composition = undefined;
            return null;
          }

          // Changing the text that an input method is composing ends the
          // composition, so its changes are recorded when it is done.
          const composing =
            this.editor.view?.composing ||
            transactions.some((tr) => tr.getMeta("composition") !== undefined);
          const composition = this.composition ?? {
            oldState,
            transactions: [],
          };
          if (composing) {
            composition.transactions.push(...transactions);
            this.composition = composition;
            return null;
          }

          this.composition = undefined;
          return (
            trackChanges(
              [...composition.transactions, ...transactions],
              composition.oldState,
              newState,
              { userId, now: new Date() }
            ) ?? null
          );
        },
      }),
    ];
  }

  commands(): Record<string, CommandFactory> {
    return {
      acceptSuggestion: (attrs) => resolve("accept", idOf(attrs)),
      rejectSuggestion: (attrs) => resolve("reject", idOf(attrs)),
      acceptAllSuggestions: () => resolveAll("accept"),
      rejectAllSuggestions: () => resolveAll("reject"),
    };
  }

  /** The changes of a composition that is not recorded yet. */
  private composition: PendingComposition | undefined;
}

/** How long after a composition ends its text is recorded, in milliseconds. */
const compositionFlushDelay = 50;

interface PendingComposition {
  /** The state before the first change of the composition. */
  oldState: EditorState;
  /** The transactions since then. */
  transactions: Transaction[];
}

function idOf(attrs: unknown): string | undefined {
  return typeof attrs === "object" &&
    attrs !== null &&
    "id" in attrs &&
    typeof attrs.id === "string"
    ? attrs.id
    : undefined;
}

function resolve(resolution: SuggestionResolution, id?: string): Command {
  return (state, dispatch) => {
    // Without an id the command would resolve every suggestion.
    if (!id) {
      return false;
    }
    return resolveAll(resolution, id)(state, dispatch);
  };
}

function resolveAll(resolution: SuggestionResolution, id?: string): Command {
  return (state, dispatch) => {
    const tr = resolveSuggestions(state, resolution, id);
    if (!tr) {
      return false;
    }
    dispatch?.(tr);
    return true;
  };
}
