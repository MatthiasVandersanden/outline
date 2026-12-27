import copy from "copy-to-clipboard";
import { t } from "i18next";
import type { MarkSpec, MarkType } from "prosemirror-model";
import type { Command } from "prosemirror-state";
import { removeUrlFragment, removeUrlPathSuffix } from "../../utils/urls";
import Mark from "./Mark";

/** The prefix of the element id of a block anchor, and of the URL hash. */
export const blockAnchorPrefix = "b-";

/**
 * An invisible mark that gives the text of a block an id, so that a link can
 * point to the block. The mark is added the first time a link to the block is
 * copied, and stays on the text as the block is edited or moved.
 */
export default class BlockAnchor extends Mark {
  get name() {
    return "block_anchor";
  }

  get schema(): MarkSpec {
    return {
      // A link target does not conflict with any formatting.
      excludes: "",
      inclusive: false,
      attrs: {
        id: {
          validate: "string",
        },
      },
      parseDOM: [
        {
          tag: "span[data-block-anchor]",
          getAttrs: (dom: HTMLElement) => {
            const id = dom.dataset.blockAnchor;
            return id && /^[a-z0-9]{6,32}$/.test(id) ? { id } : false;
          },
        },
      ],
      toDOM: (mark) => [
        "span",
        {
          id: `${blockAnchorPrefix}${mark.attrs.id}`,
          "data-block-anchor": mark.attrs.id,
        },
        0,
      ],
    };
  }

  commands({ type }: { type: MarkType }) {
    return {
      copyBlockLink: (): Command => (state, dispatch) => {
        const { $from } = state.selection;
        const block = $from.parent;
        if (
          !block.isTextblock ||
          block.content.size === 0 ||
          !block.type.allowsMarkType(type)
        ) {
          return false;
        }

        if (!dispatch) {
          return true;
        }

        const start = $from.start();
        const end = start + block.content.size;
        let id: string | undefined;
        block.descendants((node) => {
          id ??= node.marks.find((mark) => mark.type === type)?.attrs.id;
        });

        if (!id) {
          id = Math.random().toString(36).slice(2, 12).padEnd(10, "0");
          dispatch(state.tr.addMark(start, end, type.create({ id })));
        }

        // Remove a hash that the URL already has, and the /edit suffix.
        const url = removeUrlPathSuffix(
          removeUrlFragment(window.location.href),
          "/edit"
        );

        try {
          copy(`${url}#${blockAnchorPrefix}${id}`);
          this.editor.props.onNotice?.(t("Link copied to clipboard"));
        } catch {
          this.editor.props.onNotice?.(
            t("Sorry, the link could not be copied"),
            "error"
          );
        }
        return true;
      },
    };
  }

  toMarkdown() {
    return {
      open: "",
      close: "",
      mixable: true,
      expelEnclosingWhitespace: false,
    };
  }
}
