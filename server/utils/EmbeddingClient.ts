import env from "@server/env";
import fetch from "@server/utils/fetch";

/**
 * Creates embeddings with the model that the Ollama server at EMBEDDINGS_URL
 * runs, by default bge-m3.
 */
export class EmbeddingClient {
  /** The number of dimensions that the embedding columns store. */
  public static readonly dimensions = 1024;

  /** The number of texts sent to the server in one request. */
  public static readonly batchSize = 16;

  /**
   * The time limit of one request. A server on a CPU may need to load the
   * model into memory first, which can take a while.
   */
  public static readonly timeout = 5 * 60 * 1000;

  /**
   * Whether an embedding server is configured.
   *
   * @returns true if EMBEDDINGS_URL is set.
   */
  public static get isConfigured(): boolean {
    return !!env.EMBEDDINGS_URL;
  }

  /**
   * The name of the embedding model.
   *
   * @returns the model name.
   */
  public static get model(): string {
    return env.EMBEDDINGS_MODEL;
  }

  /**
   * Creates an embedding for each text.
   *
   * @param inputs the texts to embed.
   * @returns the embeddings, in the order of the inputs.
   * @throws Error if no server is configured, the request fails, or the model
   *   returns vectors of the wrong size.
   */
  public static async embed(inputs: string[]): Promise<number[][]> {
    const results: number[][] = [];

    for (let i = 0; i < inputs.length; i += EmbeddingClient.batchSize) {
      const batch = inputs.slice(i, i + EmbeddingClient.batchSize);
      results.push(...(await EmbeddingClient.embedBatch(batch)));
    }

    return results;
  }

  /**
   * Formats an embedding as a pgvector literal.
   *
   * @param embedding the embedding.
   * @returns the literal, such as "[0.1,0.2]".
   */
  public static toVectorLiteral(embedding: number[]): string {
    return `[${embedding.join(",")}]`;
  }

  private static async embedBatch(inputs: string[]): Promise<number[][]> {
    const url = env.EMBEDDINGS_URL;
    if (!url) {
      throw new Error("EMBEDDINGS_URL is not configured");
    }

    // The URL is set by the administrator, and usually points to a container
    // on the same private network.
    const response = await fetch(`${url}/api/embed`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: EmbeddingClient.model,
        input: inputs,
        truncate: true,
      }),
      allowPrivateIPAddress: true,
      timeout: EmbeddingClient.timeout,
    });

    if (!response.ok) {
      throw new Error(
        `Embedding request failed with status ${response.status}`
      );
    }

    const body: unknown = await response.json();
    const embeddings =
      typeof body === "object" && body !== null && "embeddings" in body
        ? body.embeddings
        : undefined;

    if (
      !Array.isArray(embeddings) ||
      embeddings.length !== inputs.length ||
      !embeddings.every(
        (embedding): embedding is number[] =>
          Array.isArray(embedding) &&
          embedding.length === EmbeddingClient.dimensions &&
          embedding.every((value) => typeof value === "number")
      )
    ) {
      throw new Error(
        `Embedding model "${EmbeddingClient.model}" did not return ${inputs.length} vectors of ${EmbeddingClient.dimensions} dimensions`
      );
    }

    return embeddings;
  }
}
