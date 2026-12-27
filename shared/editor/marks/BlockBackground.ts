import type MarkdownIt from "markdown-it";
import type Token from "markdown-it/lib/token.mjs";
import type {
  Mark as ProsemirrorMark,
  MarkSpec,
  MarkType,
  Node as ProsemirrorNode,
} from "prosemirror-model";
import type { Command } from "prosemirror-state";
import {
  cellBackgroundPresets,
  findPreset,
  type ThemedPresetColor,
} from "../../utils/color";
import Mark from "./Mark";

/** Matches the Markdown form of a block background, such as `{bg:blue}`. */
const markdownPattern = /\{bg:([a-z]+)\}/g;

/**
 * Find the preset of a stored block background.
 *
 * @param value the stored color.
 * @returns the preset, or undefined if the value is not one of the presets.
 */
export function blockBackgroundPreset(
  value: unknown
): ThemedPresetColor | undefined {
  return typeof value === "string"
    ? findPreset(BlockBackground.presetColors, value)
    : undefined;
}

/**
 * Find the background of a text block. Any part of the text can carry the
 * mark, as text that is typed or pasted into a colored block does not have it.
 *
 * @param block the text block.
 * @returns the preset of the background, or undefined if the block has none.
 */
export function blockBackgroundOf(
  block: ProsemirrorNode
): ThemedPresetColor | undefined {
  let preset: ThemedPresetColor | undefined;

  block.forEach((child) => {
    preset ??= blockBackgroundPreset(
      child.marks.find((mark) => mark.type.name === "block_background")?.attrs
        .color
    );
  });
  return preset;
}

/**
 * A markdown-it plugin that reads `{bg:color}` from the text of a block and
 * wraps the content of the block in a block background.
 *
 * @param md the markdown-it instance.
 */
function blockBackgroundRule(md: MarkdownIt): void {
  md.core.ruler.after("inline", "block_background", (state) => {
    for (const token of state.tokens) {
      if (token.type !== "inline" || !token.children) {
        continue;
      }

      // Cheap check before the children are visited.
      if (!token.content.includes("{bg:")) {
        continue;
      }

      let color: string | undefined;
      for (const child of token.children) {
        if (child.type !== "text") {
          continue;
        }
        child.content = child.content.replace(
          markdownPattern,
          (match, name: string) => {
            const preset = blockBackgroundPreset(name);
            if (!preset) {
              return match;
            }
            color = preset.value;
            return "";
          }
        );
      }

      if (!color) {
        continue;
      }

      const open = new state.Token("block_background_open", "span", 1);
      open.attrSet("color", color);
      const close = new state.Token("block_background_close", "span", -1);
      token.children = [open, ...token.children, close];
    }
    return false;
  });
}

/**
 * A mark on the text of a block that gives the whole block a background
 * color. The mark keeps the node specs of the blocks unchanged, and stays on
 * the text as the block is edited, moved or turned into another block. The
 * block is painted by the editor styles, which look for the mark in a block.
 */
export default class BlockBackground extends Mark {
  /** The colors that a block can have, each with a value per theme. */
  static presetColors = cellBackgroundPresets;

  get name() {
    return "block_background";
  }

  get schema(): MarkSpec {
    return {
      // Text typed at the end of the block belongs to the block.
      inclusive: true,
      attrs: {
        color: {
          validate: "string",
        },
      },
      parseDOM: [
        {
          tag: "span[data-block-background]",
          getAttrs: (dom: HTMLElement) => {
            const preset = blockBackgroundPreset(dom.dataset.blockBackground);
            return preset ? { color: preset.value } : false;
          },
        },
      ],
      toDOM: (mark) => {
        const preset = blockBackgroundPreset(mark.attrs.color);
        if (!preset) {
          return ["span", 0];
        }

        // The inline style paints the text where the editor styles are not
        // loaded. The editor styles remove it and paint the block instead.
        return [
          "span",
          {
            "data-block-background": preset.value,
            style: `background-color: var(${preset.variable}, ${preset.light})`,
          },
          0,
        ];
      },
    };
  }

  get rulePlugins() {
    return [blockBackgroundRule];
  }

  commands({ type }: { type: MarkType }) {
    return {
      /**
       * Set or remove the background of every text block in the selection.
       * Without a valid color the background is removed.
       */
      setBlockBackground:
        (attrs?: Record<string, unknown>): Command =>
        (state, dispatch) => {
          const preset = blockBackgroundPreset(attrs?.color);
          const { from, to } = state.selection;
          const ranges: [number, number][] = [];

          state.doc.nodesBetween(from, to, (node, pos) => {
            if (!node.isTextblock) {
              return true;
            }
            if (node.content.size > 0 && node.type.allowsMarkType(type)) {
              ranges.push([pos + 1, pos + 1 + node.content.size]);
            }
            return false;
          });

          if (!ranges.length) {
            return false;
          }
          if (!dispatch) {
            return true;
          }

          const tr = state.tr;
          for (const [start, end] of ranges) {
            tr.removeMark(start, end, type);
            if (preset) {
              tr.addMark(start, end, type.create({ color: preset.value }));
            }
          }
          dispatch(tr.scrollIntoView());
          return true;
        },
    };
  }

  toMarkdown() {
    return {
      open: "",
      close: (_state: unknown, mark: ProsemirrorMark) => {
        const preset = blockBackgroundPreset(mark.attrs.color);
        return preset ? `{bg:${preset.value}}` : "";
      },
      mixable: true,
      expelEnclosingWhitespace: false,
    };
  }

  parseMarkdown() {
    return {
      mark: "block_background",
      getAttrs: (token: Token) => ({ color: token.attrGet("color") }),
    };
  }
}
