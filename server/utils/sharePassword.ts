import crypto from "node:crypto";
import { promisify } from "node:util";
import { Hour } from "@shared/utils/time";
import env from "@server/env";
import { safeEqual } from "./crypto";

const scrypt = promisify<crypto.BinaryLike, crypto.BinaryLike, number, Buffer>(
  crypto.scrypt
);

const hashScheme = "scrypt";
const saltBytes = 16;
const keyBytes = 32;

/** How long a visitor stays unlocked after entering the password of a share. */
export const shareUnlockDuration = 12 * Hour.ms;

/**
 * Hash the password of a share for storage, with a random salt.
 *
 * @param password the password in plain text.
 * @returns the hash, including the scheme and the salt.
 */
export async function hashSharePassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(saltBytes);
  const key = await scrypt(password, salt, keyBytes);
  return [hashScheme, salt.toString("base64"), key.toString("base64")].join(
    "$"
  );
}

/**
 * Check a password against the stored hash of a share, in constant time.
 *
 * @param password the password in plain text.
 * @param passwordHash the hash as returned by `hashSharePassword`.
 * @returns true if the password is correct.
 */
export async function verifySharePassword(
  password: string,
  passwordHash: string
): Promise<boolean> {
  const [scheme, salt, expected] = passwordHash.split("$");
  if (scheme !== hashScheme || !salt || !expected) {
    return false;
  }

  const expectedKey = Buffer.from(expected, "base64");

  // A hash that is cut short must not make a short, or empty, key pass.
  if (expectedKey.length !== keyBytes) {
    return false;
  }
  const key = await scrypt(password, Buffer.from(salt, "base64"), keyBytes);
  return crypto.timingSafeEqual(key, expectedKey);
}

function signUnlock(shareId: string, passwordHash: string, expires: number) {
  return crypto
    .createHmac("sha256", env.SECRET_KEY)
    .update(["share-unlock", shareId, expires, passwordHash].join(":"))
    .digest("base64url");
}

/**
 * Create a token that proves a visitor entered the password of a share. The
 * token is bound to the share and to its current password, so that it stops
 * working when the password is changed or removed.
 *
 * @param shareId the id of the share.
 * @param passwordHash the stored password hash of the share.
 * @param now the current time in milliseconds.
 * @returns the token and the time at which it expires.
 */
export function createShareUnlockToken(
  shareId: string,
  passwordHash: string,
  now = Date.now()
): { token: string; expires: Date } {
  const expires = now + shareUnlockDuration;
  return {
    token: `${expires}.${signUnlock(shareId, passwordHash, expires)}`,
    expires: new Date(expires),
  };
}

/**
 * Check a token created by `createShareUnlockToken`.
 *
 * @param token the token that the visitor holds, if any.
 * @param shareId the id of the share.
 * @param passwordHash the stored password hash of the share.
 * @param now the current time in milliseconds.
 * @returns true if the token is valid for the share and has not expired.
 */
export function verifyShareUnlockToken(
  token: string | null | undefined,
  shareId: string,
  passwordHash: string,
  now = Date.now()
): boolean {
  if (!token) {
    return false;
  }

  const separator = token.indexOf(".");
  const expires = Number(token.slice(0, separator));
  if (separator < 1 || !Number.isSafeInteger(expires) || expires <= now) {
    return false;
  }

  return safeEqual(
    token.slice(separator + 1),
    signUnlock(shareId, passwordHash, expires)
  );
}
