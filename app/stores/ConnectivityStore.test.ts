import "fake-indexeddb/auto";
import { runInAction } from "mobx";
import "~/stores";
import RootStore from "~/stores/RootStore";
import { client } from "~/utils/ApiClient";

let counter = 0;

/** The stores of the running test, signed out when it ends. */
const created: RootStore[] = [];

/**
 * Creates the stores with a signed-in user that no other test uses.
 *
 * @returns the root store.
 */
function createStores() {
  counter++;

  // The session that the server answers with is the one that is signed in,
  // as another one would replace the cache.
  vi.mocked(client.post).mockResolvedValue({
    data: {
      user: { id: `user-${counter}` },
      team: { id: "team" },
      groups: [],
      groupUsers: [],
    },
  });
  const stores = new RootStore();
  created.push(stores);
  stores.auth.rehydrate({
    user: { id: `user-${counter}` },
    team: { id: "team" },
  } as Parameters<typeof stores.auth.rehydrate>[0]);
  return stores;
}

/**
 * Starts counting the requests for the session from now on.
 *
 * @returns a function that returns the number of requests.
 */
function sessionRequests() {
  const post = vi.mocked(client.post);
  post.mockClear();
  return () => post.mock.calls.filter(([path]) => path === "/auth.info").length;
}

/**
 * Makes two requests in a row fail, which marks the server as unreachable.
 *
 * @param connectivity the store.
 */
function goOffline(connectivity: RootStore["connectivity"]) {
  connectivity.handleUnreachable();
  connectivity.handleUnreachable();
}

