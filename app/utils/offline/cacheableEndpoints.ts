/**
 * The read-only API endpoints whose responses are kept for offline use. These
 * are the requests needed to show the sidebar and to open a document that was
 * visited before. An endpoint that changes data, that returns credentials, or
 * that an offline document does not need must not be added.
 *
 * `auth.info` is left out on purpose: the session is kept by the auth store,
 * and the request is what tells the app that the server is reachable again.
 */
const cacheableEndpoints = new Set<string>([
  "/collections.info",
  "/collections.list",
  "/collections.documents",
  "/comments.list",
  "/documents.info",
  "/documents.list",
  "/documents.drafts",
  "/documents.tags",
  "/emojis.list",
  "/groups.list",
  "/groupMemberships.list",
  "/pins.list",
  "/reactions.list",
  "/relationships.list",
  "/shares.info",
  "/stars.list",
  "/subscriptions.info",
  "/templates.info",
  "/templates.list",
  "/userMemberships.list",
  "/users.info",
  "/users.list",
  "/views.list",
]);

/**
 * Whether the response of an API endpoint is kept for offline use.
 *
 * @param path the path of the endpoint, relative to the API, such as
 * `/documents.info`.
 * @returns true if the response is kept.
 */
export function isCacheableEndpoint(path: string): boolean {
  return cacheableEndpoints.has(path);
}
