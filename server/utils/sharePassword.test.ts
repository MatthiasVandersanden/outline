import {
  createShareUnlockToken,
  hashSharePassword,
  shareUnlockDuration,
  verifySharePassword,
  verifyShareUnlockToken,
} from "./sharePassword";

describe("sharePassword", () => {
  describe("hashSharePassword", () => {
    it("should verify the password it hashed", async () => {
      const hash = await hashSharePassword("correct horse");

      expect(hash).not.toContain("correct horse");
      expect(await verifySharePassword("correct horse", hash)).toBe(true);
      expect(await verifySharePassword("wrong horse", hash)).toBe(false);
    });

    it("should use a new salt for every hash", async () => {
      const first = await hashSharePassword("correct horse");
      const second = await hashSharePassword("correct horse");

      expect(first).not.toEqual(second);
    });

    it("should reject a hash that is not valid", async () => {
      expect(await verifySharePassword("password", "")).toBe(false);
      expect(await verifySharePassword("password", "plain$a$b")).toBe(false);
    });
  });

  describe("unlock token", () => {
    const shareId = "5b2f6a0e-6c1c-4b0c-9a0b-3f0d1a2b3c4d";

    it("should accept a token for the same share and password", () => {
      const { token, expires } = createShareUnlockToken(shareId, "hash", 1000);

      expect(expires.getTime()).toEqual(1000 + shareUnlockDuration);
      expect(verifyShareUnlockToken(token, shareId, "hash", 2000)).toBe(true);
    });

    it("should reject a token after it expired", () => {
      const { token } = createShareUnlockToken(shareId, "hash", 1000);

      expect(
        verifyShareUnlockToken(
          token,
          shareId,
          "hash",
          1000 + shareUnlockDuration
        )
      ).toBe(false);
    });

    it("should reject a token after the password changed", () => {
      const { token } = createShareUnlockToken(shareId, "hash", 1000);

      expect(verifyShareUnlockToken(token, shareId, "other", 2000)).toBe(false);
    });

    it("should reject a token of another share", () => {
      const { token } = createShareUnlockToken(shareId, "hash", 1000);

      expect(
        verifyShareUnlockToken(
          token,
          "0d9f6a0e-6c1c-4b0c-9a0b-3f0d1a2b3c4d",
          "hash",
          2000
        )
      ).toBe(false);
    });

    it("should reject a token with a later expiry than was signed", () => {
      const { token } = createShareUnlockToken(shareId, "hash", 1000);
      const signature = token.slice(token.indexOf(".") + 1);
      const forged = `${1000 + shareUnlockDuration * 2}.${signature}`;

      expect(verifyShareUnlockToken(forged, shareId, "hash", 2000)).toBe(false);
    });

    it("should reject a missing or malformed token", () => {
      expect(verifyShareUnlockToken(undefined, shareId, "hash")).toBe(false);
      expect(verifyShareUnlockToken("", shareId, "hash")).toBe(false);
      expect(verifyShareUnlockToken("abc", shareId, "hash")).toBe(false);
      expect(verifyShareUnlockToken(".abc", shareId, "hash")).toBe(false);
    });
  });
});
