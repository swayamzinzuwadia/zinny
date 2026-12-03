"use server";

import { redirect } from "next/navigation";
import { redeemSignInLink } from "@/server/auth/sign-in-links";

/** Opens an emailed sign-in link: the press of the button on the page, never a bare visit. */
export async function openEmailedLinkAction(data: FormData): Promise<void> {
  const token = String(data.get("token") ?? "");
  const r = await redeemSignInLink(token);
  if (r.status === "signed_in") redirect(r.home);
  if (r.status === "sign_in_first") redirect(`/login?${new URLSearchParams({ uni: r.universitySlug, next: r.home })}`);
  // Anything else is said on the page itself, which reads the link's state again.
  redirect(`/enter/email/${/^[A-Za-z0-9_-]{43}$/.test(token) ? token : "x"}?r=${r.status}`);
}
