/**
 * Request-side helpers for the sample institute website: the API's address from the request
 * that is being served, and the institute's name from GET /api/v1/ping. Server only.
 */
import { headers } from "next/headers";
import { sampleConfig, type Fetcher, type SampleConfig } from "./sample-website";

/** The origin this request came in on (the sample site calls the API on the same Zinny). */
export async function requestOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  return `${proto.split(",")[0].trim()}://${host.split(",")[0].trim()}`;
}

export async function currentSampleConfig(): Promise<SampleConfig | null> {
  return sampleConfig(await requestOrigin());
}

/** The institute the key belongs to, or null if Zinny didn't answer. */
export async function sampleInstitute(cfg: SampleConfig, fetcher: Fetcher = fetch): Promise<string | null> {
  try {
    const res = await fetcher(`${cfg.base}/ping`, { method: "GET", headers: { authorization: `Bearer ${cfg.key}` }, cache: "no-store", signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    const json = (await res.json()) as { data?: { institute?: string } };
    return json.data?.institute ?? null;
  } catch {
    return null;
  }
}
