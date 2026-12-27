import { coverAttachmentId, isSignedCover, parseCover } from "./cover";

const attachment =
  "/api/attachments.redirect?id=5b2f6a0e-6c1c-4b0c-9a0b-3f0d1a2b3c4d";

describe("parseCover", () => {
  it("should parse a color", () => {
    expect(parseCover("color:#FF0000")).toEqual({
      type: "color",
      color: "#FF0000",
    });
    expect(parseCover("color:red")).toBeUndefined();
  });

  it("should parse an attachment and an HTTPS image", () => {
    expect(parseCover(attachment)).toEqual({ type: "image", url: attachment });
    expect(parseCover("https://example.com/a.png")).toEqual({
      type: "image",
      url: "https://example.com/a.png",
    });
  });

  it("should parse the signed file path of a public share", () => {
    const signed = "/api/files.get?sig=eyJhbGci.eyJrZXki.abc-_123";

    expect(parseCover(signed)).toEqual({ type: "image", url: signed });
    expect(isSignedCover(signed)).toBe(true);
  });

  it("should reject other values", () => {
    expect(parseCover(null)).toBeUndefined();
    expect(parseCover("http://example.com/a.png")).toBeUndefined();
    expect(parseCover("javascript:alert(1)")).toBeUndefined();
    expect(parseCover("/api/files.get?sig=a&other=1")).toBeUndefined();
    expect(parseCover("//evil.example/api/files.get?sig=a")).toBeUndefined();
    expect(parseCover("/api/users.info")).toBeUndefined();
  });
});

describe("isSignedCover", () => {
  it("should only match a signed file path", () => {
    expect(isSignedCover(attachment)).toBe(false);
    expect(isSignedCover("https://example.com/a.png")).toBe(false);
    expect(isSignedCover(null)).toBe(false);
  });
});

describe("coverAttachmentId", () => {
  it("should return the id of an attachment cover", () => {
    expect(coverAttachmentId(attachment)).toEqual(
      "5b2f6a0e-6c1c-4b0c-9a0b-3f0d1a2b3c4d"
    );
    expect(coverAttachmentId("/api/files.get?sig=abc")).toBeUndefined();
  });
});
