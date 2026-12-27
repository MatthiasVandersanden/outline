import type { ShareAccess } from "@server/commands/shareLoader";
import type { Share } from "@server/models";
import type { AppContext } from "@server/types";

const cookiePrefix = "shareUnlock.";

/**
 * Describe who is asking for a public share in a request: the signed-in user,
 * if any, and the unlock cookies that the browser sent.
 *
 * @param ctx the request context.
 * @returns the access to pass to `loadPublicShare`.
 */
export function shareAccessFromContext(
  ctx: Pick<AppContext, "auth" | "cookies">
): ShareAccess {
  return {
    user: ctx.auth?.user,
    unlockToken: (shareId) => ctx.cookies.get(`${cookiePrefix}${shareId}`),
  };
}

/**
 * Remember in the browser of the visitor that they entered the password of a
 * share. The cookie cannot be read by scripts and is only sent to this site.
 *
 * @param ctx the request context.
 * @param share the share that the visitor unlocked.
 */
export function setShareUnlockCookie(ctx: AppContext, share: Share) {
  const unlock = share.createUnlockToken();
  if (!unlock) {
    return;
  }

  ctx.cookies.set(`${cookiePrefix}${share.id}`, unlock.token, {
    httpOnly: true,
    sameSite: "lax",
    secure: ctx.request.secure,
    expires: unlock.expires,
  });
}
