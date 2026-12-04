/**
 * Absolute links to an institute's pages, the same whoever asks and from wherever: emails,
 * PDFs, QR codes, sitemaps and API answers are made outside the visitor's request (or in a
 * job), so they never take the host from the request.
 *
 *   links(u).app("/learn/invoices")  https://<its app address>/learn/invoices, or
 *                                    https://<Zinny's address>/<slug>/learn/invoices
 *   links(u).site("/courses/1")      the same for the website (/site/<slug>/… on Zinny's)
 *   links(u).shared("/reset/x")      a shared page (sign-in, reset, verify) where its app lives
 *   links(u).fromLegacy("/demo/learn") an old slug path, made into the right absolute link
 *
 * An institute's address for a purpose (originFor) is its primary active address, else its
 * fallback, else Zinny's own address (a shared institute has none of its own). The paths
 * come from the same table the proxy maps requests with (./paths.ts).
 */
import { legacyToShort, platformPath, type SiteArea } from "./paths";
import { siteAddressesFor, type SiteAddress } from "./resolve";

type Env = Record<string, string | undefined>;

/**
 * Zinny's own address, without a trailing slash: APP_URL; on Vercel, its production URL; in
 * development, localhost on PORT. Production without any of these throws rather than build a
 * wrong link (and the proxy refuses to serve without APP_URL: src/server/security/env.ts).
 */
export function platformOrigin(env: Env = process.env): string {
  const explicit = env.APP_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, "");
  const vercel = env.VERCEL_PROJECT_PRODUCTION_URL?.trim() || env.VERCEL_URL?.trim();
  if (vercel) return `https://${vercel.replace(/\/+$/, "")}`;
  if (env.NODE_ENV === "production") throw new Error("APP_URL is not set, so links can't be built. Set APP_URL (src/server/site/ENV.md).");
  return `http://localhost:${env.PORT || "3000"}`;
}

/**
 * The origin of a stored address. It takes the scheme and port of Zinny's own address, so in
 * development `<slug>.localhost` gets `http://…:PORT`, and in production `https://<host>`.
 */
export function originOfHost(hostname: string, env: Env = process.env): string {
  const platform = new URL(platformOrigin(env));
  return `${platform.protocol}//${hostname}${platform.port ? `:${platform.port}` : ""}`;
}

/** Cache tag for anything built from an institute's addresses: revalidate it when one changes. */
export const siteAddressTag = (universityId: string) => `site-address:${universityId}`;

const serves = (a: SiteAddress, area: SiteArea) => a.purpose === "both" || a.purpose === area;

/** The address links for this purpose are built on: primary, else fallback; null when it has none. */
export function addressFor(addresses: readonly SiteAddress[], area: SiteArea): SiteAddress | null {
  return addresses.find((a) => a.isPrimary && serves(a, area)) ?? addresses.find((a) => a.kind === "fallback" && serves(a, area)) ?? null;
}

/** An institute's origin for app or site links; Zinny's own when it has no address for it. */
export async function originFor(universityId: string, purpose: SiteArea, env: Env = process.env): Promise<string> {
  const address = addressFor(await siteAddressesFor(universityId, { env }), purpose);
  return address ? originOfHost(address.hostname, env) : platformOrigin(env);
}

export type Links = {
  appOrigin: string;
  siteOrigin: string;
  app(path: string): string;
  site(path: string): string;
  shared(path: string): string;
  fromLegacy(path: string): string;
};

const splitPath = (p: string) => {
  const at = p.search(/[?#]/);
  return at < 0 ? { path: p, rest: "" } : { path: p.slice(0, at), rest: p.slice(at) };
};

/** links() from addresses already in hand (pure). */
export function linksFrom(u: { slug: string }, addresses: readonly SiteAddress[], env: Env = process.env): Links {
  const platform = platformOrigin(env);
  const appAddress = addressFor(addresses, "app");
  const siteAddress = addressFor(addresses, "site");
  const appOrigin = appAddress ? originOfHost(appAddress.hostname, env) : platform;
  const siteOrigin = siteAddress ? originOfHost(siteAddress.hostname, env) : platform;
  const at = (p: string) => (p.startsWith("/") ? p : `/${p}`);
  const build = (area: SiteArea, p: string) => {
    const { path, rest } = splitPath(at(p));
    if (area === "app") return appAddress ? `${appOrigin}${path}${rest}` : `${platform}${platformPath(u.slug, "app", path)}${rest}`;
    return siteAddress ? `${siteOrigin}${path}${rest}` : `${platform}${platformPath(u.slug, "site", path)}${rest}`;
  };
  const shared = (p: string) => `${appOrigin}${at(p)}`;
  return {
    appOrigin,
    siteOrigin,
    app: (p) => build("app", p),
    site: (p) => build("site", p),
    shared,
    fromLegacy: (p) => {
      if (/^https?:\/\//i.test(p)) return p;
      const { path, rest } = splitPath(at(p));
      const legacy = legacyToShort(u.slug, path);
      return legacy ? build(legacy.area, `${legacy.short}${rest}`) : shared(`${path}${rest}`);
    },
  };
}

/** Canonical links for an institute (reads its addresses, cached per instance). */
export async function links(u: { id: string; slug: string }, env: Env = process.env): Promise<Links> {
  return linksFrom(u, await siteAddressesFor(u.id, { env }), env);
}
