import { action, makeObservable, observable } from "mobx";
import type { JSONObject } from "@shared/types";
import { Second } from "@shared/utils/time";
import { CoalescedFetch } from "~/models/base/CoalescedFetch";
import { client, type OfflineHandler } from "~/utils/ApiClient";
import { OfflineCache } from "~/utils/offline/OfflineCache";
import { isCacheableEndpoint } from "~/utils/offline/cacheableEndpoints";
import type RootStore from "./RootStore";

/**
 * How soon the server is first asked whether it is reachable again. A single
 * failed request is often a brief interruption.
 */
const FIRST_PROBE_DELAY = 3 * Second.ms;

/** The shortest value of a request that is taken for an id or a slug. */
const MIN_ID_LENGTH = 10;

/** How often the server is asked after that. */
const PROBE_INTERVAL = 10 * Second.ms;

/**
 * How many requests in a row must fail before the server counts as
 * unreachable. One failed request can be a blocked or interrupted request,
 * and is followed by a request for the session to make sure.
 */
const FAILURES_BEFORE_OFFLINE = 2;

/**
 * Follows whether the server can be reached and keeps the app usable while it
 * cannot: the responses of read-only requests are kept in a cache of the
 * signed-in user, and are served again while the server is unreachable.
 * Requests that change data are never kept or replayed.
 */
export default class ConnectivityStore implements OfflineHandler {
  /** Whether the server could not be reached by the most recent request. */
  @observable
  public isOffline = !isBrowserOnline();

  /** Whether cached responses were served since the server last answered. */
  @observable
  public hasStaleData = false;

  constructor(rootStore: RootStore) {
    makeObservable(this);
    this.rootStore = rootStore;
    client.setOfflineHandler(this);

    if (typeof window !== "undefined") {
      window.addEventListener("offline", this.handleBrowserOffline);
      window.addEventListener("online", this.handleBrowserOnline);
    }
    if (this.isOffline) {
      this.startProbing();
    }
  }

  /**
   * Sets the user whose cache is read and written. Without a user nothing is
   * kept or served.
   *
   * @param teamId the id of the team the user is signed in to, if any.
   * @param userId the id of the signed-in user, if any.
   */
  public setSession = (
    teamId: string | null | undefined,
    userId: string | null | undefined
  ) => {
    const name =
      teamId && userId ? OfflineCache.databaseName(teamId, userId) : undefined;
    if (name === this.cacheName) {
      return;
    }

    // The responses of the earlier session must not stay on the device.
    void this.cache?.clear();
    this.cacheName = name;
    this.cache =
      teamId && userId && OfflineCache.isSupported
        ? new OfflineCache(teamId, userId)
        : undefined;
    this.isCacheCurrent = false;

    // Once is enough: later sessions remove their own cache when they end.
    if (name && !this.hasSwept) {
      this.hasSwept = true;
      void OfflineCache.sweep(() => this.cacheName);
    }
  };

  /**
   * Removes everything that was kept for the signed-in user. Called when the
   * user is logged out, before the session is forgotten.
   *
   * @returns a promise that resolves when the cache is removed.
   */
  public clearCache = async (): Promise<void> => {
    // Detach the cache first, so that a response that arrives while the
    // database is being deleted cannot create it again.
    const cache = this.cache;
    this.cache = undefined;
    this.cacheName = undefined;
    this.setStale(false);
    await cache?.clear();
  };

  /**
   * Records that the server answered a request. The responses that were kept
   * before this online session are removed, so that the cache only holds
   * what the user could read the last time the server was reachable. Data
   * that was served from the cache is fetched again.
   */
  @action
  public handleReachable = () => {
    this.failures = 0;

    if (!this.isCacheCurrent) {
      this.isCacheCurrent = true;
      void this.cache?.deleteStoredBefore(Date.now());
    }
    if (!this.isOffline) {
      return;
    }
    this.isOffline = false;
    this.stopProbing();

    if (!this.hasStaleData) {
      return;
    }
    this.hasStaleData = false;

    // The sidebar is always mounted, so nothing else would fetch it again.
    // An open document fetches itself again when the connection returns.
    this.rootStore.collections.fetchAll().catch(() => undefined);
  };

