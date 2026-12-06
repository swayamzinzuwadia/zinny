/**
 * Fetching an image from an address someone typed (an institute's logo), without letting that
 * address reach Zinny's own network. The rules, every one checked on every hop:
 *  - https only; never http, never another scheme;
 *  - no IP literals in the address, and the name must resolve only to public addresses
 *    (no loopback, private, link-local, CGNAT, metadata, multicast or reserved ranges, IPv4
 *    or IPv6, including IPv4 written inside IPv6). The check runs inside the connection's own
 *    DNS lookup, so a name can't pass the check and then connect somewhere else;
 *  - redirects are followed by hand, at most 3, each one checked again;
 *  - at most 2 MB and 4 seconds in all.
 */
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";

export const MAX_REMOTE_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const TOTAL_TIMEOUT_MS = 4000;

function v4Parts(ip: string): number[] | null {
  const parts = ip.split(".").map((p) => Number(p));
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) return null;
  return parts;
}

function publicV4(ip: string): boolean {
  const p = v4Parts(ip);
  if (!p) return false;
  const [a, b, c] = p;
  if (a === 0 || a === 10 || a === 127) return false; // this network, private, loopback
  if (a === 100 && b >= 64 && b <= 127) return false; // CGNAT 100.64/10
  if (a === 169 && b === 254) return false; // link-local, cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return false; // private
  if (a === 192 && b === 168) return false; // private
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return false; // IETF, TEST-NET-1
  if (a === 192 && b === 88 && c === 99) return false; // 6to4 relay
  if (a === 198 && (b === 18 || b === 19)) return false; // benchmarking
  if (a === 198 && b === 51 && c === 100) return false; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return false; // TEST-NET-3
  if (a >= 224) return false; // multicast, reserved, broadcast
  return true;
}

/** The eight 16-bit groups of an IPv6 address, or null when it isn't one. */
function v6Groups(ip: string): number[] | null {
  let s = ip.toLowerCase();
  const zone = s.indexOf("%");
  if (zone >= 0) s = s.slice(0, zone);
  // An IPv4 tail ("::ffff:127.0.0.1") becomes two groups.
  const lastColon = s.lastIndexOf(":");
  const tail = s.slice(lastColon + 1);
  if (tail.includes(".")) {
    const p = v4Parts(tail);
    if (!p) return null;
    s = `${s.slice(0, lastColon + 1)}${((p[0] << 8) | p[1]).toString(16)}:${((p[2] << 8) | p[3]).toString(16)}`;
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 1 ? head.length !== 8 : missing < 1) return null;
  const all = [...head, ...Array(halves.length === 2 ? missing : 0).fill("0"), ...rest];
  const groups = all.map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN));
  return groups.length === 8 && groups.every((g) => !Number.isNaN(g)) ? groups : null;
}

function v4From(hi: number, lo: number): string {
  return `${hi >> 8}.${hi & 0xff}.${lo >> 8}.${lo & 0xff}`;
}

function publicV6(ip: string): boolean {
  const g = v6Groups(ip);
  if (!g) return false;
  const [g0, g1] = g;
  if (g.every((x) => x === 0)) return false; // ::
  if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return false; // ::1
  // IPv4 inside IPv6: mapped ::ffff:a.b.c.d, compatible ::a.b.c.d, NAT64 64:ff9b::a.b.c.d
  if (g.slice(0, 5).every((x) => x === 0) && (g[5] === 0xffff || g[5] === 0)) return publicV4(v4From(g[6], g[7]));
  if (g0 === 0x64 && g1 === 0xff9b) return publicV4(v4From(g[6], g[7]));
  if (g0 === 0x2002) return publicV4(v4From(g1, g[2])); // 6to4 carries an IPv4 address
  if ((g0 & 0xfe00) === 0xfc00) return false; // unique local fc00::/7 (incl. fd00:ec2::254 metadata)
  if ((g0 & 0xffc0) === 0xfe80 || (g0 & 0xffc0) === 0xfec0) return false; // link-local, site-local
  if ((g0 & 0xff00) === 0xff00) return false; // multicast
  if (g0 === 0x2001 && g1 === 0x0db8) return false; // documentation
  if (g0 === 0x0100 && g1 === 0 && g[2] === 0 && g[3] === 0) return false; // discard 100::/64
  if (g0 === 0x2001 && g1 < 0x0200) return false; // IETF special 2001::/23 (Teredo, ORCHID…)
  return true;
}

