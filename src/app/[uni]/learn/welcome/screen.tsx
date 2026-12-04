import { cookies } from "next/headers";
import Link from "next/link";
import { ActionIcon, Logo, cx } from "@/components/ui";
import { maskPhone, normalizePhone } from "@/server/auth/phone";
import type { Actor } from "@/server/authz/engine";
import type { Welcome } from "@/modules/connect/first-visit";
import { getProfile } from "@/modules/identity/profile";
import { getSignInSettings } from "@/modules/identity/settings";
import { DemoNote } from "@/modules/identity/components/demo-note";
import { DEMO_CODE_COOKIE, demoCodesShown } from "@/modules/identity/cookies";
import { myMinorState } from "@/modules/privacy/services/children";
import "@/modules/connect/components/connect-motion.css";
import { acceptAction, confirmCodeAction, resendCodeAction, sendCodeAction } from "./actions";
import { AcceptForm, CodeForm, NumberForm, OneTap, Reveal } from "./parts";

/** A step's number: gold while it is the one to do, a tick once done, plain while it waits its turn. */
function StepMark({ n, state }: { n: number; state: "now" | "done" | "later" }) {
  return (
    <span
      aria-hidden
      className={cx(
        "inline-flex size-8 shrink-0 items-center justify-center rounded-full text-[14px] font-semibold",
        state === "now" ? "bg-gold text-brand-deep" : state === "done" ? "bg-brand text-canvas" : "border border-line text-muted",
      )}
    >
      {state === "done" ? <ActionIcon name="check" className="size-4" /> : n}
    </span>
  );
}

/**
 * The first visit, phone first. The institute's name, then the student's first class, before
 * any form. Then two things: confirm the mobile with a code, and accept how details are used.
 * The learner layout shows this instead of every learner page until it is done.
 */
