import { SuggestionKind } from "../lib/suggestions";
import { EditorStyleHelper } from "../styles/EditorStyleHelper";
import { SuggestionMark } from "./SuggestionMark";

/**
 * Marks content that an author suggests to add to the document. Written as
 * `{++text++}` in Markdown.
 */
export class Insertion extends SuggestionMark {
  get kind() {
    return SuggestionKind.Insertion;
  }

  protected get tag() {
    return "ins";
  }

  protected get className() {
    return EditorStyleHelper.suggestionInsertion;
  }

  protected get open() {
    return "{++";
  }

  protected get close() {
    return "++}";
  }
}
