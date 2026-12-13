import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Notice } from "@/components/ui";
import { clientInfo, currentUserId } from "@/server/auth/session";
import { guardFailure, guardLockedUntil, joinCodeGuard, joinCodeLockedMessage } from "@/server/security/limits";
import { siteContext } from "@/server/site/context";
import { instituteHere, loginUniversity } from "@/modules/identity/auth";
import { findInstituteByCode } from "@/modules/identity/joining";
import { AuthShell } from "@/modules/identity/components/auth-shell";
import { InstituteCodeForm } from "@/modules/identity/components/auth-forms";
import { OnboardingShell } from "@/modules/onboarding/components/shell";
import { SignupChoice } from "@/modules/onboarding/components/signup-choice";
import { studentSignUpAction } from "./actions";
import { StudentSignUp } from "./student-signup";

export const metadata = { title: "Create your account", referrer: "strict-origin-when-cross-origin" as const };

/**
 * Sign-up. On its own, /signup offers two choices: "Sign up as institute" (the self sign-up
 * wizard at /signup/institute, with a free trial) and "Sign up as student" (?as=student).
 *
 * Student sign-up:
 *  - On its own (?as=student) it makes a marketplace account, which belongs to no institute. The learner
 *    can join an institute later from /join.
 *  - With ?code= (an institute's joining code) the account joins that institute, straight
 *    away or with a join request, as the institute chooses.
 *  - ?uni= is the institute's own website linking here; it works like a code.
 * Staff and parents are still added by the institute.
 *
 * On an institute's own address there is only that institute: sign-up makes a student account
 * there, ?uni= doesn't count, and a code works only if it is that institute's.
 */
export default async function SignUpPage({ searchParams }: { searchParams: Promise<{ uni?: string; code?: string; join?: string; as?: string }> }) {
  const sp = await searchParams;
  if (await currentUserId()) redirect("/");

  const site = await siteContext();
  const here = await instituteHere(site);
  const own = site.kind === "institute";
  // The address names an institute that isn't there (any more): nothing to sign up to, and
  // never another institute in its place.
  if (own && !here) notFound();
  const code = (sp.code ?? "").trim();
  const slug = own ? (here?.slug ?? "") : (sp.uni ?? "").trim();
  // A matching code shows the institute's name and lets anyone sign up as its student, so wrong
  // codes from one network count towards a lock-out (src/server/security/limits.ts).
  const guard = joinCodeGuard({ ip: (await clientInfo()).ip });
  let locked = code ? await guardLockedUntil(guard) : null;
  const byCode = code && !locked ? await findInstituteByCode(code, site.kind === "institute" ? site.universityId : null) : null;
  if (code && !locked && !byCode) locked = await guardFailure(guard);
  const bySlug = !code && slug ? (own ? here : await loginUniversity(slug)) : null;
  const signInHref = own ? "/login" : bySlug ? `/login?uni=${bySlug.slug}` : byCode ? `/login?uni=${byCode.slug}` : "/login";
  const signIn = (
    <p className="mt-6 text-[14px] text-muted">
      Already have an account?{" "}
      <Link href={signInHref} className="font-medium text-brand hover:underline">
        Sign in
      </Link>
    </p>
  );

  if (!code && !slug && sp.join === undefined && sp.as !== "student") {
    return (
      <OnboardingShell>
        <SignupChoice />
      </OnboardingShell>
    );
  }

  if (!code && !slug && sp.join === undefined) {
    return (
      <AuthShell title="Create a free account" subtitle="Buy recorded courses and lectures from institutes on Zinny, and watch them at your own pace.">
        {/* Students of an institute need its joining code, so that way in comes before the form. */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-2xl border border-line bg-surface px-4 py-3 text-[14px]">
          <span>Studying at an institute on Zinny?</span>
          <Link href="/signup?join=1" className="font-medium text-brand hover:underline">
            Use your joining code
          </Link>
        </div>
        <StudentSignUp action={studentSignUpAction} uni="" signInHref={signInHref} />
        {signIn}
      </AuthShell>
    );
  }

  if (byCode) {
    return (
      <AuthShell
        title="Create your student account"
        subtitle={
          <span className="flex flex-wrap items-baseline gap-x-2">
            <span>
              Joining <span className="font-medium text-ink">{byCode.name}</span>.{" "}
              {byCode.joinMode === "approval"
                ? own
                  ? "They accept each new student. We'll let you know when they answer."
                  : "They accept each new student; you can use the marketplace while you wait."
                : "You'll join straight away."}
            </span>
            {!own && (
              <Link href="/signup?join=1" className="text-[14px] text-brand hover:underline">
                Not your institute?
              </Link>
            )}
          </span>
        }
      >
        <StudentSignUp action={studentSignUpAction} uni="" code={byCode.code} departments={byCode.departments} signInHref={signInHref} />
        {signIn}
        <p className="mt-2 text-[13px] text-muted">Staff and parents are added by the institute.</p>
      </AuthShell>
    );
  }

  if (!bySlug) {
    return (
      <AuthShell title="Join your institute" subtitle="Enter the joining code your institute gave you.">
        {locked && (
          <div className="mb-4" role="alert">
            <Notice tone="warn">{joinCodeLockedMessage(locked)}</Notice>
          </div>
        )}
        <InstituteCodeForm code={code || slug} notFound={!!(code || slug) && !locked} />
        {signIn}
        {!own && (
          <p className="mt-2 text-[14px] text-muted">
            Not with an institute?{" "}
            <Link href="/signup?as=student" className="text-brand hover:underline">
              Create a free account
            </Link>
          </p>
        )}
      </AuthShell>
    );
  }

  if (!bySlug.signupOpen) {
    return (
      <AuthShell title="Sign-up isn't open right now" subtitle={`${bySlug.name} isn't taking new students here. Please contact the institute.`}>
        {signIn}
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Create your student account"
      subtitle={
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span>
            Joining <span className="font-medium text-ink">{bySlug.name}</span>.
          </span>
          {!own && (
            <Link href="/signup?join=1" className="text-[14px] text-brand hover:underline">
              Not your institute?
            </Link>
          )}
        </span>
      }
    >
      <StudentSignUp action={studentSignUpAction} uni={bySlug.slug} signInHref={signInHref} />
      {signIn}
      <p className="mt-2 text-[13px] text-muted">Staff and parents are added by the institute.</p>
    </AuthShell>
  );
}
