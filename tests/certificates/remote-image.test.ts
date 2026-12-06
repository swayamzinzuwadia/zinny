import { describe, expect, it, vi } from "vitest";
import { loadLogo } from "@/modules/certificates/render";
import {
  allowedRemoteUrl,
  fetchRemoteBytes,
  isPublicAddress,
  type Hop,
  type HopResponse,
  type Lookup,
} from "@/modules/certificates/render/remote-image";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

function answer(status: number, extra: Partial<HopResponse> = {}): HopResponse {
  return {
    status,
    location: null,
    contentLength: null,
    body: (async function* () {
      yield new Uint8Array(PNG);
    })(),
    cancel: () => {},
    ...extra,
  };
}

/** A lookup that answers every name with these addresses. */
const resolvesTo =
  (...ips: string[]): Lookup =>
  (_host, _opts, cb) =>
    cb(
      null,
      ips.map((address) => ({ address, family: address.includes(":") ? 6 : 4 })),
    );

describe("logo fetch refuses Zinny's own network (SSRF)", () => {
  it("a redirect to http://127.0.0.1 returns null and is never fetched", async () => {
    const hop = vi.fn<Hop>(async () => answer(302, { location: "http://127.0.0.1/admin" }));
    expect(await fetchRemoteBytes("https://logos.example.com/a.png", { hop, lookup: resolvesTo("93.184.216.34") })).toBeNull();
    expect(hop).toHaveBeenCalledTimes(1);
  });

  it("a redirect to an https private IP literal or the metadata address returns null", async () => {
    for (const location of ["https://10.0.0.5/x.png", "https://169.254.169.254/latest/meta-data", "https://[::1]/x.png", "https://[::ffff:127.0.0.1]/"]) {
      const hop = vi.fn<Hop>(async () => answer(301, { location }));
      expect(await fetchRemoteBytes("https://logos.example.com/b.png", { hop })).toBeNull();
      expect(hop).toHaveBeenCalledTimes(1);
    }
  });

  it("a private IP literal is refused before any request", async () => {
    const hop = vi.fn<Hop>(async () => answer(200));
    for (const u of ["https://10.1.2.3/logo.png", "https://192.168.1.1/logo.png", "https://127.0.0.1/logo.png", "https://2130706433/logo.png", "https://0x7f.1/logo.png", "https://[fd00:ec2::254]/", "https://localhost/logo.png", "http://logos.example.com/logo.png", "ftp://logos.example.com/logo.png", "https://user:pw@logos.example.com/a.png", "https://logos.example.com:8443/a.png"]) {
      expect(await fetchRemoteBytes(u, { hop }), u).toBeNull();
    }
    expect(hop).not.toHaveBeenCalled();
  });

  it("a name that resolves to a private address is refused by the connection's own lookup", async () => {
    // The real https request runs: the guarded lookup refuses before any socket opens.
    for (const ip of ["127.0.0.1", "10.0.0.8", "169.254.169.254", "100.64.0.1", "::1", "fe80::1", "fd12::1"]) {
      const lookup = vi.fn<Lookup>(resolvesTo(ip));
      expect(await fetchRemoteBytes("https://rebind.example.com/logo.png", { lookup }), ip).toBeNull();
      expect(lookup).toHaveBeenCalledWith("rebind.example.com", { all: true }, expect.any(Function));
    }
    // One private address among public ones is enough to refuse.
    expect(await fetchRemoteBytes("https://mixed.example.com/logo.png", { lookup: resolvesTo("93.184.216.34", "10.0.0.1") })).toBeNull();
  });

  it("follows at most 3 redirects, each checked", async () => {
    let n = 0;
    const hop = vi.fn<Hop>(async () => answer(302, { location: `https://logos.example.com/${++n}.png` }));
    expect(await fetchRemoteBytes("https://logos.example.com/0.png", { hop })).toBeNull();
    expect(hop).toHaveBeenCalledTimes(4);
  });

  it("refuses an answer that is too large, and returns a good image's bytes", async () => {
    const big = vi.fn<Hop>(async () => answer(200, { contentLength: 3 * 1024 * 1024 }));
    expect(await fetchRemoteBytes("https://logos.example.com/big.png", { hop: big })).toBeNull();
    const ok = vi.fn<Hop>(async (url) => (url.pathname === "/start.png" ? answer(302, { location: "/final.png" }) : answer(200)));
    const bytes = await fetchRemoteBytes("https://logos.example.com/start.png", { hop: ok });
    expect(bytes && Buffer.from(bytes).equals(PNG)).toBe(true);
  });

  it("loadLogo returns null for http and private addresses", async () => {
    expect(await loadLogo("http://127.0.0.1:3106/brand/logo.png")).toBeNull();
    expect(await loadLogo("https://127.0.0.1/brand/logo.png")).toBeNull();
    expect(await loadLogo("https://[::1]/brand/logo.png")).toBeNull();
  });

  it("knows public from private addresses, IPv4 and IPv6", () => {
    for (const ip of ["0.0.0.0", "10.0.0.1", "100.64.1.1", "100.127.255.255", "127.0.0.1", "169.254.169.254", "172.16.0.1", "172.31.255.255", "192.168.0.1", "192.0.0.1", "198.18.0.1", "224.0.0.1", "255.255.255.255", "::", "::1", "::ffff:10.0.0.1", "::ffff:7f00:1", "64:ff9b::a00:1", "2002:a00:1::", "fc00::1", "fd00:ec2::254", "fe80::1", "ff02::1", "2001:db8::1"]) {
      expect(isPublicAddress(ip), ip).toBe(false);
    }
    for (const ip of ["93.184.216.34", "8.8.8.8", "100.63.255.255", "172.32.0.1", "2606:4700::1111", "::ffff:8.8.8.8", "2a00:1450:4009::200e"]) {
      expect(isPublicAddress(ip), ip).toBe(true);
    }
    expect(isPublicAddress("not-an-ip")).toBe(false);
    expect(allowedRemoteUrl("https://cdn.example.com/logo.png")?.hostname).toBe("cdn.example.com");
  });
});
