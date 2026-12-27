import type MarkdownIt from "markdown-it";

/**
 * Creates a markdown-it plugin that turns a line of the form
 * `[[name payload]]` into a block token. The payload is stored in the
 * `payload` attribute of the token.
 *
 * @param name the name of the token to create.
 * @param marker the word that starts the line, the name by default.
 * @returns the markdown-it plugin.
 */
export default function blockPayload(name: string, marker = name) {
  const prefix = `[[${marker} `;

  return function blockPayloadRule(md: MarkdownIt): void {
    md.block.ruler.before(
      "paragraph",
      name,
      (state, startLine, _endLine, silent) => {
        const start = state.bMarks[startLine] + state.tShift[startLine];
        const max = state.eMarks[startLine];

        // Cheap check before the line is copied.
        if (!state.src.startsWith(prefix, start)) {
          return false;
        }

        const line = state.src.slice(start, max).trimEnd();
        if (!line.endsWith("]]")) {
          return false;
        }
        if (silent) {
          return true;
        }

        const token = state.push(name, "div", 0);
        token.attrSet("payload", line.slice(prefix.length, -2));
        token.map = [startLine, startLine + 1];
        state.line = startLine + 1;
        return true;
      },
      { alt: ["paragraph", "reference", "blockquote", "list"] }
    );
  };
}
