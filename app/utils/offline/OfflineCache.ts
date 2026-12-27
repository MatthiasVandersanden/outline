import type { JSONObject } from "@shared/types";
import { Day } from "@shared/utils/time";
import Logger from "~/utils/Logger";
import {
  isConnectionClosedError,
  isExpectedIndexedDBError,
} from "~/utils/indexedDB";

/** Bump to discard previously cached responses when the format changes. */
const SCHEMA_VERSION = 1;

/** Name of the single object store used within the database. */
const OBJECT_STORE_NAME = "responses";

/** Name of the index that orders the responses by when they were stored. */
const STORED_AT_INDEX = "storedAt";

/** The prefix of the name of every offline cache database. */
const DATABASE_PREFIX = "outline.offline.";

/** How long opening or deleting a database may take, in milliseconds. */
const DATABASE_TIMEOUT = 10 * 1000;

/** The limits that keep the cache from growing without bound. */
export interface OfflineCacheLimits {
  /** The most responses to keep, the oldest are removed first. */
  maxEntries: number;
  /** The longest serialized response to keep, in characters. */
  maxEntryLength: number;
  /** How long a response may be served for, in milliseconds. */
  maxAge: number;
}

/** The default limits of the cache. */
export const defaultOfflineCacheLimits: OfflineCacheLimits = {
  maxEntries: 500,
  maxEntryLength: 2 * 1024 * 1024,
  maxAge: 30 * Day.ms,
};

/** A response as it is stored in the database. */
interface CachedResponse {
  /** The request the response answers. */
  key: string;
  /** The response, serialized as JSON. */
  body: string;
  /** When the response was stored, as a timestamp. */
  storedAt: number;
}

/**
 * Keeps the responses of read-only API requests in IndexedDB, so that they can
 * be served again while the server is unreachable. The database is scoped to
 * one user of one team, so that cached data is never shared between accounts
 * that use the same browser.
 *
 * Every method resolves even if the database fails, as the cache is optional
 * and must never break the request that uses it.
 */
export class OfflineCache {
  /** Whether IndexedDB is available in the current environment. */
  public static get isSupported(): boolean {
    return typeof window !== "undefined" && !!window.indexedDB;
  }

  /**
   * Builds the name of the database of one user.
   *
   * @param teamId the id of the team the user is signed in to.
   * @param userId the id of the user.
   * @returns the database name.
   */
  public static databaseName(teamId: string, userId: string): string {
    return `${DATABASE_PREFIX}${teamId}.${userId}`;
  }

  /**
   * Deletes the cache databases that other sessions left behind in this
   * browser, where the browser can list its databases.
   *
   * @param keep returns the name of the database of the current session, if
   * any. It is asked once the databases are listed, as the session can change
   * in the meantime.
   * @returns a promise that resolves when the databases are deleted.
   */
  public static async sweep(keep: () => string | undefined): Promise<void> {
    if (!OfflineCache.isSupported || !window.indexedDB.databases) {
      return;
    }

    try {
      const databases = await window.indexedDB.databases();
      const current = keep();
      await Promise.all(
        databases.map(({ name }) =>
          name && name !== current && name.startsWith(DATABASE_PREFIX)
            ? deleteDatabase(name)
            : undefined
        )
      );
    } catch (err) {
      Logger.debug("store", "Failed to remove old offline caches", {
        error: err,
      });
    }
  }

  /**
   * Builds the key of a request. Requests with the same parameters share a
   * key, whatever the order of the parameters is.
   *
   * @param path the path of the API endpoint.
   * @param data the parameters of the request.
   * @returns the key.
   */
  public static requestKey(path: string, data: JSONObject | undefined): string {
    return `${path}:${stableStringify(data ?? {})}`;
  }

  constructor(
    teamId: string,
    userId: string,
    limits: Partial<OfflineCacheLimits> = {}
  ) {
    this.name = OfflineCache.databaseName(teamId, userId);
    this.limits = { ...defaultOfflineCacheLimits, ...limits };
  }

  /**
   * Reads the cached response of a request. A response that is older than the
   * maximum age is removed instead of returned.
   *
   * @param path the path of the API endpoint.
   * @param data the parameters of the request.
   * @returns the response, or undefined if there is none.
   */
  public get = async (
    path: string,
    data: JSONObject | undefined
  ): Promise<unknown> => {
    const key = OfflineCache.requestKey(path, data);

    try {
      const record = await this.transaction("readonly", (objectStore) =>
        promisifyRequest<CachedResponse | undefined>(objectStore.get(key))
      );
      if (!record) {
        return undefined;
      }
      if (Date.now() - record.storedAt > this.limits.maxAge) {
        await this.delete(path, data);
        return undefined;
      }
      return JSON.parse(record.body);
    } catch (err) {
      this.report("Failed to read a response from the offline cache", err);
      return undefined;
    }
  };

