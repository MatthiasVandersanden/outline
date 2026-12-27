import { t } from "i18next";
import type Token from "markdown-it/lib/token.mjs";
import { InputRule } from "prosemirror-inputrules";
import type {
  NodeSpec,
  NodeType,
  Node as ProsemirrorNode,
} from "prosemirror-model";
import type { Command, Transaction } from "prosemirror-state";
import { NodeSelection, Plugin, PluginKey } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { Decoration, DecorationSet } from "prosemirror-view";
import { changedDescendants } from "../lib/changedDescendants";
import type { MarkdownSerializerState } from "../lib/markdown/serializer";
import { isInCode } from "../queries/isInCode";
import footnotesRule from "../rules/footnotes";
import { EditorStyleHelper } from "../styles/EditorStyleHelper";
import type { NodeWithPos } from "../types";
import Node from "./Node";

interface FootnoteState {
  /** The footnotes in the document, in order. */
  footnotes: NodeWithPos[];
  /** The list of footnotes displayed at the end of the document. */
  decorations: DecorationSet;
}

const footnotePluginKey = new PluginKey<FootnoteState>("footnotes");

/**
 * An inline reference to a footnote. The text of the footnote is kept on the
 * reference, and all footnotes are listed at the end of the document.
 */
export default class Footnote extends Node {
  get name() {
    return "footnote";
  }

  get rulePlugins() {
    return [footnotesRule];
  }

  get schema(): NodeSpec {
    return {
      attrs: {
        text: {
          default: "",
          validate: "string",
        },
      },
      inline: true,
      group: "inline",
      atom: true,
      selectable: true,
      draggable: false,
      parseDOM: [
        {
          tag: `sup.${EditorStyleHelper.footnote}`,
          getAttrs: (dom: HTMLElement) => ({
            text: dom.dataset.text ?? "",
          }),
        },
      ],
      toDOM: (node) => [
        "sup",
        {
          class: EditorStyleHelper.footnote,
          title: node.attrs.text,
          "data-text": node.attrs.text,
        },
      ],
      leafText: () => "",
    };
  }

  get plugins() {
    return [
      new Plugin<FootnoteState>({
        key: footnotePluginKey,
        state: {
          init: (_config, state) => this.buildState(state.doc),
          apply: (tr, value) => {
            if (!tr.docChanged) {
              return value;
            }

            // A document without footnotes only needs a scan when a change
            // adds one.
            if (value.footnotes.length === 0 && !this.hasFootnoteChange(tr)) {
              return value;
            }

            return this.buildState(tr.doc);
          },
        },
        props: {
          decorations: (state) =>
            footnotePluginKey.getState(state)?.decorations,
          handleClickOn: (view, _pos, node, nodePos) => {
            if (node.type.name !== this.name) {
              return false;
            }

            const index =
              footnotePluginKey
                .getState(view.state)
                ?.footnotes.findIndex((footnote) => footnote.pos === nodePos) ??
              -1;
            this.focusFootnote(view, index);
            return index !== -1;
          },
        },
      }),
    ];
  }

  commands({ type }: { type: NodeType }) {
    return (): Command => (state, dispatch) => {
      const { $from } = state.selection;
      if (!$from.parent.canReplaceWith($from.index(), $from.index(), type)) {
        return false;
      }

      if (dispatch) {
        const pos = state.selection.to;
        dispatch(state.tr.insert(pos, type.create()).scrollIntoView());

        // The list is rendered after the transaction, so wait for it.
        const { view } = this.editor;
        setTimeout(() => {
          const index =
            footnotePluginKey
              .getState(view.state)
              ?.footnotes.findIndex((footnote) => footnote.pos === pos) ?? -1;
          this.focusFootnote(view, index);
        });
      }
      return true;
    };
  }

