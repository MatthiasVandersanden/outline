import Logger from "~/utils/Logger";

/** The name of the cache that holds the HTML entry of the app. */
const APP_SHELL_CACHE = "app-shell";

/**
 * Whether a resource is needed to open the app and is cached by the service
 * worker when it is requested: script chunks, fonts and translations.
 *
 * @param resourceUrl the absolute URL of the resource.
 * @returns true if the resource should be requested again through the
 * service worker.
 */
export function isOfflineAsset(resourceUrl: string): boolean {
  let pathname: string;
  try {
    pathname = new URL(resourceUrl).pathname;
  } catch {
    return false;
  }

  return (
    (pathname.startsWith("/static/assets/") && pathname.endsWith(".js")) ||
    pathname.startsWith("/fonts/") ||
    pathname.startsWith("/locales/")
  );
}

/**
 * Fills the caches that the app needs to open without a connection. The
 * service worker only sees requests made after it took control of the page,
 * so on the first visit everything that already loaded is requested again,
 * which the browser answers from its HTTP cache. The HTML entry is stored
 * directly, as the service worker only stores it on a navigation.
 *
 * @returns a promise that resolves when the caches are filled.
 */
export async function warmOfflineCaches(): Promise<void> {
  if (!("serviceWorker" in navigator) || !("caches" in window)) {
    return;
  }

  try {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((resolve) =>
        navigator.serviceWorker.addEventListener(
          "controllerchange",
          () => resolve(),
          { once: true }
        )
      );
    }

    const assets = performance
      .getEntriesByType("resource")
      .map((entry) => entry.name)
      .filter(isOfflineAsset);

    await Promise.allSettled([
      storeAppShell(),
      ...Array.from(new Set(assets)).map((asset) => fetch(asset)),
    ]);
  } catch (err) {
    Logger.debug("lifecycle", "Failed to warm the offline caches", {
      error: err,
    });
  }
}

/**
 * Stores the HTML entry of the app, unless the service worker already stored
 * it on an earlier navigation.
 *
 * @returns a promise that resolves when the entry is stored.
 */
async function storeAppShell(): Promise<void> {
  const cache = await caches.open(APP_SHELL_CACHE);
  if (await cache.match("/")) {
    return;
  }

  const response = await fetch("/", { credentials: "same-origin" });
  const type = response.headers.get("content-type") ?? "";
  if (response.ok && !response.redirected && type.includes("text/html")) {
    await cache.put("/", response);
  }
}
