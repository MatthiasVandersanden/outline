import type { NodeType } from "prosemirror-model";
import type { Command } from "prosemirror-state";
import Bookmark from "@shared/editor/nodes/Bookmark";
import {
  bookmarkUrl,
  sanitizeBookmarkAttrs,
  type BookmarkAttrs,
} from "@shared/utils/bookmark";
import { client } from "~/utils/ApiClient";
import Logger from "~/utils/Logger";

/**
 * The bookmark block of the app. After a bookmark is inserted, the title,
 * description, preview image and icon of the page are loaded once and stored
 * in the block, so readers do not need a request to see the card.
 */
export default class BookmarkExtension extends Bookmark {
  commands(options: { type: NodeType }) {
    const insert = super.commands(options);

    return (attrs?: Record<string, unknown>): Command =>
      (state, dispatch) => {
        const applied = insert(attrs)(state, dispatch);
        const href = bookmarkUrl(attrs?.href);

        if (applied && dispatch && href) {
          void this.fillMetadata(href);
        }
        return applied;
      };
  }

  /**
   * Load the metadata of a page and store it in the bookmarks of that page
   * that do not have a title yet.
   *
   * @param href the address of the page.
   */
  private async fillMetadata(href: string) {
    let attrs: BookmarkAttrs;

    try {
      const res = await client.post("/urls.metadata", { url: href });
      attrs = sanitizeBookmarkAttrs({ ...res.data, href });
    } catch (err) {
      // The bookmark works without metadata, so the failure is not shown.
      Logger.warn("Failed to load bookmark metadata", { error: err });
      return;
    }

    const { view } = this.editor;
    if (view.isDestroyed || !view.editable) {
      return;
    }

    const tr = view.state.tr;
    view.state.doc.descendants((node, pos) => {
      if (
        node.type.name === this.name &&
        node.attrs.href === href &&
        !node.attrs.title
      ) {
        tr.setNodeMarkup(pos, undefined, { ...attrs });
      }

      // Bookmarks are blocks, so text blocks are not searched.
      return !node.isTextblock;
    });

    if (tr.docChanged) {
      // Undo removes the bookmark, not its metadata.
      view.dispatch(tr.setMeta("addToHistory", false));
    }
  }
}
