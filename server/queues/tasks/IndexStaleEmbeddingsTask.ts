import Logger from "@server/logging/Logger";
import { SemanticIndex } from "@server/utils/SemanticIndex";
import { TaskPriority } from "./base/BaseTask";
import { CronTask, TaskInterval } from "./base/CronTask";
import IndexDocumentEmbeddingsTask from "./IndexDocumentEmbeddingsTask";

/**
 * Queues the documents whose semantic index is missing or out of date. It
 * fills the index after semantic search is first enabled or the model is
 * changed, and catches changes that the event processor missed.
 */
export default class IndexStaleEmbeddingsTask extends CronTask {
  /** The maximum number of documents queued in one run. */
  public static readonly maxDocumentsPerRun = 2000;

  public async perform() {
    if (!(await SemanticIndex.isAvailable())) {
      return;
    }

    const documentIds = await SemanticIndex.findStaleDocumentIds(
      IndexStaleEmbeddingsTask.maxDocumentsPerRun
    );

    for (const documentId of documentIds) {
      await new IndexDocumentEmbeddingsTask().scheduleOptional({ documentId });
    }

    if (documentIds.length) {
      Logger.info("task", "Queued documents for the semantic index", {
        count: documentIds.length,
      });
    }
  }

  public get cron() {
    return {
      interval: TaskInterval.Hour,
    };
  }

  public get options() {
    return {
      attempts: 1,
      priority: TaskPriority.Background,
    };
  }
}