describe("ConnectivityStore", () => {
  afterEach(() => {
    // The stores keep listening to the window, so an earlier one must not
    // answer the events of a later test.
    for (const stores of created.splice(0)) {
      runInAction(() => {
        stores.auth.currentUserId = null;
      });
    }
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("serves a stored response of a cacheable endpoint", async () => {
    const { connectivity } = createStores();
    const response = { data: { id: "a" } };

    connectivity.store("/documents.info", { id: "a" }, response);

    await vi.waitFor(async () =>
      expect(await connectivity.read("/documents.info", { id: "a" })).toEqual(
        response
      )
    );
    expect(connectivity.hasStaleData).toBe(true);
  });

  it("does not keep the response of another endpoint", async () => {
    const { connectivity } = createStores();

    connectivity.store("/documents.info", { id: "a" }, { data: {} });
    connectivity.store("/documents.update", { id: "a" }, { data: {} });
    connectivity.store("/auth.info", undefined, { data: {} });

    await vi.waitFor(async () =>
      expect(
        await connectivity.read("/documents.info", { id: "a" })
      ).toBeDefined()
    );
    expect(
      await connectivity.read("/documents.update", { id: "a" })
    ).toBeUndefined();
    expect(await connectivity.read("/auth.info", undefined)).toBeUndefined();
  });

  it("keeps nothing without a signed-in user", async () => {
    const stores = createStores();
    const { connectivity } = stores;

    connectivity.setSession(null, null);
    connectivity.store("/documents.info", { id: "a" }, { data: {} });

    connectivity.setSession("team", `user-${counter}`);
    expect(
      await connectivity.read("/documents.info", { id: "a" })
    ).toBeUndefined();
    expect(connectivity.hasStaleData).toBe(false);
  });

  it("does not serve the responses of another user", async () => {
    const { connectivity } = createStores();

    connectivity.store("/documents.info", { id: "a" }, { data: {} });
    await vi.waitFor(async () =>
      expect(
        await connectivity.read("/documents.info", { id: "a" })
      ).toBeDefined()
    );

    connectivity.setSession("team", "someone-else");
    expect(
      await connectivity.read("/documents.info", { id: "a" })
    ).toBeUndefined();
  });

  it("forgets a response", async () => {
    const { connectivity } = createStores();

    connectivity.store("/documents.info", { id: "a" }, { data: {} });
    await vi.waitFor(async () =>
      expect(
        await connectivity.read("/documents.info", { id: "a" })
      ).toBeDefined()
    );

    connectivity.forget("/documents.info", { id: "a" });
    await vi.waitFor(async () =>
      expect(
        await connectivity.read("/documents.info", { id: "a" })
      ).toBeUndefined()
    );
  });

  it("removes everything when the cache is cleared", async () => {
    const { connectivity } = createStores();

    connectivity.store("/documents.info", { id: "a" }, { data: {} });
    await vi.waitFor(async () =>
      expect(
        await connectivity.read("/documents.info", { id: "a" })
      ).toBeDefined()
    );

    await connectivity.clearCache();

    expect(connectivity.hasStaleData).toBe(false);
    expect(
      await connectivity.read("/documents.info", { id: "a" })
    ).toBeUndefined();
  });

  it("clears the cache when the user is logged out", async () => {
    const stores = createStores();
    const clearCache = vi.spyOn(stores.connectivity, "clearCache");

    await stores.auth.logout({ revokeToken: false, clearCache: false });

    expect(clearCache).toHaveBeenCalled();
  });

  it("follows whether the server is reachable", () => {
    const { connectivity } = createStores();
    expect(connectivity.isOffline).toBe(false);

    // One failed request can be an interruption, a second one is not.
    connectivity.handleUnreachable();
    expect(connectivity.isOffline).toBe(false);
    connectivity.handleUnreachable();
    expect(connectivity.isOffline).toBe(true);

    connectivity.handleReachable();
    expect(connectivity.isOffline).toBe(false);

    // A request that succeeds in between starts the count again.
    connectivity.handleUnreachable();
    connectivity.handleReachable();
    connectivity.handleUnreachable();
    expect(connectivity.isOffline).toBe(false);
  });

  it("asks for the session at once after a first failed request", () => {
    const stores = createStores();
    const fetchAuth = sessionRequests();

    stores.connectivity.handleUnreachable();
    expect(fetchAuth()).toBe(1);
  });

  it("removes what was kept before the server is reachable again", async () => {
    const { connectivity } = createStores();
    connectivity.handleReachable();

    connectivity.store("/documents.info", { id: "a" }, { data: {} });
    await vi.waitFor(async () =>
      expect(
        await connectivity.read("/documents.info", { id: "a" })
      ).toBeDefined()
    );

    // While online nothing is removed, as it is from this session.
    connectivity.handleReachable();
    expect(
      await connectivity.read("/documents.info", { id: "a" })
    ).toBeDefined();

    goOffline(connectivity);
    await new Promise((resolve) => setTimeout(resolve, 5));
    connectivity.handleReachable();
    await vi.waitFor(async () =>
      expect(
        await connectivity.read("/documents.info", { id: "a" })
      ).toBeUndefined()
    );
  });

  it("forgets everything about a document that was refused", async () => {
    const { connectivity } = createStores();
    const id = "0f8fad5b-d9cb-469f-a165-70867728950e";

    connectivity.store("/documents.info", { id }, { data: {} });
    connectivity.store("/comments.list", { documentId: id }, { data: [] });
    connectivity.store("/documents.info", { id: "another-document" }, {});
    await vi.waitFor(async () =>
      expect(
        await connectivity.read("/comments.list", { documentId: id })
      ).toBeDefined()
    );

    connectivity.forget("/documents.info", { id });
    await vi.waitFor(async () =>
      expect(
        await connectivity.read("/comments.list", { documentId: id })
      ).toBeUndefined()
    );
    expect(await connectivity.read("/documents.info", { id })).toBeUndefined();
    expect(
      await connectivity.read("/documents.info", { id: "another-document" })
    ).toBeDefined();
  });

  it("fetches the collections again after stale data was served", async () => {
    const stores = createStores();
    const { connectivity } = stores;
    const fetchAll = vi
      .spyOn(stores.collections, "fetchAll")
      .mockResolvedValue([]);

    goOffline(connectivity);
    connectivity.handleReachable();
    expect(fetchAll).not.toHaveBeenCalled();

    connectivity.store("/documents.info", { id: "a" }, { data: {} });
    await vi.waitFor(async () =>
      expect(
        await connectivity.read("/documents.info", { id: "a" })
      ).toBeDefined()
    );
    goOffline(connectivity);
    connectivity.handleReachable();

    expect(fetchAll).toHaveBeenCalledTimes(1);
    expect(connectivity.hasStaleData).toBe(false);
  });

  it("asks the server for the session until it is reachable", async () => {
    vi.useFakeTimers();
    const stores = createStores();
    const fetchAuth = sessionRequests();

    window.dispatchEvent(new Event("offline"));
    expect(fetchAuth()).toBe(0);

    await vi.advanceTimersByTimeAsync(3000);
    expect(fetchAuth()).toBe(1);

    await vi.advanceTimersByTimeAsync(10000);
    expect(fetchAuth()).toBe(2);

    stores.connectivity.handleReachable();
    await vi.advanceTimersByTimeAsync(60000);
    expect(fetchAuth()).toBe(2);
  });

  it("asks the server at once when the browser is back online", () => {
    const stores = createStores();
    const fetchAuth = sessionRequests();

    window.dispatchEvent(new Event("online"));
    expect(fetchAuth()).toBe(0);

    window.dispatchEvent(new Event("offline"));
    expect(stores.connectivity.isOffline).toBe(true);

    window.dispatchEvent(new Event("online"));
    expect(fetchAuth()).toBe(1);

    stores.connectivity.handleReachable();
  });
});
