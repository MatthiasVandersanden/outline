import { isCacheableEndpoint } from "./cacheableEndpoints";
import { isOfflineAsset } from "./warmCaches";

describe("isCacheableEndpoint", () => {
  it("keeps the requests that open a document", () => {
    expect(isCacheableEndpoint("/documents.info")).toBe(true);
    expect(isCacheableEndpoint("/collections.list")).toBe(true);
    expect(isCacheableEndpoint("/collections.documents")).toBe(true);
  });

  it("does not keep requests that change data", () => {
    expect(isCacheableEndpoint("/documents.update")).toBe(false);
    expect(isCacheableEndpoint("/documents.create")).toBe(false);
    expect(isCacheableEndpoint("/documents.delete")).toBe(false);
    expect(isCacheableEndpoint("/views.create")).toBe(false);
  });

  it("does not keep the session or credentials", () => {
    expect(isCacheableEndpoint("/auth.info")).toBe(false);
    expect(isCacheableEndpoint("/apiKeys.list")).toBe(false);
    expect(isCacheableEndpoint("/oauthClients.info")).toBe(false);
    expect(isCacheableEndpoint("/webhookSubscriptions.list")).toBe(false);
  });

  it("only matches the whole path", () => {
    expect(isCacheableEndpoint("documents.info")).toBe(false);
    expect(isCacheableEndpoint("/documents.info/")).toBe(false);
    expect(isCacheableEndpoint("https://example.com/documents.info")).toBe(
      false
    );
  });
});

describe("isOfflineAsset", () => {
  it("matches script chunks, fonts and translations", () => {
    expect(
      isOfflineAsset("https://app.test/static/assets/index.abc123.js")
    ).toBe(true);
    expect(isOfflineAsset("https://cdn.test/fonts/Inter.var.woff2")).toBe(true);
    expect(isOfflineAsset("https://app.test/locales/nl_NL.json")).toBe(true);
  });

  it("does not match API requests, other files or invalid URLs", () => {
    expect(isOfflineAsset("https://app.test/api/documents.info")).toBe(false);
    expect(isOfflineAsset("https://app.test/static/assets/index.css")).toBe(
      false
    );
    expect(isOfflineAsset("https://app.test/api/files.get?id=1.js")).toBe(
      false
    );
    expect(isOfflineAsset("not a url")).toBe(false);
  });
});
