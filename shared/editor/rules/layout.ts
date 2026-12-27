import type MarkdownIt from "markdown-it";
import customFence from "markdown-it-container";

/** The character that delimits layout containers in Markdown. */
export const layoutMarker = "%";

/**
 * Creates a markdown-it plugin for a layout container, such as a row of
 * columns. Containers are delimited by a run of `%`, followed by the name.
 *
 * @param name the name of the container.
 * @returns the markdown-it plugin.
 */
export default function layoutContainer(name: string) {
  return function layoutContainerRule(md: MarkdownIt): void {
    return customFence(md, name, { marker: layoutMarker });
  };
}
