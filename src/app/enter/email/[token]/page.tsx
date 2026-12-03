import type { Metadata } from "next";
import { SubmitButton } from "@/components/forms";
import { ButtonLink } from "@/components/ui";
import { AuthShell } from "@/modules/identity/components/auth-shell";
import { emailedSignInLink } from "@/server/auth/sign-in-links";
import { openEmailedLinkAction } from "./actions";

export const metadata: Metadata = { title: "Sign in", robots: { index: false, follow: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

const WHY: Record<string, string> = {
  used: "This sign-in link has already been used. A link works once. Ask your institute to send a new one.",
  expired: "This sign-in link has run out. A link works for a day. Ask your institute to send a new one.",
  not_a_student: "This link can't sign you in: you aren't a student of this institute on Zinny now, or the institute isn't active. Ask your institute.",
  other_session: "This browser is signed in to Zinny as someone else. Sign out of Zinny first, then open the link from your email again.",
  invalid: "This sign-in link isn't valid. Ask your institute to send a new one.",
};

/**
 * Where a sign-in link from an email lands. Nothing happens until the button is pressed, so
 * a mail program that fetches the link to check it does not use it up. The rules are in
 * src/server/auth/sign-in-links.ts.
 */
export default async function EmailedLinkPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ r?: string }> }) {
  const { token } = await params;
  const said = WHY[(await searchParams).r ?? ""];
  const link = await emailedSignInLink(token);
  const why = said ?? (!link ? WHY.invalid : link.state === "ready" ? null : WHY[link.state]);

  if (why || !link) {
    return (
      <AuthShell title="This link can't sign you in">
        <p className="text-[15px] leading-relaxed text-muted">{why ?? WHY.invalid}</p>
        <div className="mt-6">
          <ButtonLink href="/login" variant="secondary" icon="forward">
            Go to sign in
          </ButtonLink>
        </div>
      </AuthShell>
    );
  }
  return (
    <AuthShell title={`Sign in to ${link.institute}`} subtitle={`Your institute sent you this link. It signs you in to ${link.institute} on Zinny, once.`}>
      <form action={openEmailedLinkAction}>
        <input type="hidden" name="token" value={token} />
        <SubmitButton pendingText="Signing in…" icon="forward">{`Sign in to ${link.institute}`}</SubmitButton>
      </form>
      <p className="mt-5 text-[13.5px] leading-relaxed text-muted">If you were not expecting this, close the page. Nothing happens unless the button is pressed.</p>
    </AuthShell>
  );
}
