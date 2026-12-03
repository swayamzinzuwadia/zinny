/**
 * File storage contract (contracts.md section 7).
 *
 *   import { storage } from "@/server/core";
 *   await storage().put({ key: `${universityId}/assignments-polls/${id}/${fileName}`, body, contentType });
 *   const url = await storage().signedUrl(key, 600);   // short-lived link for the browser
 *
 * Keys must start with `<universityId>/<module>/` and use only safe path characters.
 * Two implementations, chosen by env (see `storageFromEnv`):
 *   - local disk under ./.storage (default; gitignored), served by /api/storage with an HMAC-signed URL
 *   - any S3-compatible bucket (Cloudflare R2, AWS S3, MinIO), with presigned URLs (SigV4)
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { MODULE_IDS } from "./module";

export type StoredObject = { body: Buffer; contentType: string; size: number };

export interface Storage {
  /** "local" or "s3". */
  name: string;
  /**
   * True when signedUrl() points at the app's own /api/storage route, which then reads the
   * file through get(): always for local disk, and for S3 when S3_SIGNED_URLS=app.
   */
  servedByApp?: boolean;
  put(o: { key: string; body: Buffer | Uint8Array | string; contentType: string }): Promise<{ key: string; size: number }>;
  /** null when the key doesn't exist. */
  get(key: string): Promise<StoredObject | null>;
  delete(key: string): Promise<void>;
  /** A URL anyone holding it can GET for `expiresInSeconds` (max 7 days). */
  signedUrl(key: string, expiresInSeconds: number, opts?: { downloadName?: string }): Promise<string>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SEGMENT = /^[A-Za-z0-9._ ()+,=@-]+$/;

/** Throws unless the key is `<universityId>/<module>/<path…>` with safe segments. */
export function assertValidKey(key: string): void {
  const parts = key.split("/");
  const [uni, mod, ...rest] = parts;
  const why =
    !uni || !UUID.test(uni)
      ? "must start with the university id"
      : !mod || !(MODULE_IDS as readonly string[]).includes(mod)
        ? "must have a module id as its second part"
        : rest.length === 0
          ? "needs a file path after the module"
          : parts.some((p) => p === "" || p === "." || p === ".." || !SEGMENT.test(p))
            ? "may only use letters, digits, spaces and . _ - ( ) + , = @ in each part"
            : key.length > 512
              ? "is too long (512 characters at most)"
              : null;
  if (why) throw new Error(`Storage key "${key}" ${why}.`);
}

const clampExpiry = (s: number) => Math.max(1, Math.min(Math.floor(s), 7 * 24 * 3600));
const toBuffer = (b: Buffer | Uint8Array | string) => (typeof b === "string" ? Buffer.from(b) : Buffer.from(b));
const encodeKey = (key: string) => key.split("/").map(encodeURIComponent).join("/");

/* ───────────────────────────── Local disk ───────────────────────────── */

function localSecret() {
  return process.env.STORAGE_SIGNING_SECRET || process.env.CRON_SECRET || "zinny-local-storage-dev-secret";
}

/** Signature for a local signed URL: HMAC over key, expiry and download name. */
export function signLocal(key: string, expires: number, downloadName = "") {
  return createHmac("sha256", localSecret()).update(`${key}\n${expires}\n${downloadName}`).digest("base64url");
}

export function verifyLocal(key: string, expires: number, downloadName: string, sig: string, now = Date.now()) {
  if (!Number.isFinite(expires) || expires * 1000 < now) return false;
  const want = Buffer.from(signLocal(key, expires, downloadName));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}

/** A link to the app's own /api/storage route, signed with the storage signing secret. */
function appSignedUrl(key: string, expiresInSeconds: number, downloadName = "", publicBase = "/api/storage") {
  assertValidKey(key);
  const expires = Math.floor(Date.now() / 1000) + clampExpiry(expiresInSeconds);
  const q = new URLSearchParams({ exp: String(expires), sig: signLocal(key, expires, downloadName) });
  if (downloadName) q.set("name", downloadName);
  return `${publicBase}/${encodeKey(key)}?${q}`;
}

/**
 * Local disk, under `root`. With `readOnlyFallback`, a file missing under `root` is read from
 * that folder instead: a demo deployment ships the files its demo data refers to there
 * (`demo-files/`, see demoFilesDir), while new uploads still go to `root`.
 */