  inputRules({ type }: { type: NodeType }) {
    return [
      // Typing the Markdown syntax, ^[text], makes a footnote.
      new InputRule(/\^\[([^\]\n]+)\]$/, (state, match, start, end) => {
        if (isInCode(state)) {
          return null;
        }

        const $start = state.doc.resolve(start);
        if (
          !$start.parent.canReplaceWith($start.index(), $start.index(), type)
        ) {
          return null;
        }

        return state.tr.replaceRangeWith(
          start,
          end,
          type.create({ text: match[1].trim() })
        );
      }),
    ];
  }

  toMarkdown(state: MarkdownSerializerState, node: ProsemirrorNode) {
    const text = String(node.attrs.text ?? "")
      .replace(/\\/g, "\\\\")
      .replace(/\]/g, "\\]")
      .replace(/\n/g, " ");
    state.write(`^[${text}]`);
  }

  parseMarkdown() {
    return {
      node: "footnote",
      getAttrs: (tok: Token) => ({
        text: tok.attrGet("text") ?? "",
      }),
    };
  }

  private hasFootnoteChange(tr: Transaction) {
    let found = false;
    changedDescendants(tr.before, tr.doc, 0, (node) => {
      if (node.type.name === this.name) {
        found = true;
      }
    });
    return found;
  }

  private buildState(doc: ProsemirrorNode): FootnoteState {
    const footnotes: NodeWithPos[] = [];
    doc.descendants((node, pos) => {
      if (node.type.name === this.name) {
        footnotes.push({ node, pos });
      }
    });

    if (footnotes.length === 0) {
      return { footnotes, decorations: DecorationSet.empty };
    }

    const key = footnotes
      .map((footnote) => String(footnote.node.attrs.text))
      .join("\u0000");

    return {
      footnotes,
      decorations: DecorationSet.create(doc, [
        Decoration.widget(
          doc.content.size,
          (view) => this.renderList(view, footnotes),
          {
            side: 1,
            key: `footnotes-${footnotes.length}-${key}`,
            ignoreSelection: true,
            stopEvent: () => true,
          }
        ),
      ]),
    };
  }

  private renderList(view: EditorView, footnotes: NodeWithPos[]) {
    const list = document.createElement("ol");
    list.className = EditorStyleHelper.footnotes;
    list.contentEditable = "false";
    list.setAttribute("aria-label", t("Footnotes"));

    footnotes.forEach((footnote, index) => {
      const item = document.createElement("li");
      const text = document.createElement("span");
      text.className = "text";
      text.dataset.index = String(index);
      text.dataset.placeholder = t("Footnote text");
      text.textContent = footnote.node.attrs.text;

      if (view.editable) {
        text.setAttribute("role", "textbox");
        text.setAttribute("aria-label", t("Footnote text"));
        text.contentEditable = "plaintext-only";
        text.spellcheck = true;
        text.addEventListener("keydown", (event) => {
          if (event.key === "Enter" || event.key === "Escape") {
            event.preventDefault();
            text.blur();
            view.focus();
          }
        });
        text.addEventListener("blur", () =>
          this.updateText(view, index, text.textContent ?? "")
        );
      }

      const back = document.createElement("button");
      back.type = "button";
      back.className = "back";
      back.textContent = "↩";
      back.setAttribute("aria-label", t("Back to reference"));
      back.addEventListener("click", () => this.selectReference(view, index));

      item.appendChild(text);
      item.appendChild(back);
      list.appendChild(item);
    });

    return list;
  }

  private updateText(view: EditorView, index: number, text: string) {
    if (view.isDestroyed) {
      return;
    }

    const footnote = footnotePluginKey.getState(view.state)?.footnotes[index];
    const value = text.replace(/\s+/g, " ").trim();
    if (!footnote || footnote.node.attrs.text === value) {
      return;
    }

    view.dispatch(view.state.tr.setNodeAttribute(footnote.pos, "text", value));
  }

  private selectReference(view: EditorView, index: number) {
    const footnote = footnotePluginKey.getState(view.state)?.footnotes[index];
    if (!footnote) {
      return;
    }

    view.dispatch(
      view.state.tr
        .setSelection(NodeSelection.create(view.state.doc, footnote.pos))
        .scrollIntoView()
    );
    view.focus();
  }

  private focusFootnote(view: EditorView, index: number) {
    if (index < 0 || view.isDestroyed) {
      return;
    }

    const element = view.dom.querySelector<HTMLElement>(
      `.${EditorStyleHelper.footnotes} .text[data-index="${index}"]`
    );
    if (!element) {
      return;
    }

    element.scrollIntoView({ behavior: "smooth", block: "nearest" });
    if (view.editable) {
      element.focus();
    }
  }
}
