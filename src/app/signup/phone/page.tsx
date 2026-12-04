import { notFound, redirect } from "next/navigation";
import { ButtonLink, Notice } from "@/components/ui";
import { currentUserId } from "@/server/auth/session";
import { universityBySlug } from "@/server/context";
import { siteContext } from "@/server/site/context";
import { ForbiddenError } from "@/server/errors";
import { safeNext } from "@/modules/identity/auth";
import { signUpPhoneActor, signUpPhoneStatus } from "@/modules/identity/profile";
import { cookies } from "next/headers";
import { AuthShell } from "@/modules/identity/components/auth-shell";
import { DemoNote } from "@/modules/identity/components/demo-note";
import { DEMO_CODE_COOKIE, demoCodesShown } from "@/modules/identity/cookies";
import { PhoneChange } from "@/modules/identity/components/profile-forms";
import {
  cancelSignUpPhoneAction,
  noRemoveAction,
  resendSignUpPhoneAction,
  startSignUpPhoneAction,
  verifySignUpPhoneAction,
} from "./actions";

export const metadata = { title: "Confirm your mobile number" };

/**
 * Right after an institute sign-up that gave a mobile number: enter the texted code, or
 * skip. The number is saved only once its code is right.
 */
export default async function SignUpPhonePage({ searchParams }: { searchParams: Promise<{ uni?: string; next?: string; failed?: string }> }) {
  const sp = await searchParams;
  const userId = await currentUserId();
  if (!userId) redirect("/login");
  const site = await siteContext();
  const next = safeNext(sp.next, site) ?? "/";
  const university = sp.uni ? await universityBySlug(sp.uni) : null;
  // On an institute's own address only that institute is here.
  if (!university || (site.kind === "institute" && university.id !== site.universityId)) notFound();

  let actor;
  try {
    actor = await signUpPhoneActor(userId, university.id);
  } catch (e) {
    if (!(e instanceof ForbiddenError)) throw e;
    actor = null;
  }
  if (!actor) redirect(next);
  const { phone, pending } = await signUpPhoneStatus(actor, userId);
  if (phone && !pending) redirect(next);
  const demoCode = pending && demoCodesShown() ? (await cookies()).get(DEMO_CODE_COOKIE)?.value : undefined;

  return (
    <AuthShell title="Confirm your mobile number" subtitle={`So ${university.name} can reach you. It only takes the code we text you.`}>
      {sp.failed && !pending && (
        <div className="mb-5">
          <Notice tone="gold">We couldn&apos;t send a code to that number. Check it and try again, or skip this for now.</Notice>
        </div>
      )}
      {pending && demoCodesShown() && (
        <div className="mb-5">
          <DemoNote>
            {demoCode ? (
              <>
                This demo site doesn&apos;t send text messages. Your code is <span className="font-semibold tracking-[0.2em] tabular-nums">{demoCode}</span>.
              </>
            ) : (
              <>This demo site doesn&apos;t send text messages. Skip this step for now; you can add your number later from your profile.</>
            )}
          </DemoNote>
        </div>
      )}
      <PhoneChange
        uni={university.slug}
        current={null}
        pending={
          pending
            ? { masked: pending.masked, resendAt: pending.resendAt.getTime(), expiresAt: pending.expiresAt.getTime(), attemptsLeft: pending.attemptsLeft }
            : null
        }
        fields={{ next }}
        start={startSignUpPhoneAction}
        verify={verifySignUpPhoneAction}
        resend={resendSignUpPhoneAction}
        cancel={cancelSignUpPhoneAction}
        remove={noRemoveAction}
      />
      <div className="mt-8 border-t border-line pt-6">
        <ButtonLink href={next} variant="secondary" icon="forward">
          Skip for now
        </ButtonLink>
        <p className="mt-2 text-[14px] text-muted">You can add your number later from your profile.</p>
      </div>
    </AuthShell>
  );
}