  /**
   * Stores the response of a request, replacing an earlier response of the
   * same request. A response that is too large is not stored, and the oldest
   * responses are removed when the cache is over its limit.
   *
   * @param path the path of the API endpoint.
   * @param data the parameters of the request.
   * @param response the response to store.
   * @returns a promise that resolves when the response is stored.
   */
  public set = async (
    path: string,
    data: JSONObject | undefined,
    response: unknown
  ): Promise<void> => {
    let body: string | undefined;
    try {
      body = JSON.stringify(response);
    } catch {
      body = undefined;
    }

    // An earlier, smaller response must not be served in place of this one.
    if (body === undefined || body.length > this.limits.maxEntryLength) {
      return this.delete(path, data);
    }

    const record: CachedResponse = {
      key: OfflineCache.requestKey(path, data),
      body,
      storedAt: Date.now(),
    };

    try {
      await this.transaction("readwrite", async (objectStore) => {
        objectStore.put(record);
        const count = await promisifyRequest(objectStore.count());
        await removeOldest(objectStore, count - this.limits.maxEntries);
        return promisifyTransaction(objectStore.transaction);
      });
    } catch (err) {
      this.report("Failed to write a response to the offline cache", err);
    }
  };

  /**
   * Removes the cached response of a request, if there is one.
   *
   * @param path the path of the API endpoint.
   * @param data the parameters of the request.
   * @returns a promise that resolves when the response is removed.
   */
  public delete = async (
    path: string,
    data: JSONObject | undefined
  ): Promise<void> => {
    const key = OfflineCache.requestKey(path, data);

    try {
      await this.transaction("readwrite", (objectStore) => {
        objectStore.delete(key);
        return promisifyTransaction(objectStore.transaction);
      });
    } catch (err) {
      this.report("Failed to remove a response from the offline cache", err);
    }
  };

  /**
   * Removes the cached responses of every request that mentions a value, such
   * as the id of a document that the user may no longer read.
   *
   * @param text the text to look for in the requests.
   * @returns a promise that resolves when the responses are removed.
   */
  public deleteContaining = async (text: string): Promise<void> => {
    try {
      await this.transaction("readwrite", async (objectStore) => {
        await removeMatching(objectStore.openCursor(), (cursor) =>
          String(cursor.key).includes(text)
        );
        return promisifyTransaction(objectStore.transaction);
      });
    } catch (err) {
      this.report("Failed to remove responses from the offline cache", err);
    }
  };

  /**
   * Removes the responses that were stored before a point in time.
   *
   * @param timestamp the point in time, as a timestamp.
   * @returns a promise that resolves when the responses are removed.
   */
  public deleteStoredBefore = async (timestamp: number): Promise<void> => {
    try {
      await this.transaction("readwrite", async (objectStore) => {
        await removeMatching(
          objectStore
            .index(STORED_AT_INDEX)
            .openCursor(IDBKeyRange.upperBound(timestamp, true)),
          () => true
        );
        return promisifyTransaction(objectStore.transaction);
      });
    } catch (err) {
      this.report("Failed to remove old responses from the offline cache", err);
    }
  };

  /**
   * Removes every cached response by deleting the database. The cache can be
   * used again afterwards.
   *
   * @returns a promise that resolves when the database is deleted.
   */
  public clear = async (): Promise<void> => {
    this.close();

    try {
      await deleteDatabase(this.name);
    } catch (err) {
      this.report("Failed to clear the offline cache", err);
    }
  };

  /**
   * Closes the connection to the database, if one is open. A later read or
   * write opens a new connection.
   */
  public close = (): void => {
    this.connection?.close();
    this.forget();
  };

  /**
   * Runs an operation against the object store. The browser can close the
   * connection at any time, so a closed connection is opened again for one
   * more attempt.
   *
   * @param mode the mode of the transaction.
   * @param run the operation to run against the object store.
   * @returns the result of the operation.
   */
  private transaction = async <R>(
    mode: IDBTransactionMode,
    run: (objectStore: IDBObjectStore) => Promise<R>
  ): Promise<R> => {
    try {
      return await run(await this.objectStore(mode));
    } catch (err) {
      if (!isConnectionClosedError(err)) {
        throw err;
      }
      this.close();
      return run(await this.objectStore(mode));
    }
  };

  private objectStore = async (
    mode: IDBTransactionMode
  ): Promise<IDBObjectStore> => {
    const database = await this.open();
    try {
      return database
        .transaction(OBJECT_STORE_NAME, mode)
        .objectStore(OBJECT_STORE_NAME);
    } catch (err) {
      this.forget();
      throw err;
    }
  };

