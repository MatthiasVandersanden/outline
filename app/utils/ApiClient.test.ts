import { client, type OfflineHandler } from "./ApiClient";
import { AuthorizationError, NetworkError } from "./errors";

vi.unmock("~/utils/ApiClient");

describe("ApiClient.batch", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("should send a lone request to its own endpoint", async () => {
    const fetch = vi
      .spyOn(client, "fetch")
      .mockResolvedValue({ data: { id: "1" } });

    const [result] = await Promise.all(
      client.batch(() => [client.post("/stars.create", { documentId: "a" })])
    );

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(
      "/stars.create",
      "POST",
      { documentId: "a" },
      undefined
    );
    expect(result).toEqual({ data: { id: "1" } });
  });

  it("should send multiple requests in a single batch", async () => {
    const fetch = vi.spyOn(client, "fetch").mockResolvedValue({
      data: [
        { ok: true, status: 200, data: { id: "1" } },
        { ok: true, status: 200, data: { id: "2" } },
      ],
    });

    const results = await Promise.all(
      client.batch(() => [
        client.post("/stars.create", { documentId: "a" }),
        client.post("/stars.create", { documentId: "b" }),
      ])
    );

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0]).toEqual("/batch");
    expect(results).toEqual([
      { data: { id: "1" }, policies: undefined },
      { data: { id: "2" }, policies: undefined },
    ]);
  });

  it("should reject a lone request when it fails", async () => {
    vi.spyOn(client, "fetch").mockRejectedValue(new Error("Failed"));

    const [result] = await Promise.allSettled(
      client.batch(() => [client.post("/stars.create", { documentId: "a" })])
    );

    expect(result.status).toEqual("rejected");
  });
});

describe("ApiClient offline handler", () => {
  /**
   * Creates a handler that keeps responses in memory.
   *
   * @param isOffline whether the server is believed to be unreachable.
   * @returns the handler.
   */
  function createHandler(isOffline = false) {
    const responses = new Map<string, unknown>();
    const key = (path: string, data: unknown) =>
      `${path}:${JSON.stringify(data)}`;
    const handler: OfflineHandler = {
      isOffline,
      handleReachable: vi.fn(),
      handleUnreachable: vi.fn(),
      read: vi.fn(async (path, data) => responses.get(key(path, data))),
      store: vi.fn((path, data, response) => {
        responses.set(key(path, data), response);
      }),
      forget: vi.fn((path, data) => {
        responses.delete(key(path, data));
      }),
    };
    return handler;
  }

  /**
   * Replaces the network with a single answer.
   *
   * @param status the status of the answer.
   * @param body the JSON body of the answer.
   * @returns the mocked fetch function.
   */
  function respondWith(status: number, body: unknown) {
    const fetch = vi.fn(
      async () => new Response(JSON.stringify(body), { status })
    );
    vi.stubGlobal("fetch", fetch);
    return fetch;
  }

  /**
   * Makes every request fail without an answer.
   *
   * @returns the mocked fetch function.
   */
  function failNetwork() {
    const fetch = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    vi.stubGlobal("fetch", fetch);
    return fetch;
  }

  afterEach(() => {
    client.setOfflineHandler(undefined);
    client.setShareId(undefined);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("stores a successful response and reports the server as reachable", async () => {
    const handler = createHandler();
    client.setOfflineHandler(handler);
    respondWith(200, { data: { id: "a" } });

    const res = await client.post("/documents.info", { id: "a" });

    expect(res).toEqual({ data: { id: "a" } });
    expect(handler.handleReachable).toHaveBeenCalled();
    expect(handler.store).toHaveBeenCalledWith(
      "/documents.info",
      { id: "a" },
      { data: { id: "a" } }
    );
  });

  it("does not report the server as reachable when a gateway answers", async () => {
    const handler = createHandler();
    client.setOfflineHandler(handler);
    respondWith(503, {});

    await expect(
      client.post("/documents.info", { id: "a" }, { retry: false })
    ).rejects.toBeDefined();
    expect(handler.handleReachable).not.toHaveBeenCalled();
  });

  it("serves the stored response when the network fails", async () => {
    const handler = createHandler();
    client.setOfflineHandler(handler);
    respondWith(200, { data: { id: "a" } });
    await client.post("/documents.info", { id: "a" });

    failNetwork();
    const res = await client.post(
      "/documents.info",
      { id: "a" },
      { retry: false }
    );

    expect(res).toEqual({ data: { id: "a" } });
    expect(handler.handleUnreachable).toHaveBeenCalled();
  });

  it("fails when the network fails and nothing is stored", async () => {
    const handler = createHandler();
    client.setOfflineHandler(handler);
    failNetwork();

    await expect(
      client.post("/documents.update", { id: "a" }, { retry: false })
    ).rejects.toBeInstanceOf(NetworkError);
    expect(handler.handleUnreachable).toHaveBeenCalled();
  });

  it("serves the stored response without a request while offline", async () => {
    const handler = createHandler(true);
    client.setOfflineHandler(handler);
    handler.store("/documents.info", { id: "a" }, { data: { id: "a" } });
    const fetch = failNetwork();

    const res = await client.post("/documents.info", { id: "a" });

    expect(res).toEqual({ data: { id: "a" } });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("does not retry a request while offline", async () => {
    const handler = createHandler(true);
    client.setOfflineHandler(handler);
    const fetch = failNetwork();

    await expect(
      client.post("/documents.update", { id: "a" })
    ).rejects.toBeInstanceOf(NetworkError);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("forgets a response that the user may no longer read", async () => {
    const handler = createHandler();
    client.setOfflineHandler(handler);
    respondWith(403, { error: "authorization_error", message: "No access" });

    await expect(
      client.post("/documents.info", { id: "a" })
    ).rejects.toBeInstanceOf(AuthorizationError);
    expect(handler.forget).toHaveBeenCalledWith("/documents.info", { id: "a" });
    expect(handler.store).not.toHaveBeenCalled();
  });

  it("does not store an error response", async () => {
    const handler = createHandler();
    client.setOfflineHandler(handler);
    respondWith(500, { error: "internal_error" });

    await expect(
      client.post("/documents.info", { id: "a" }, { retry: false })
    ).rejects.toThrow();
    expect(handler.handleReachable).toHaveBeenCalled();
    expect(handler.store).not.toHaveBeenCalled();
    expect(handler.forget).not.toHaveBeenCalled();
  });

  it("does not use the cache for a public share", async () => {
    const handler = createHandler(true);
    client.setOfflineHandler(handler);
    client.setShareId("share");
    respondWith(200, { data: { id: "a" } });

    await client.post("/documents.info", { id: "a" });

    expect(handler.read).not.toHaveBeenCalled();
    expect(handler.store).not.toHaveBeenCalled();
  });

  it("does not use the cache for an upload", async () => {
    const handler = createHandler(true);
    client.setOfflineHandler(handler);
    respondWith(200, { data: {} });

    await client.post("/attachments.create", new FormData());

    expect(handler.read).not.toHaveBeenCalled();
    expect(handler.store).not.toHaveBeenCalled();
  });
});
