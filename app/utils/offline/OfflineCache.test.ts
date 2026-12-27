import "fake-indexeddb/auto";
import { OfflineCache } from "./OfflineCache";

let counter = 0;

/**
 * Creates a cache of a user that no other test uses.
 *
 * @param limits the limits of the cache.
 * @returns the cache.
 */
function createCache(limits?: ConstructorParameters<typeof OfflineCache>[2]) {
  counter++;
  return new OfflineCache("team", `user-${counter}`, limits);
}

describe("OfflineCache", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("returns undefined for a request that was never stored", async () => {
    const cache = createCache();

    expect(await cache.get("/documents.info", { id: "a" })).toBeUndefined();
  });

  it("returns the stored response of a request", async () => {
    const cache = createCache();
    const response = { data: { id: "a", title: "Welcome" }, policies: [] };

    await cache.set("/documents.info", { id: "a" }, response);

    expect(await cache.get("/documents.info", { id: "a" })).toEqual(response);
    expect(await cache.get("/documents.info", { id: "b" })).toBeUndefined();
    expect(await cache.get("/collections.info", { id: "a" })).toBeUndefined();
  });

  it("replaces an earlier response of the same request", async () => {
    const cache = createCache();

    await cache.set("/documents.info", { id: "a" }, { data: { title: "One" } });
    await cache.set("/documents.info", { id: "a" }, { data: { title: "Two" } });

    expect(await cache.get("/documents.info", { id: "a" })).toEqual({
      data: { title: "Two" },
    });
  });

  it("ignores the order of the parameters", async () => {
    const cache = createCache();

    await cache.set("/documents.list", { limit: 25, offset: 0 }, { data: [] });

    expect(
      await cache.get("/documents.list", { offset: 0, limit: 25 })
    ).toEqual({ data: [] });
    expect(OfflineCache.requestKey("/pins.list", undefined)).toEqual(
      OfflineCache.requestKey("/pins.list", {})
    );
  });

  it("keeps the responses of different users apart", async () => {
    const first = new OfflineCache("team", "user-first");
    const second = new OfflineCache("team", "user-second");

    await first.set("/documents.info", { id: "a" }, { data: { id: "a" } });

    expect(await second.get("/documents.info", { id: "a" })).toBeUndefined();
    expect(OfflineCache.databaseName("team", "user-first")).not.toEqual(
      OfflineCache.databaseName("team", "user-second")
    );
  });

  it("removes a response", async () => {
    const cache = createCache();

    await cache.set("/documents.info", { id: "a" }, { data: {} });
    await cache.delete("/documents.info", { id: "a" });

    expect(await cache.get("/documents.info", { id: "a" })).toBeUndefined();
  });

  it("does not serve a response that is older than the maximum age", async () => {
    const cache = createCache({ maxAge: 1000 });
    const now = vi.spyOn(Date, "now").mockReturnValue(10_000);

    await cache.set("/documents.info", { id: "a" }, { data: {} });
    now.mockReturnValue(10_500);
    expect(await cache.get("/documents.info", { id: "a" })).toEqual({
      data: {},
    });

    now.mockReturnValue(11_001);
    expect(await cache.get("/documents.info", { id: "a" })).toBeUndefined();

    // The expired response was removed, not only skipped.
    now.mockReturnValue(10_500);
    expect(await cache.get("/documents.info", { id: "a" })).toBeUndefined();
  });

  it("removes the oldest responses when over the limit", async () => {
    const cache = createCache({ maxEntries: 2 });
    const now = vi.spyOn(Date, "now");

    now.mockReturnValue(1);
    await cache.set("/documents.info", { id: "a" }, { data: "a" });
    now.mockReturnValue(2);
    await cache.set("/documents.info", { id: "b" }, { data: "b" });
    now.mockReturnValue(3);
    await cache.set("/documents.info", { id: "c" }, { data: "c" });

    expect(await cache.get("/documents.info", { id: "a" })).toBeUndefined();
    expect(await cache.get("/documents.info", { id: "b" })).toEqual({
      data: "b",
    });
    expect(await cache.get("/documents.info", { id: "c" })).toEqual({
      data: "c",
    });
  });

  it("drops a response that is too large, and the earlier one with it", async () => {
    const cache = createCache({ maxEntryLength: 40 });

    await cache.set("/documents.info", { id: "a" }, { data: "small" });
    await cache.set("/documents.info", { id: "a" }, { data: "x".repeat(100) });

    expect(await cache.get("/documents.info", { id: "a" })).toBeUndefined();
  });

  it("removes everything when cleared, and can be used again", async () => {
    const cache = createCache();

    await cache.set("/documents.info", { id: "a" }, { data: {} });
    await cache.clear();
    expect(await cache.get("/documents.info", { id: "a" })).toBeUndefined();

    await cache.set("/documents.info", { id: "b" }, { data: {} });
    expect(await cache.get("/documents.info", { id: "b" })).toEqual({
      data: {},
    });
  });

  it("removes the responses of every request that mentions a value", async () => {
    const cache = createCache();

    await cache.set("/documents.info", { id: "doc-one" }, { data: 1 });
    await cache.set("/comments.list", { documentId: "doc-one" }, { data: 2 });
    await cache.set("/documents.info", { id: "doc-two" }, { data: 3 });

    await cache.deleteContaining("doc-one");

    expect(
      await cache.get("/documents.info", { id: "doc-one" })
    ).toBeUndefined();
    expect(
      await cache.get("/comments.list", { documentId: "doc-one" })
    ).toBeUndefined();
    expect(await cache.get("/documents.info", { id: "doc-two" })).toEqual({
      data: 3,
    });
  });

  it("removes the responses stored before a point in time", async () => {
    const cache = createCache();
    const now = vi.spyOn(Date, "now");

    now.mockReturnValue(1000);
    await cache.set("/documents.info", { id: "old" }, { data: 1 });
    now.mockReturnValue(2000);
    await cache.set("/documents.info", { id: "new" }, { data: 2 });

    await cache.deleteStoredBefore(2000);

    expect(await cache.get("/documents.info", { id: "old" })).toBeUndefined();
    expect(await cache.get("/documents.info", { id: "new" })).toEqual({
      data: 2,
    });
  });

  it("removes responses that are too old when the database is opened", async () => {
    const cache = createCache({ maxAge: 1000 });
    const now = vi.spyOn(Date, "now");

    now.mockReturnValue(1000);
    await cache.set("/documents.info", { id: "a" }, { data: 1 });
    cache.close();

    now.mockReturnValue(5000);
    await cache.set("/documents.info", { id: "b" }, { data: 2 });
    now.mockReturnValue(1500);

    await vi.waitFor(async () =>
      expect(await cache.get("/documents.info", { id: "a" })).toBeUndefined()
    );
  });

  it("removes the databases that other sessions left behind", async () => {
    const mine = createCache();
    const other = createCache();
    await mine.set("/documents.info", { id: "a" }, { data: 1 });
    await other.set("/documents.info", { id: "a" }, { data: 2 });
    other.close();

    const keep = OfflineCache.databaseName("team", `user-${counter - 1}`);
    await OfflineCache.sweep(() => keep);

    expect(await mine.get("/documents.info", { id: "a" })).toEqual({ data: 1 });
    expect(await other.get("/documents.info", { id: "a" })).toBeUndefined();
  });

  it("resolves when the database cannot be opened", async () => {
    const cache = createCache();
    vi.spyOn(window.indexedDB, "open").mockImplementation(() => {
      throw new DOMException("Storage is disabled", "SecurityError");
    });

    await expect(
      cache.set("/documents.info", { id: "a" }, { data: {} })
    ).resolves.toBeUndefined();
    expect(await cache.get("/documents.info", { id: "a" })).toBeUndefined();
  });
});
