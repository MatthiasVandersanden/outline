import { SuggestionKind } from "../lib/suggestions";
import { EditorStyleHelper } from "../styles/EditorStyleHelper";
import { SuggestionMark } from "./SuggestionMark";

/**
 * Marks content that an author suggests to remove from the document. Written
 * as `{--text--}` in Markdown.
 */
export class Deletion extends SuggestionMark {
  get kind() {
    return SuggestionKind.Deletion;
  }

  protected get tag() {
    return "del";
  }

  protected get className() {
    return EditorStyleHelper.suggestionDeletion;
  }

  protected get open() {
    return "{--";
  }

  protected get close() {
    return "--}";
  }
}