export async function FirstVisitScreen({ uni, actor, welcome }: { uni: string; actor: Actor; welcome: Welcome }) {
  const [profile, signIn, minor] = await Promise.all([getProfile(actor, actor.userId), getSignInSettings(actor), myMinorState(actor)]);
  // Someone who already signs in to Zinny their own way has nothing to confirm here.
  const ownSignIn = !!profile.phone || profile.hasPassword;
  const phoneDone = ownSignIn;
  const pending = profile.pendingPhone;
  // A demo site sends no text messages, so it shows the code here instead (ZINNY_DEMO=1 only).
  const demoCode = pending && demoCodesShown() ? (await cookies()).get(DEMO_CODE_COOKIE)?.value : undefined;
  const known = welcome.contactPhone ? normalizePhone(welcome.contactPhone) : null;
  const tail = (masked: string) => masked.replace(/[^\d]/g, "").slice(-3);

  return (
    <div data-learner-focus className="fixed inset-0 z-40 overflow-y-auto bg-canvas">
      <div className="mx-auto max-w-[480px] px-5 pt-6 pb-16">
        <div className="mb-6 flex items-center gap-3">
          <Logo height={26} />
          <span className="min-w-0 truncate text-[14px] text-muted">for {welcome.institute}</span>
        </div>

        <section className="rounded-[var(--radius-board)] bg-brand-deep px-6 py-7 text-canvas">
          <span aria-hidden className="mb-5 inline-flex size-14 items-center justify-center rounded-2xl bg-canvas text-[24px] font-semibold text-brand-deep">
            {welcome.institute.trim().charAt(0).toUpperCase()}
          </span>
          <h1 className="text-[30px] font-semibold leading-tight">Welcome, {welcome.firstName}</h1>
          <p className="mt-2 text-[16px] leading-relaxed text-canvas/85">
            {welcome.institute} runs its classes here. {phoneDone ? "One quick thing and you are in." : "Two quick things and you are in."}
          </p>
          <div className="mt-5 border-t border-canvas/20 pt-4">
            {welcome.firstClass ? (
              <>
                <p className="text-[14px] text-canvas/75">Your first class</p>
                <p className="mt-1 text-[17px] font-medium">
                  {welcome.firstClass.when} · {welcome.firstClass.what}
                </p>
              </>
            ) : (
              <>
                <p className="text-[14px] text-canvas/75">Your classes</p>
                <p className="mt-1 text-[16px] font-medium">{welcome.waitingForSeat ? `${welcome.institute} is choosing your batch. Your classes will appear here as soon as it has.` : "Your timetable will appear here once you have a batch."}</p>
              </>
            )}
          </div>
        </section>

        <ol className="mt-7 divide-y divide-line">
          <li className="pb-6">
            <div className="flex items-start gap-4">
              <StepMark n={1} state={phoneDone ? "done" : "now"} />
              <div className="min-w-0 flex-1">
                <h2 className="text-[17px] font-medium">Confirm your mobile</h2>
                {phoneDone ? (
                  <p className="mt-0.5 text-[15px] text-muted">{profile.phone ? `Done. Your number ends ${tail(maskPhone(profile.phone))}.` : "Nothing to do: you already sign in to Zinny with your password."}</p>
                ) : pending ? (
                  <>
                    <p className="mt-0.5 mb-4 text-[15px] text-muted">We sent a code to the number ending {tail(pending.masked)}.</p>
                    {demoCode && (
                      <div className="mb-4">
                        <DemoNote>
                          This demo site doesn&apos;t send text messages. Your code is <span className="font-semibold tracking-[0.2em] tabular-nums">{demoCode}</span>.
                        </DemoNote>
                      </div>
                    )}
                    <CodeForm action={confirmCodeAction} uni={uni} />
                    <div className="mt-2 flex flex-wrap items-start gap-x-1">
                      <OneTap action={resendCodeAction} uni={uni} label="Send it again" pending="Sending…" quiet />
                      <Reveal label="Use another number" closeLabel="Keep this number">
                        <NumberForm action={sendCodeAction} uni={uni} label="Send the code to this number" />
                      </Reveal>
                    </div>
                  </>
                ) : known ? (
                  <>
                    <p className="mt-0.5 mb-4 text-[15px] text-muted">We will text a code to the number ending {tail(maskPhone(known))}, so you can sign in later without going through the website.</p>
                    <OneTap action={sendCodeAction} uni={uni} label="Send me the code" pending="Sending…" />
                    <div className="mt-2">
                      <Reveal label="Use another number" closeLabel="Keep this number">
                        <NumberForm action={sendCodeAction} uni={uni} label="Send the code to this number" />
                      </Reveal>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="mt-0.5 text-[15px] text-muted">Enter your number and we will text you a code, so you can sign in later without going through the website.</p>
                    <NumberForm action={sendCodeAction} uni={uni} label="Send me the code" />
                  </>
                )}
              </div>
            </div>
          </li>

          <li className="pt-6">
            <div className="flex items-start gap-4">
              <StepMark n={2} state={phoneDone ? "now" : "later"} />
              <div className="min-w-0 flex-1">
                <h2 className={cx("text-[17px] font-medium", !phoneDone && "text-muted")}>How your details are used</h2>
                <p className="mt-0.5 text-[15px] text-muted">A short read, then one tap.</p>
                {phoneDone && (
                  <>
                    <ul className="my-4 list-disc space-y-2 pl-5 text-[15px] leading-relaxed">
                      <li>{welcome.institute} keeps your name, contact details, classes, attendance, marks and fees, to teach you and to run its courses.</li>
                      <li>Zinny stores them for {welcome.institute} and uses them only to run this service. Nobody sells them.</li>
                      <li>You can see, correct or ask to erase what is kept, at any time, from your profile.</li>
                    </ul>
                    <p className="mb-5 text-[14px] text-muted">
                      The full notice is at{" "}
                      <Link href="/privacy" target="_blank" className="underline underline-offset-2">
                        zinny privacy
                      </Link>
                      .
                    </p>
                    <AcceptForm
                      action={acceptAction}
                      uni={uni}
                      institute={welcome.institute}
                      askAge={!minor.minor}
                      guardianName={welcome.guardianName ?? ""}
                      guardianContact={welcome.guardianPhone ?? ""}
                      disabled={false}
                    />
                  </>
                )}
              </div>
            </div>
          </li>
        </ol>

        <p className="mt-8 text-[13px] leading-relaxed text-muted">
          Your student ID is <span className="tabular font-medium text-ink">{welcome.studentNo}</span>.{" "}
          {signIn.phoneSignIn
            ? "After this you can also sign in at Zinny directly, with a code sent to your mobile."
            : "After this you can also sign in at Zinny directly: choose Forgot password on the sign-in page to set a password with your email."}
        </p>
      </div>
    </div>
  );
}
