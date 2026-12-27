// @vitest-isolate true
import { Readable } from "node:stream";
import fetch from "./fetch";
import {
  emptyLinkMetadata,
  fetchLinkMetadata,
  maxMetadataBytes,
  parseLinkMetadata,
} from "./linkMetadata";

vi.mock("./fetch", () => ({
  default: vi.fn(),
  chromeUserAgent: "test-agent",
}));

const mockedFetch = vi.mocked(fetch);

/** Build the parts of a response that the metadata reader uses. */
const respond = ({
  body,
  contentType = "text/html; charset=utf-8",
  ok = true,
  url = "https://example.com/page",
}: {
  body: Readable;
  contentType?: string;
  ok?: boolean;
  url?: string;
}) =>
  mockedFetch.mockResolvedValue({
    ok,
    url,
    body,
    headers: new Headers({ "content-type": contentType }),
  } as unknown as Awaited<ReturnType<typeof fetch>>);

describe("parseLinkMetadata", () => {
  it("prefers Open Graph tags and resolves relative addresses", () => {
    const html = `<html><head>
      <title>Plain title</title>
      <meta name="description" content="Plain description">
      <meta property="og:title" content="OG &amp; title">
      <meta property="og:description" content="OG description">
      <meta property="og:image" content="/images/cover.png">
      <link rel="icon" href="icon.svg">
    </head><body></body></html>`;

    expect(parseLinkMetadata(html, "https://example.com/blog/post")).toEqual({
      title: "OG & title",
      description: "OG description",
      image: "https://example.com/images/cover.png",
      favicon: "https://example.com/blog/icon.svg",
    });
  });

  it("falls back to the title, description and default icon", () => {
    const html = `<title>  Plain
      title </title><meta name="Description" content="Plain description">`;

    expect(parseLinkMetadata(html, "https://example.com/a")).toEqual({
      title: "Plain title",
      description: "Plain description",
      image: null,
      favicon: "https://example.com/favicon.ico",
    });
  });

  it("drops addresses that are not http or https", () => {
    const html = `<meta property="og:image" content="javascript:alert(1)">
      <link rel="icon" href="data:image/png;base64,AAAA">`;
    const metadata = parseLinkMetadata(html, "https://example.com/");

    expect(metadata.image).toBeNull();
    expect(metadata.favicon).toEqual("https://example.com/favicon.ico");
  });

  it("limits the length of the text and does not run scripts", () => {
    const html = `<title>${"t".repeat(1000)}</title>
      <script>document.title = "changed"</script>`;
    const metadata = parseLinkMetadata(html, "https://example.com/");

    expect(metadata.title).toHaveLength(300);
    expect(metadata.title).not.toContain("changed");
  });

  it("reads a page that is cut off", () => {
    const html = `<html><head><meta property="og:title" content="Title"><meta property="og:desc`;
    expect(parseLinkMetadata(html, "https://example.com/").title).toEqual(
      "Title"
    );
  });
});

describe("fetchLinkMetadata", () => {
  beforeEach(() => {
    mockedFetch.mockReset();
  });

  it("never allows private addresses and limits redirects and time", async () => {
    respond({ body: Readable.from(["<title>Hello</title>"]) });

    const metadata = await fetchLinkMetadata("https://example.com/page");
    expect(metadata.title).toEqual("Hello");

    const init = mockedFetch.mock.calls[0][1];
    expect(init?.allowIPAddressList).toEqual([]);
    expect(init?.follow).toBeLessThanOrEqual(5);
    expect(init?.timeout).toBeGreaterThan(0);
  });

  it("resolves addresses against the page that answered", async () => {
    respond({
      body: Readable.from(['<link rel="icon" href="/i.png"><title>x</title>']),
      url: "https://other.example.org/landing",
    });

    const metadata = await fetchLinkMetadata("https://example.com/page");
    expect(metadata.favicon).toEqual("https://other.example.org/i.png");
  });

  it("does not read a response that is not HTML", async () => {
    const body = Readable.from(["{}"]);
    const read = vi.spyOn(body, "read");
    respond({ body, contentType: "application/json" });

    expect(await fetchLinkMetadata("https://example.com/data")).toEqual(
      emptyLinkMetadata
    );
    expect(read).not.toHaveBeenCalled();
  });

  it("does not read an error response", async () => {
    respond({ body: Readable.from(["<title>Nope</title>"]), ok: false });

    expect(await fetchLinkMetadata("https://example.com/missing")).toEqual(
      emptyLinkMetadata
    );
  });

  it("stops reading at the size limit", async () => {
    const chunk = Buffer.alloc(64 * 1024, "a");
    let produced = 0;
    const body = new Readable({
      read() {
        produced += chunk.length;
        this.push(chunk);
      },
    });
    respond({ body });

    await fetchLinkMetadata("https://example.com/huge");
    expect(body.destroyed).toBe(true);
    expect(produced).toBeLessThanOrEqual(maxMetadataBytes * 2);
  });

  it("returns empty metadata when the request fails", async () => {
    mockedFetch.mockRejectedValue(
      new Error("DNS lookup 10.0.0.1 is not allowed")
    );

    expect(await fetchLinkMetadata("https://internal.example.com/")).toEqual(
      emptyLinkMetadata
    );
  });
});
