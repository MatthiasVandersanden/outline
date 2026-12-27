import type MarkdownIt from "markdown-it";

/**
 * Creates a markdown-it plugin that turns a line holding only a marker, such
 * as `[[toc]]`, into a block token.
 *
 * @param name the name of the token to create.
 * @param marker the text of the marker, compared without regard to case.
 * @returns the markdown-it plugin.
 */
export default function blockMarker(name: string, marker: string) {
  const expected = marker.toLowerCase();

  return function blockMarkerRule(md: MarkdownIt): void {
    md.block.ruler.before(
      "paragraph",
      name,
      (state, startLine, _endLine, silent) => {
        const start = state.bMarks[startLine] + state.tShift[startLine];
        const max = state.eMarks[startLine];

        // Cheap length check before the line is copied.
        if (max - start < expected.length || state.src[start] !== "[") {
          return false;
        }

        const line = state.src.slice(start, max).trim().toLowerCase();
        if (line !== expected) {
          return false;
        }
        if (silent) {
          return true;
        }

        const token = state.push(name, "div", 0);
        token.map = [startLine, startLine + 1];
        state.line = startLine + 1;
        return true;
      },
      { alt: ["paragraph", "reference", "blockquote", "list"] }
    );
  };
}
