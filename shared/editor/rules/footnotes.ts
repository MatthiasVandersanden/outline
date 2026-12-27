import type MarkdownIt from "markdown-it";
import type StateInline from "markdown-it/lib/rules_inline/state_inline.mjs";

/**
 * Parses an inline footnote in the format `^[text]`, with `\]` and `\\` as
 * escapes in the text.
 *
 * @param state the markdown-it state for inline parsing.
 * @param silent when true, only checks if the rule matches.
 * @returns true if the rule matched.
 */
function footnoteRule(state: StateInline, silent: boolean) {
  const start = state.pos;
  const max = state.posMax;

  if (
    state.src.charCodeAt(start) !== 0x5e /* ^ */ ||
    state.src.charCodeAt(start + 1) !== 0x5b /* [ */
  ) {
    return false;
  }

  let pos = start + 2;
  let text = "";
  let closed = false;

  while (pos < max) {
    const char = state.src[pos];
    if (char === "\\" && pos + 1 < max) {
      text += state.src[pos + 1];
      pos += 2;
      continue;
    }
    if (char === "]") {
      closed = true;
      break;
    }
    text += char;
    pos++;
  }

  if (!closed) {
    return false;
  }

  if (!silent) {
    const token = state.push("footnote", "sup", 0);
    token.attrSet("text", text);
  }

  state.pos = pos + 1;
  return true;
}

export default function footnotes(md: MarkdownIt): void {
  md.inline.ruler.before("link", "footnote", footnoteRule);
}