/** True only for an address on the public internet. Anything unparseable is not public. */
export function isPublicAddress(ip: string): boolean {
  const kind = isIP(ip.replace(/%.*$/, ""));
  if (kind === 4) return publicV4(ip);
  if (kind === 6) return publicV6(ip);
  return false;
}

export type Lookup = (
  hostname: string,
  options: { all: true },
  callback: (err: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void,
) => void;

/** A DNS lookup for the connection that refuses names resolving to any non-public address. */
export function guardedLookup(lookup: Lookup = dnsLookup as unknown as Lookup) {
  return (
    hostname: string,
    options: object,
    callback: (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void,
  ) => {
    lookup(hostname, { all: true }, (err, addresses) => {
      if (err) return callback(err, "", 4);
      if (!addresses.length || addresses.some((a) => !isPublicAddress(a.address))) {
        const refused: NodeJS.ErrnoException = new Error(`${hostname} does not resolve to a public address`);
        refused.code = "ENOTFOUND";
        return callback(refused, "", 4);
      }
      if ((options as { all?: boolean }).all) return callback(null, addresses);
      callback(null, addresses[0].address, addresses[0].family);
    });
  };
}

/** One hop's answer: a status, a Location when it is a redirect, and the body. */
export type HopResponse = {
  status: number;
  location: string | null;
  contentLength: number | null;
  body: AsyncIterable<Uint8Array>;
  cancel: () => void;
};

export type Hop = (url: URL, opts: { lookup: ReturnType<typeof guardedLookup>; signal: AbortSignal }) => Promise<HopResponse>;

const httpsHop: Hop = (url, { lookup, signal }) =>
  new Promise((resolve, reject) => {
    const req = httpsRequest(
      url,
      { method: "GET", lookup: lookup as never, signal, headers: { accept: "image/png,image/jpeg" }, agent: false },
      (res) => {
        const len = res.headers["content-length"];
        resolve({
          status: res.statusCode ?? 0,
          location: typeof res.headers.location === "string" ? res.headers.location : null,
          contentLength: len ? Number(len) : null,
          body: res,
          cancel: () => res.destroy(),
        });
      },
    );
    req.on("error", reject);
    req.end();
  });

/** May this address be fetched at all, before any DNS: https, a name (not an IP), no credentials. */
export function allowedRemoteUrl(raw: string): URL | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!host || isIP(host) || /^[0-9.]+$/.test(host) || /^0x/i.test(host)) return null;
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal") || host.endsWith(".local")) return null;
  if (url.port && url.port !== "443") return null;
  return url;
}

/**
 * The bytes at an https address, or null when any rule above refuses it, the answer isn't 200,
 * or it is too large or too slow. Never throws. `hop` and `lookup` are for tests.
 */
export async function fetchRemoteBytes(
  raw: string,
  deps: { hop?: Hop; lookup?: Lookup } = {},
): Promise<Uint8Array | null> {
  const hop = deps.hop ?? httpsHop;
  const lookup = guardedLookup(deps.lookup);
  const signal = AbortSignal.timeout(TOTAL_TIMEOUT_MS);
  let current = allowedRemoteUrl(raw);
  try {
    for (let hops = 0; current && hops <= MAX_REDIRECTS; hops++) {
      const res = await hop(current, { lookup, signal });
      if (res.status >= 300 && res.status < 400) {
        res.cancel();
        if (!res.location) return null;
        let next: string;
        try {
          next = new URL(res.location, current).toString();
        } catch {
          return null;
        }
        current = allowedRemoteUrl(next);
        continue;
      }
      if (res.status !== 200 || (res.contentLength ?? 0) > MAX_REMOTE_BYTES) {
        res.cancel();
        return null;
      }
      const chunks: Uint8Array[] = [];
      let total = 0;
      for await (const chunk of res.body) {
        total += chunk.length;
        if (total > MAX_REMOTE_BYTES) {
          res.cancel();
          return null;
        }
        chunks.push(chunk);
      }
      return Buffer.concat(chunks);
    }
    return null;
  } catch {
    return null;
  }
}
