"use server";

import { cookies } from "next/headers";
import { currentSampleConfig } from "@/modules/connect/sample-site-server";
import { SAMPLE_COOKIE, SampleApiError, sampleEnrol, signVisitor, type EnrolResult } from "@/modules/connect/sample-website";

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