  /**
   * Records that a request failed without an answer from the server. The
   * server counts as unreachable when the browser has no connection, or when
   * a second request in a row fails. The first failure asks for the session
   * at once, which is that second request if nothing else is.
   */
  @action
  public handleUnreachable = () => {
    if (this.isOffline) {
      return;
    }

    this.failures++;
    if (this.failures < FAILURES_BEFORE_OFFLINE && isBrowserOnline()) {
      this.probe();
      return;
    }
    this.goOffline();
  };

  /**
   * Reads the kept response of a request, if the endpoint is kept.
   *
   * @param path the path of the API endpoint.
   * @param data the parameters of the request.
   * @returns the response, or undefined if none is kept.
   */
  public read = async (
    path: string,
    data: JSONObject | undefined
  ): Promise<unknown> => {
    if (!this.cache || !isCacheableEndpoint(path)) {
      return undefined;
    }

    const response = await this.cache.get(path, data);
    if (response !== undefined) {
      this.setStale(true);
    }
    return response;
  };

  /**
   * Keeps the response of a request, if the endpoint is kept.
   *
   * @param path the path of the API endpoint.
   * @param data the parameters of the request.
   * @param response the parsed response.
   */
  public store = (
    path: string,
    data: JSONObject | undefined,
    response: unknown
  ) => {
    if (this.cache && isCacheableEndpoint(path)) {
      void this.cache.set(path, data, response);
    }
  };

  /**
   * Removes what is kept for a request that the server refused. When the
   * request names a document or a collection, every response that mentions
   * it is removed, as the user may no longer read it.
   *
   * @param path the path of the API endpoint.
   * @param data the parameters of the request.
   */
  public forget = (path: string, data: JSONObject | undefined) => {
    if (!this.cache || !isCacheableEndpoint(path)) {
      return;
    }

    const id = data?.id ?? data?.documentId ?? data?.collectionId;
    if (typeof id === "string" && id.length >= MIN_ID_LENGTH) {
      void this.cache.deleteContaining(id);
      return;
    }
    void this.cache.delete(path, data);
  };

  /**
   * Asks the server for the session. Any answer marks the server as reachable
   * through the API client, and a successful one also renews the token that
   * the collaboration server needs to reconnect.
   */
  private probe = () => {
    if (!this.rootStore.auth.authenticated) {
      return;
    }
    this.probeFetch
      .run(() => this.rootStore.auth.fetchAuth())
      .catch(() => undefined);
  };

  private handleBrowserOffline = () => {
    if (!this.isOffline) {
      this.goOffline();
    }
  };

  @action
  private goOffline() {
    this.isOffline = true;

    // What is kept now is what is served while offline. The next answer of
    // the server starts a new online session.
    this.isCacheCurrent = false;
    this.startProbing();
  }

  private handleBrowserOnline = () => {
    if (this.isOffline) {
      this.probe();
    }
  };

  private startProbing(delay = FIRST_PROBE_DELAY) {
    this.probeTimer ??= setTimeout(() => {
      this.probeTimer = undefined;
      this.startProbing(PROBE_INTERVAL);
      this.probe();
    }, delay);
  }

  private stopProbing() {
    if (this.probeTimer !== undefined) {
      clearTimeout(this.probeTimer);
      this.probeTimer = undefined;
    }
  }

  @action
  private setStale(value: boolean) {
    this.hasStaleData = value;
  }

  private rootStore: RootStore;

  private cache?: OfflineCache;

  private cacheName?: string;

  /** Whether the cache was emptied of the responses of earlier sessions. */
  private isCacheCurrent = false;

  /** Whether the caches that other sessions left behind were removed. */
  private hasSwept = false;

  /** How many requests failed in a row without an answer. */
  private failures = 0;

  private probeFetch = new CoalescedFetch<void>();

  private probeTimer?: ReturnType<typeof setTimeout>;
}

/**
 * Whether the browser reports a network connection. A connection does not
 * mean that the server can be reached, so this is only the first guess.
 *
 * @returns false if the browser is certain that there is no connection.
 */
function isBrowserOnline(): boolean {
  return typeof navigator === "undefined" || navigator.onLine !== false;
}
