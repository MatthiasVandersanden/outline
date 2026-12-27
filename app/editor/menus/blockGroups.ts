import type { MenuItem } from "@shared/editor/types";

/**
 * The blocks that the block menu shows before the user asks for more: the
 * ones that most pages are made of. A heading is named with its level.
 */
const basicBlocks: ReadonlySet<string> = new Set([
  "heading:1",
  "heading:2",
  "heading:3",
  "checkbox_list",
  "bullet_list",
  "ordered_list",
  "image",
  "table",
  "blockquote",
  "code_block",
  "hr",
  "container_notice",
]);

/**
 * The name that tells the blocks of the menu apart.
 *
 * @param item an item of the block menu.
 * @returns the name of the block, with the level for a heading.
 */
function blockKey(item: MenuItem): string {
  const level =
    item.name === "heading" && typeof item.attrs === "object"
      ? item.attrs.level
      : undefined;

  return level === undefined
    ? (item.name ?? "")
    : `${item.name}:${String(level)}`;
}

/**
 * The short list of the block menu: the basic blocks, in the order of the
 * full menu and with its separators. Of the blocks that the menu offers in
 * several variants, such as the kinds of notice, only the first is basic.
 *
 * @param items all items of the block menu.
 * @returns the basic items.
 */
export function basicBlockItems(items: MenuItem[]): MenuItem[] {
  const seen = new Set<string>();
  const result: MenuItem[] = [];

  for (const item of items) {
    if (item.name === "separator") {
      // A separator only between two groups that both have a basic block.
      if (result.length && result[result.length - 1].name !== "separator") {
        result.push(item);
      }
      continue;
    }

    const key = blockKey(item);

    if (!basicBlocks.has(key) || seen.has(key)) {
      continue;
    }

    seen.add(key);
    result.push(item);
  }

  if (result.length && result[result.length - 1].name === "separator") {
    result.pop();
  }

  return result;
}
