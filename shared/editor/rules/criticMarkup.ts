import type { PluginSimple } from "markdown-it";

/** The options of the CriticMarkup rule. */
interface CriticMarkupOptions {
  /** The name of the mark, used for the tokens. */
  mark: string;
  /** The characters that start the marked text, such as `{++`. */
  open: string;
  /** The characters that end the marked text, such as `++}`. */
  close: string;
  /** The HTML tag of the tokens. */
  tag: string;
}

/**
 * Create a markdown-it plugin that reads one kind of CriticMarkup, such as
 * `{++added++}` or `{--removed--}`, as a mark around inline content.
 *
 * @param options the name of the mark and its delimiters.
 * @returns the markdown-it plugin.
 */
export default function criticMarkup(
  options: CriticMarkupOptions
): PluginSimple {
  const { mark, open, close, tag } = options;

  return (md) => {
    md.inline.ruler.before("emphasis", mark, (state, silent) => {
      const start = state.pos;
      if (!state.src.startsWith(open, start)) {
        return false;
      }

      const contentStart = start + open.length;
      const contentEnd = state.src.indexOf(close, contentStart);
      if (
        contentEnd <= contentStart ||
        contentEnd + close.length > state.posMax
      ) {
        return false;
      }

      // In silent mode the rule only reports how far the markup reaches.
      if (silent) {
        state.pos = contentEnd + close.length;
        return true;
      }

      const max = state.posMax;
      state.pos = contentStart;
      state.posMax = contentEnd;

      state.push(`${mark}_open`, tag, 1).markup = open;
      state.md.inline.tokenize(state);
      state.push(`${mark}_close`, tag, -1).markup = close;

      state.pos = contentEnd + close.length;
      state.posMax = max;
      return true;
    });
  };
}
