import { cookies } from "next/headers";
import { currentSampleConfig } from "@/modules/connect/sample-site-server";
import { SAMPLE_COOKIE, SampleApiError, sampleSignInLink, visitorFrom } from "@/modules/connect/sample-website";

/**
 * "Go to my classes" on the sample institute website (POST, from a plain form). Like the
 * website page in docs/v2/api.md: it knows the visitor from its own signed cookie, asks Zinny
 * for a one-time sign-in link at the moment of the click, and sends the browser straight there.
 * A full page navigation, so the link is opened exactly once by the browser itself.
 */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const go = (location: string) => new Response(null, { status: 303, headers: { location, "cache-control": "no-store", "referrer-policy": "no-referrer" } });

export async function POST() {
  const cfg = await currentSampleConfig();
  if (!cfg) return go("/sample-website");
  const ref = visitorFrom(cfg, (await cookies()).get(SAMPLE_COOKIE)?.value);
  if (!ref) return go("/sample-website?classes=signed-out");
  if (cfg.mode === "test") return go("/sample-website?classes=test-key");
  try {
    return go(await sampleSignInLink(cfg, ref));
  } catch (e) {
    return go(`/sample-website?classes=${encodeURIComponent(e instanceof SampleApiError ? e.code : "unknown")}`);
  }
}
