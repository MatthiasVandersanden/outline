import { duplicateBlock } from "../commands/duplicateBlock";
import Extension from "../lib/Extension";

/**
 * Adds the `duplicateBlock` command, which copies the current block below
 * itself.
 */
export default class DuplicateBlock extends Extension {
  get name() {
    return "duplicateBlock";
  }

  commands() {
    return duplicateBlock;
  }
}
