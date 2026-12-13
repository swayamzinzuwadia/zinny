"use server";

import { redirect } from "next/navigation";
import { redeemSignInLink } from "@/server/auth/sign-in-links";
import { siteContext } from "@/server/site/context";

/**
 * Opens an emailed sign-in link: the press of the button on the page, never a bare visit. On
 * an institute's own address only that institute's links work, landing on its short paths.
 */
export async function openEmailedLinkAction(data: FormData): Promise<void> {
  const token = String(data.get("token") ?? "");
  const site = await siteContext();
  const only = site.kind === "institute" ? site.universityId : null;
  const r = await redeemSignInLink(token, { only });
  if (r.status === "signed_in") redirect(only ? "/learn" : r.home);
  if (r.status === "sign_in_first") redirect(only ? `/login?${new URLSearchParams({ next: "/learn" })}` : `/login?${new URLSearchParams({ uni: r.universitySlug, next: r.home })}`);
  // Anything else is said on the page itself, which reads the link's state again.
  redirect(`/enter/email/${/^[A-Za-z0-9_-]{43}$/.test(token) ? token : "x"}?r=${r.status}`);
}