export function localStorage(root = resolve(process.cwd(), ".storage"), publicBase = "/api/storage", readOnlyFallback?: string): Storage {
  const pathOf = (key: string) => {
    assertValidKey(key);
    const p = resolve(root, ...key.split("/"));
    if (!p.startsWith(root + sep)) throw new Error("Storage key escapes the storage folder.");
    return p;
  };
  return {
    name: "local",
    servedByApp: true,
    async put({ key, body, contentType }) {
      const p = pathOf(key);
      const buf = toBuffer(body);
      await mkdir(dirname(p), { recursive: true });
      await writeFile(p, buf);
      await writeFile(`${p}.meta.json`, JSON.stringify({ contentType }));
      return { key, size: buf.length };
    },
    async get(key) {
      const read = async (p: string) => {
        try {
          const body = await readFile(p);
          const meta = JSON.parse(await readFile(`${p}.meta.json`, "utf8").catch(() => "{}")) as { contentType?: string };
          return { body, contentType: meta.contentType ?? "application/octet-stream", size: body.length };
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
          throw e;
        }
      };
      const own = await read(pathOf(key));
      if (own || !readOnlyFallback) return own;
      const fallbackRoot = resolve(readOnlyFallback);
      const p = resolve(fallbackRoot, ...key.split("/"));
      if (!p.startsWith(fallbackRoot + sep)) return null;
      return read(p);
    },
    async delete(key) {
      const p = pathOf(key);
      await rm(p, { force: true });
      await rm(`${p}.meta.json`, { force: true });
    },
    async signedUrl(key, expiresInSeconds, opts) {
      return appSignedUrl(key, expiresInSeconds, opts?.downloadName, publicBase);
    },
  };
}

/* ───────────────────────────── S3-compatible (SigV4) ───────────────────────────── */

export type S3Config = {
  /** e.g. https://<account>.r2.cloudflarestorage.com or https://s3.ap-south-1.amazonaws.com */
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /**
   * A temporary session token, sent as X-Amz-Security-Token on every request. Supabase Storage
   * accepts its project ref as the access key id, the anon key as the secret and the
   * service-role key as this token.
   */
  sessionToken?: string;
  /**
   * "app": signedUrl() returns a link to the app's own /api/storage route (signed like local
   * disk links), which reads the file through get(). For providers that don't accept presigned
   * URLs made with a session token. Default "presign": a presigned bucket URL.
   */
  signedUrls?: "presign" | "app";
};

const sha256hex = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
const hmac = (key: Buffer | string, data: string) => createHmac("sha256", key).update(data).digest();
const rfc3986 = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

function amzDate(now: Date) {
  const iso = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  return { stamp: iso, day: iso.slice(0, 8) };
}

function signingKey(secret: string, day: string, region: string) {
  return hmac(hmac(hmac(hmac(`AWS4${secret}`, day), region), "s3"), "aws4_request");
}

/**
 * A presigned SigV4 URL (query-string auth). `url` is the full object URL.
 * Exported for tests (checked against the AWS documentation example).
 */
