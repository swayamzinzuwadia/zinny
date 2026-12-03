"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { currentSampleConfig } from "@/modules/connect/sample-site-server";
import { SAMPLE_COOKIE, SampleApiError, sampleEnrol, sampleSignInLink, signVisitor, visitorFrom, type EnrolResult } from "@/modules/connect/sample-website";

export type EnrolState = { error?: string; result?: EnrolResult; at?: number } | null;

const field = (d: FormData, k: string) => String(d.get(k) ?? "").trim();

/** "Pay": what the sample site's server does once the (demo) payment succeeds. */
export async function enrolAction(_prev: EnrolState, data: FormData): Promise<EnrolState> {
  const cfg = await currentSampleConfig();
  if (!cfg) return { error: "The sample website isn't connected to Zinny yet, so nothing was sent.", at: Date.now() };
  const input = {
    name: field(data, "name"),
    email: field(data, "email"),
    mobile: field(data, "mobile"),
    city: field(data, "city"),
    courseId: field(data, "course"),
    batchId: field(data, "batch"),
  };
  if (input.name.length < 2) return { error: "Enter your full name.", at: Date.now() };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email)) return { error: "Enter a valid email address.", at: Date.now() };
  if (input.mobile.replace(/\D/g, "").length < 10) return { error: "Enter a 10-digit mobile number.", at: Date.now() };
  try {
    const result = await sampleEnrol(cfg, input);
    (await cookies()).set(SAMPLE_COOKIE, signVisitor(cfg, result.studentRef), { httpOnly: true, sameSite: "lax", secure: cfg.base.startsWith("https:"), path: "/sample-website", maxAge: 30 * 86_400 });
    return { result, at: Date.now() };
  } catch (e) {
    if (e instanceof SampleApiError) return { error: e.message, at: Date.now() };
    console.error("[sample-website] enrol failed", e instanceof Error ? e.name : "error");
    return { error: "Something went wrong on the sample website. Try again in a minute.", at: Date.now() };
  }
}

/** "Go to my classes": asks Zinny for a one-time sign-in link at the moment of the click, and goes there. */
export async function goToClassesAction(): Promise<void> {
  const cfg = await currentSampleConfig();
  if (!cfg) redirect("/sample-website");
  const ref = visitorFrom(cfg, (await cookies()).get(SAMPLE_COOKIE)?.value);
  if (!ref) redirect("/sample-website?classes=signed-out");
  let url: string;
  try {
    url = await sampleSignInLink(cfg, ref);
  } catch (e) {
    const code = e instanceof SampleApiError ? e.code : "unknown";
    redirect(`/sample-website?classes=${encodeURIComponent(code)}`);
  }
  if (cfg.mode === "test") redirect("/sample-website?classes=test-key");
  redirect(url);
}
