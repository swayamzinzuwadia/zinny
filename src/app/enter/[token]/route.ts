import { clientInfo } from "@/server/auth/session";
import { siteContext } from "@/server/site/context";
import { emailedSignInLink, redeemSignInLink } from "@/server/auth/sign-in-links";
import { lockedUntil, recordFailure, throttleKey } from "@/server/auth/throttle";

/**
 * Opens a one-time sign-in link an institute's website asked for (GET /enter/<token>). The
 * website redirects its signed-in student here; a good link signs the browser in, limited
 * to that institute, and sends the student to their learner home. A link works once and for
 * about a minute. The rules are in src/server/auth/sign-in-links.ts. On an institute's own
 * address only that institute's links work (another's is "not valid", and is not used up),
 * and the student lands on the address's short paths.
 */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Links that don't exist, from one network: after 30 in ten minutes, nothing for ten minutes.
 * A link that works is never counted, so a whole class coming in from one address is fine.
 */
const MISS_RULE = { limit: 30, windowMs: 10 * 60_000, lockMs: 10 * 60_000 };

const plain = (status: number, body: string, extra: Record<string, string> = {}) =>
  new Response(body, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer", "x-robots-tag": "noindex", ...extra },
  });

const BACK = "Go back to your institute's website and press the button again.";

export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const site = await siteContext();
  const only = site.kind === "institute" ? site.universityId : null;
  const zinny = only ? "" : " on Zinny";
  // A link staff emailed is opened by pressing a button on a page of ours: mail programs and
  // link previews fetch every address in a message, and a fetch must not use the link up.
  if (await emailedSignInLink(token, new Date(), only)) {
    return new Response(null, { status: 303, headers: { location: `/enter/email/${token}`, "cache-control": "no-store", "referrer-policy": "no-referrer", "x-robots-tag": "noindex" } });
  }
  const client = await clientInfo();
  const misses = throttleKey("enter-link-miss", client.ip ?? "unknown");
  const r = await redeemSignInLink(token, { client, only });
  switch (r.status) {
    case "signed_in":
      // A relative address: the browser stays on the host it came in on.
      return new Response(null, { status: 303, headers: { location: only ? "/learn" : r.home, "cache-control": "no-store", "referrer-policy": "no-referrer" } });
    case "sign_in_first": {
      // They already had an account: they sign in to it themselves, then land on their classes.
      const q = only ? new URLSearchParams({ next: "/learn" }) : new URLSearchParams({ uni: r.universitySlug, next: r.home });
      return new Response(null, { status: 303, headers: { location: `/login?${q}`, "cache-control": "no-store", "referrer-policy": "no-referrer" } });
    }
    case "used":
      return plain(410, `This sign-in link has already been used. ${BACK}`);
    case "expired":
      return plain(410, `This sign-in link has run out. It only works for a minute. ${BACK}`);
    case "not_a_student":
      return plain(403, `This link can't sign you in: you aren't a student of this institute${zinny} now, or the institute isn't active. Ask your institute.`);
    case "other_session":
      return plain(409, only ? `This browser is signed in as someone else. Sign out first. ${BACK}` : `This browser is signed in to Zinny as someone else. Sign out of Zinny first. ${BACK}`);
    default: {
      const until = (await lockedUntil(misses)) ?? (await recordFailure(misses, MISS_RULE)).lockedUntil;
      if (until) {
        const seconds = Math.max(1, Math.ceil((until.getTime() - Date.now()) / 1000));
        return plain(429, "Too many sign-in links that don't exist were opened from your network. Wait a few minutes, then try again.", { "retry-after": String(seconds) });
      }
      return plain(404, `This sign-in link isn't valid. ${BACK}`);
    }
  }
}