export function presignUrl(o: {
  method: string;
  url: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
  expiresInSeconds: number;
  now?: Date;
  extraQuery?: Record<string, string>;
}) {
  const u = new URL(o.url);
  const { stamp, day } = amzDate(o.now ?? new Date());
  const scope = `${day}/${o.region}/s3/aws4_request`;
  const params: Record<string, string> = {
    ...o.extraQuery,
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${o.accessKeyId}/${scope}`,
    "X-Amz-Date": stamp,
    "X-Amz-Expires": String(clampExpiry(o.expiresInSeconds)),
    "X-Amz-SignedHeaders": "host",
    ...(o.sessionToken ? { "X-Amz-Security-Token": o.sessionToken } : {}),
  };
  const query = Object.keys(params)
    .sort()
    .map((k) => `${rfc3986(k)}=${rfc3986(params[k])}`)
    .join("&");
  const canonical = [o.method, u.pathname, query, `host:${u.host}\n`, "host", "UNSIGNED-PAYLOAD"].join("\n");
  const toSign = ["AWS4-HMAC-SHA256", stamp, scope, sha256hex(canonical)].join("\n");
  const signature = createHmac("sha256", signingKey(o.secretAccessKey, day, o.region)).update(toSign).digest("hex");
  return `${u.origin}${u.pathname}?${query}&X-Amz-Signature=${signature}`;
}

/** Headers for a signed S3 request (header auth). */
export function signedHeaders(o: {
  method: string;
  url: URL;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
  body: Buffer;
  contentType?: string;
  now?: Date;
}): Record<string, string> {
  const { stamp, day } = amzDate(o.now ?? new Date());
  const scope = `${day}/${o.region}/s3/aws4_request`;
  const payloadHash = sha256hex(o.body);
  const headers: Record<string, string> = { host: o.url.host, "x-amz-content-sha256": payloadHash, "x-amz-date": stamp };
  if (o.contentType) headers["content-type"] = o.contentType;
  if (o.sessionToken) headers["x-amz-security-token"] = o.sessionToken;
  const names = Object.keys(headers).sort();
  const canonical = [
    o.method,
    o.url.pathname,
    "",
    names.map((n) => `${n}:${headers[n]}\n`).join(""),
    names.join(";"),
    payloadHash,
  ].join("\n");
  const toSign = ["AWS4-HMAC-SHA256", stamp, scope, sha256hex(canonical)].join("\n");
  const signature = createHmac("sha256", signingKey(o.secretAccessKey, day, o.region)).update(toSign).digest("hex");
  const { host: _host, ...rest } = headers;
  void _host;
  return { ...rest, authorization: `AWS4-HMAC-SHA256 Credential=${o.accessKeyId}/${scope}, SignedHeaders=${names.join(";")}, Signature=${signature}` };
}

export function s3Storage(c: S3Config): Storage {
  const urlOf = (key: string) => {
    assertValidKey(key);
    return new URL(`${c.endpoint.replace(/\/+$/, "")}/${encodeURIComponent(c.bucket)}/${encodeKey(key)}`);
  };
  const send = async (method: string, key: string, body = Buffer.alloc(0), contentType?: string) => {
    const url = urlOf(key);
    const headers = signedHeaders({
      method,
      url,
      region: c.region,
      accessKeyId: c.accessKeyId,
      secretAccessKey: c.secretAccessKey,
      sessionToken: c.sessionToken,
      body,
      contentType,
    });
    return fetch(url, { method, headers, body: method === "PUT" ? new Uint8Array(body) : undefined });
  };
  const viaApp = c.signedUrls === "app";
  return {
    name: "s3",
    servedByApp: viaApp,
    async put({ key, body, contentType }) {
      const buf = toBuffer(body);
      const res = await send("PUT", key, buf, contentType);
      if (!res.ok) throw new Error(`Storage upload failed: ${res.status} ${await res.text()}`);
      return { key, size: buf.length };
    },
    async get(key) {
      const res = await send("GET", key);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`Storage download failed: ${res.status} ${await res.text()}`);
      const body = Buffer.from(await res.arrayBuffer());
      return { body, contentType: res.headers.get("content-type") ?? "application/octet-stream", size: body.length };
    },
    async delete(key) {
      const res = await send("DELETE", key);
      if (!res.ok && res.status !== 404) throw new Error(`Storage delete failed: ${res.status} ${await res.text()}`);
    },
    async signedUrl(key, expiresInSeconds, opts) {
      if (viaApp) return appSignedUrl(key, expiresInSeconds, opts?.downloadName);
      const extraQuery: Record<string, string> = opts?.downloadName
        ? { "response-content-disposition": `attachment; filename="${opts.downloadName.replace(/["\\\r\n]/g, "")}"` }
        : {};
      return presignUrl({
        method: "GET",
        url: urlOf(key).toString(),
        region: c.region,
        accessKeyId: c.accessKeyId,
        secretAccessKey: c.secretAccessKey,
        sessionToken: c.sessionToken,
        expiresInSeconds,
        extraQuery,
      });
    },
  };
}

/**
 * Picks the implementation from env:
 *   STORAGE_DRIVER=s3 with S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY
 *   (and S3_REGION, default "auto" for R2; S3_SESSION_TOKEN for temporary credentials;
 *   S3_SIGNED_URLS=app to serve files through /api/storage instead of presigned URLs)
 *   → S3-compatible bucket
 *   anything else → local disk under STORAGE_DIR (default ./.storage)
 */
export function storageFromEnv(env: NodeJS.ProcessEnv = process.env): Storage {
  if (env.STORAGE_DRIVER === "s3") {
    const missing = ["S3_ENDPOINT", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"].filter((k) => !env[k]);
    if (missing.length) throw new Error(`STORAGE_DRIVER=s3 needs ${missing.join(", ")}.`);
    return s3Storage({
      endpoint: env.S3_ENDPOINT!,
      region: env.S3_REGION || "auto",
      bucket: env.S3_BUCKET!,
      accessKeyId: env.S3_ACCESS_KEY_ID!,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY!,
      sessionToken: env.S3_SESSION_TOKEN?.trim() || undefined,
      signedUrls: env.S3_SIGNED_URLS === "app" ? "app" : "presign",
    });
  }
  return localStorage(env.STORAGE_DIR ? resolve(env.STORAGE_DIR) : join(process.cwd(), ".storage"), "/api/storage", demoFilesDir(env));
}

/**
 * The read-only folder of seeded files a demo deployment ships with (`demo-files/` at the
 * project root), when ZINNY_DEMO=1 and the folder exists. A serverless deployment has no disk
 * that lasts, so this is how the demo data's certificates, invoices, lesson files and images
 * open there. Never used outside a demo deployment.
 */
export function demoFilesDir(env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): string | undefined {
  if (env.ZINNY_DEMO !== "1") return undefined;
  const dir = join(cwd, "demo-files");
  return existsSync(dir) ? dir : undefined;
}
