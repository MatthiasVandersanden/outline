import { SemanticIndex } from "@server/utils/SemanticIndex";
import { BaseTask, TaskPriority } from "./base/BaseTask";

interface Props {
  /** The id of the document to index. */
  documentId: string;
}

/**
 * Indexes the passages of a document for semantic search: its content,
 * comments and property values.
 */
export default class IndexDocumentEmbeddingsTask extends BaseTask<Props> {
  public async perform({ documentId }: Props) {
    if (!(await SemanticIndex.isAvailable())) {
      return;
    }

    await SemanticIndex.indexDocument(documentId);
  }

  protected jobId({ documentId }: Props) {
    return `IndexDocumentEmbeddings-${documentId}`;
  }

  public get options() {
    return {
      priority: TaskPriority.Background,
      attempts: 3,
      backoff: {
        type: "exponential",
        delay: 60 * 1000,
      },
    };
  }
}
