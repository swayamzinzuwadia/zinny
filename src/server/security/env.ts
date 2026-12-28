/**
 * Secrets and settings production can't run safely without. Several modules fall back to a development
 * constant when a secret is missing (phone-code HMACs, signed file links), which is fine on
 * a laptop and unsafe on the internet. In production the proxy refuses every request with a
 * plain 503 until they are set, so a deployment that forgot one fails closed instead of
 * quietly using a value anyone can read in the source.
 *
 * Plain module: no Node or Next imports.
 */

type Env = Record<string, string | undefined>;

export type SecretProblem = { name: string; problem: string };

/** Long enough to resist guessing: 32 characters (`openssl rand -base64 48` gives 64). */
const MIN_SECRET_LENGTH = 32;

function longSecret(env: Env, name: string, why: string): SecretProblem | null {
  const v = env[name]?.trim() ?? "";
  if (!v) return { name, problem: `missing (${why})` };
  if (v.length < MIN_SECRET_LENGTH) return { name, problem: `shorter than ${MIN_SECRET_LENGTH} characters` };
  return null;
}

/** 32 bytes as 64 hex characters or base64, like src/modules/onboarding/lib/crypto.ts reads it. */
function kycKeyProblem(raw: string): string | null {
  if (/^[0-9a-f]{64}$/i.test(raw)) return null;
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(raw)) return "not hex or base64";
  const len = raw.replace(/=+$/, "").length;
  return Math.floor((len * 3) / 4) === 32 ? null : "not 32 bytes";
}

/** Whether the production checks apply: a production server (`next start`, Vercel). */
export function isProductionServer(env: Env): boolean {
  return env.NODE_ENV === "production";
}

/** What's missing or too weak. Empty means production may serve requests. */
export function productionSecretProblems(env: Env): SecretProblem[] {
  const out: SecretProblem[] = [];
  const auth = longSecret(env, "AUTH_SECRET", "keys the phone sign-in code HMACs");
  if (auth) out.push(auth);
  const cron = longSecret(env, "CRON_SECRET", "authenticates the scheduled jobs; also signs file links and unsubscribe links when their own secrets aren't set");
  if (cron) out.push(cron);

  // Student PAN numbers are encrypted with it. A demo deployment (ZINNY_DEMO=1) holds no real
  // KYC data and may use the development key, as src/modules/onboarding/lib/crypto.ts allows.
  const kyc = env.KYC_ENCRYPTION_KEY?.trim() ?? "";
  if (kyc) {
    const p = kycKeyProblem(kyc);
    if (p) out.push({ name: "KYC_ENCRYPTION_KEY", problem: p });
  } else if (env.ZINNY_DEMO !== "1") {
    out.push({ name: "KYC_ENCRYPTION_KEY", problem: "missing (encrypts student PAN numbers)" });
  }

  // With live Razorpay keys, webhooks must be verifiable or paid orders never confirm.
  if (env.RAZORPAY_KEY_ID?.trim() && !env.RAZORPAY_WEBHOOK_SECRET?.trim()) {
    out.push({ name: "RAZORPAY_WEBHOOK_SECRET", problem: "missing while RAZORPAY_KEY_ID is set (verifies Razorpay webhooks)" });
  }

  // Zinny's own address, and the neutral domain white-label institutes' fallback addresses live
  // under (src/server/site/hosts.ts). On Vercel APP_URL is optional: Vercel's addresses are
  // Zinny's own and links are built from its production address. Anywhere else nothing says
  // what the address is, and every page that builds a link (emails, joining codes, the website
  // connection) would fail on its own, so the server doesn't start without it. Without
  // SITE_FALLBACK_DOMAIN, no institute can be made white label. A value that is set but wrong
  // is refused, so a typo can't quietly send Zinny's pages to the wrong place.
  if (env.APP_URL?.trim()) {
    const app = appUrlProblem(env.APP_URL);
    if (app) out.push({ name: "APP_URL", problem: app });
  } else if (!env.VERCEL_PROJECT_PRODUCTION_URL?.trim() && !env.VERCEL_URL?.trim()) {
    out.push({ name: "APP_URL", problem: "missing (Zinny's own address; links in emails, joining codes and the website connection are built from it)" });
  }
  if (env.SITE_FALLBACK_DOMAIN?.trim()) {
    const fallback = fallbackDomainProblem(env.SITE_FALLBACK_DOMAIN);
    if (fallback) out.push({ name: "SITE_FALLBACK_DOMAIN", problem: fallback });
  }
  return out;
}

function appUrlProblem(raw: string | undefined): string | null {
  const v = raw?.trim() ?? "";
  if (!v) return "missing (Zinny's own address; links in emails, joining codes and the website connection are built from it)";
  try {
    const u = new URL(v);
    if (u.protocol !== "https:" && u.protocol !== "http:") return "not an http or https address";
    if (u.pathname !== "/" || u.search || u.hash || u.username || u.password) return "not just an address (no path, query or sign-in details)";
    return null;
  } catch {
    return "not an address like https://app.example.com";
  }
}

/** A bare domain: lowercase labels joined by dots, at least two labels, no scheme, port or path. */
const BARE_DOMAIN = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

function fallbackDomainProblem(raw: string | undefined): string | null {
  const v = raw?.trim() ?? "";
  if (!v) return "missing (the neutral domain under which white-label institutes get their first address)";
  if (/zinny/i.test(v)) return "contains the word zinny (a white-label institute's address must not show it)";
  if (!BARE_DOMAIN.test(v)) return "not a bare domain like campus-sites.in (lowercase, no scheme, port, path or trailing dot)";
  return null;
}
