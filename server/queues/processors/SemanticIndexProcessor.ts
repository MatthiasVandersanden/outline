import IndexDocumentEmbeddingsTask from "@server/queues/tasks/IndexDocumentEmbeddingsTask";
import type { CommentEvent, DocumentEvent, Event } from "@server/types";
import { EmbeddingClient } from "@server/utils/EmbeddingClient";
import { SemanticIndex } from "@server/utils/SemanticIndex";
import BaseProcessor from "./BaseProcessor";

/**
 * Keeps the semantic index up to date. A document is indexed again once
 * editing has settled, and when its comments change.
 */
export default class SemanticIndexProcessor extends BaseProcessor {
  static applicableEvents: Event["name"][] = [
    "documents.publish",
    "documents.unarchive",
    "documents.restore",
    "documents.update.debounced",
    "documents.delete",
    "comments.create",
    "comments.update",
    "comments.delete",
  ];

  /**
   * Only queue events when an embedding server is configured.
   *
   * @returns true if EMBEDDINGS_URL is set.
   */
  static async shouldQueue(): Promise<boolean> {
    return EmbeddingClient.isConfigured;
  }

  async perform(event: DocumentEvent | CommentEvent) {
    if (!(await SemanticIndex.isAvailable())) {
      return;
    }

    await new IndexDocumentEmbeddingsTask().schedule({
      documentId: event.documentId,
    });
  }
}
