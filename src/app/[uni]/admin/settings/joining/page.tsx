import { notFound } from "next/navigation";
import { ActionForm, SubmitButton } from "@/components/forms";
import { Badge, Card, CardTitle, PageHeader } from "@/components/ui";
import { can } from "@/server/authz/engine";
import { spaceContext } from "@/server/context";
import { hrefs } from "@/server/site/context";
import { JoinCodeShare } from "@/modules/identity/components/join-code";
import { joinModeAction, newJoinCodeAction, phoneSignInAction, selfSignupAction } from "@/modules/identity/join-actions";
import { getJoinSettings } from "@/modules/identity/joining";
import { getSignInSettings } from "@/modules/identity/settings";

export const metadata = { title: "Sign-in and joining" };

/** Whether a setting is on: brand when on, neutral when off. */
function OnOff({ on }: { on: boolean }) {
  return <Badge tone={on ? "brand" : "neutral"}>{on ? "On" : "Off"}</Badge>;
}

/**
 * Settings › Sign-in and joining (admin redesign 4.11, part 12c): the joining code, its link and
 * whether someone accepts each student; signing in with a mobile number; students making their
 * own account. Their only home: Admissions' "Share joining code" opens the same share sheet, and
 * Invitations links here. Institute-wide settings: settings.manage.
 */
export default async function JoiningPage({ params }: { params: Promise<{ uni: string }> }) {
  const { uni } = await params;
  const { actor, university } = await spaceContext(uni);
  if (!can(actor, "settings.manage", { universityId: university.id })) notFound();
  const here = await hrefs(uni);
  const [join, signIn] = await Promise.all([getJoinSettings(actor), getSignInSettings(actor)]);

  return (
    <div className="max-w-narrow">
      <PageHeader title="Sign-in and joining" subtitle="How students find their way in: a joining code, signing in with a mobile number, and making their own account." />
      <div className="space-y-6">
        <Card>
          <CardTitle>Joining code</CardTitle>
          <JoinCodeShare settings={join} institute={university.name} posterHref={here.app("/join-poster")} />
          <ActionForm action={joinModeAction} className="mt-5 space-y-2 border-t border-line pt-5" resetOnSuccess={false}>
            <input type="hidden" name="uni" value={uni} />
            <fieldset className="space-y-2">
              <legend className="mb-1 text-body font-medium">When a student uses the code</legend>
              {(
                [
                  ["approval", "Ask Admins or Heads of Department to accept them", "They wait in People › Admissions › Asked to join."],
                  ["instant", "Let them in straight away", "Add their departments afterwards, on their page."],
                ] as const
              ).map(([value, label, line]) => (
                <label key={value} className="flex cursor-pointer items-start gap-3 rounded-control border border-line px-4 py-3 has-[:checked]:border-brand has-[:checked]:bg-brand-soft">
                  <input type="radio" name="mode" value={value} defaultChecked={join.mode === value} className="mt-1 accent-brand" />
                  <span>
                    <span className="block text-body font-medium">{label}</span>
                    <span className="block text-meta text-muted">{line}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            <SubmitButton variant="secondary" pendingText="Saving…">
              Save joining rule
            </SubmitButton>
          </ActionForm>
          <ActionForm action={newJoinCodeAction} className="mt-5 border-t border-line pt-5" confirm="The old code will stop working. Make a new one?">
            <input type="hidden" name="uni" value={uni} />
            <p className="mb-2 text-meta text-muted">Someone shared the code where they shouldn&apos;t have? A new code stops the old one at once.</p>
            <SubmitButton variant="quiet" icon="resend" pendingText="Making a new code…">
              Make a new code
            </SubmitButton>
          </ActionForm>
        </Card>

        <Card>
          <div className="flex items-start justify-between gap-3">
            <div>
              <CardTitle>Sign in with a mobile number</CardTitle>
              <p className="-mt-2 text-body text-muted">Adds a Mobile number tab to the sign-in page. People get a 6-digit code by SMS to the number on their profile.</p>
            </div>
            <OnOff on={signIn.phoneSignIn} />
          </div>
          <ActionForm action={phoneSignInAction} className="mt-4" resetOnSuccess={false}>
            <input type="hidden" name="uni" value={uni} />
            <input type="hidden" name="on" value={signIn.phoneSignIn ? "0" : "1"} />
            <SubmitButton variant="secondary" icon="power" pendingText="Saving…">
              {signIn.phoneSignIn ? "Turn off phone sign-in" : "Turn on phone sign-in"}
            </SubmitButton>
          </ActionForm>
        </Card>

        <Card>
          <div className="flex items-start justify-between gap-3">
            <div>
              <CardTitle>Students making their own account</CardTitle>
              <p className="-mt-2 text-body text-muted">
                Lets students sign up themselves at <span className="break-all text-ink">/signup?uni={uni}</span>. Turn it off if you only want students you add yourself or who use the joining code.
              </p>
            </div>
            <OnOff on={signIn.selfSignup} />
          </div>
          <ActionForm action={selfSignupAction} className="mt-4" resetOnSuccess={false}>
            <input type="hidden" name="uni" value={uni} />
            <input type="hidden" name="on" value={signIn.selfSignup ? "0" : "1"} />
            <SubmitButton variant="secondary" icon="power" pendingText="Saving…">
              {signIn.selfSignup ? "Turn off student sign-up" : "Turn on student sign-up"}
            </SubmitButton>
          </ActionForm>
        </Card>
      </div>
    </div>
  );
}