  private open = (): Promise<IDBDatabase> => {
    if (this.database) {
      return this.database;
    }

    const opening = new Promise<IDBDatabase>((resolve, reject) => {
      const request = window.indexedDB.open(this.name, SCHEMA_VERSION);
      let isAbandoned = false;
      const abandon = (message: string) => {
        isAbandoned = true;
        this.forget();
        reject(new Error(message));
      };
      const timer = setTimeout(
        () => abandon(`Opening ${this.name} timed out`),
        DATABASE_TIMEOUT
      );

      request.onupgradeneeded = () => {
        const database = request.result;
        if (database.objectStoreNames.contains(OBJECT_STORE_NAME)) {
          database.deleteObjectStore(OBJECT_STORE_NAME);
        }
        database
          .createObjectStore(OBJECT_STORE_NAME, { keyPath: "key" })
          .createIndex(STORED_AT_INDEX, "storedAt");
      };
      request.onsuccess = () => {
        const database = request.result;
        clearTimeout(timer);

        // The caller was already told that opening failed.
        if (isAbandoned) {
          database.close();
          return;
        }
        this.connection = database;

        // Another tab is deleting or upgrading the database. Close the
        // connection so that it is not blocked, and open it again when needed.
        database.onversionchange = () => {
          database.close();
          this.forget(database);
        };
        database.onclose = () => this.forget(database);
        resolve(database);
      };
      request.onerror = () => {
        clearTimeout(timer);
        this.forget();
        reject(request.error);
      };
      request.onblocked = () => {
        clearTimeout(timer);
        abandon(`Opening ${this.name} was blocked`);
      };
    });
    this.database = opening;

    // Responses that are too old to be served are removed when the database
    // is opened, so that they do not stay on the device until they are read.
    opening
      .then(() => this.deleteStoredBefore(Date.now() - this.limits.maxAge))
      .catch(() => undefined);
    return opening;
  };

  /**
   * Discards the cached connection so that the next operation opens a new
   * one, unless the connection was already replaced.
   *
   * @param database the connection that closed, if known.
   */
  private forget = (database?: IDBDatabase) => {
    if (database && this.connection !== database) {
      return;
    }
    this.connection = undefined;
    this.database = undefined;
  };

  private report = (message: string, err: unknown) => {
    const extra = { database: this.name, error: err };

    if (isExpectedIndexedDBError(err)) {
      Logger.debug("store", message, extra);
      return;
    }
    Logger.warn(message, extra);
  };

  private name: string;

  private limits: OfflineCacheLimits;

  private database?: Promise<IDBDatabase>;

  private connection?: IDBDatabase;
}

/**
 * Serializes a value as JSON with the keys of every object in order, so that
 * equal values always give the same text.
 *
 * @param value the value to serialize.
 * @returns the JSON text.
 */
function stableStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(",")}]`;
  }
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/**
 * Removes the responses that were stored first.
 *
 * @param objectStore the object store, in a readwrite transaction.
 * @param count how many responses to remove.
 * @returns a promise that resolves when the responses are removed.
 */
function removeOldest(
  objectStore: IDBObjectStore,
  count: number
): Promise<void> {
  if (count <= 0) {
    return Promise.resolve();
  }

  let remaining = count;
  return removeMatching(
    objectStore.index(STORED_AT_INDEX).openCursor(),
    () => remaining-- > 0,
    true
  );
}

/**
 * Removes the responses of a cursor that match.
 *
 * @param request the request that opens the cursor, in a readwrite
 * transaction.
 * @param matches whether the response under the cursor is removed.
 * @param stopAtMismatch whether to stop at the first response that is kept.
 * @returns a promise that resolves when the cursor is at its end.
 */
function removeMatching(
  request: IDBRequest<IDBCursorWithValue | null>,
  matches: (cursor: IDBCursorWithValue) => boolean,
  stopAtMismatch = false
): Promise<void> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) {
        resolve();
        return;
      }
      if (matches(cursor)) {
        cursor.delete();
      } else if (stopAtMismatch) {
        resolve();
        return;
      }
      cursor.continue();
    };
    request.onerror = () => reject(request.error);
  });
}

/**
 * Deletes a database. Resolves when another tab blocks the deletion, as that
 * tab closes its connection and the deletion completes without us, and when
 * the browser does not answer in time.
 *
 * @param name the name of the database.
 * @returns a promise that resolves when the deletion is done or under way.
 */
function deleteDatabase(name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, DATABASE_TIMEOUT);
    const request = window.indexedDB.deleteDatabase(name);
    request.onsuccess = () => {
      clearTimeout(timer);
      resolve();
    };
    request.onerror = () => {
      clearTimeout(timer);
      reject(request.error);
    };
    request.onblocked = () => {
      clearTimeout(timer);
      resolve();
    };
  });
}

/**
 * Converts an IndexedDB request into a promise.
 *
 * @param request the request to convert.
 * @returns a promise that resolves with the result of the request.
 */
function promisifyRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Converts an IndexedDB transaction into a promise.
 *
 * @param transaction the transaction to convert.
 * @returns a promise that resolves when the transaction completes.
 */
function promisifyTransaction(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () =>
      reject(
        transaction.error ??
          new DOMException("The transaction was aborted", "AbortError")
      );
  });
}
