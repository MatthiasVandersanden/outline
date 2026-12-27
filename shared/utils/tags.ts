import { DocumentValidation } from "../validations";

/**
 * Normalize the name of a tag: surrounding whitespace is removed, inner
 * whitespace is collapsed, and a leading `#` is dropped.
 *
 * @param name the name as it was typed.
 * @returns the normalized name, which is empty if nothing is left.
 */
export function normalizeTag(name: string): string {
  return name
    .replace(/^[\s#]+/, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, DocumentValidation.maxTagLength)
    .trim();
}

/**
 * Normalize a list of tags. Empty names are removed, and of names that differ
 * only in case the first one is kept.
 *
 * @param names the names as they were given.
 * @returns the normalized tags, at most `DocumentValidation.maxTags`.
 */
export function normalizeTags(names: string[]): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];

  for (const name of names) {
    const tag = normalizeTag(name);
    const key = tag.toLowerCase();
    if (!tag || seen.has(key)) {
      continue;
    }
    seen.add(key);
    tags.push(tag);
  }

  return tags.slice(0, DocumentValidation.maxTags);
}
