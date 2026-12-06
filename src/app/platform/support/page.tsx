import Link from "next/link";
import { ActionForm, SubmitButton } from "@/components/forms";
import { DataTable, RowTitle } from "@/components/data-table";
import { statusTone } from "@/components/status";
import { Badge, Card, CardTitle, Empty, Field, Input, PageHeader, Select, ActionAnchor } from "@/components/ui";
import { canPlatform } from "@/server/core";
import { platformContext } from "@/server/context";
import { forceEndSupportAction, leaveSupportAction, startSupportAction } from "@/modules/zinny-team-panel/actions";
import { NoAccess } from "@/modules/zinny-team-panel/components/bits";
import { PersonActions } from "@/modules/zinny-team-panel/components/person-actions";
import { isSuperAdmin } from "@/modules/zinny-team-panel/lib/access";
import { institutePeople } from "@/modules/zinny-team-panel/services/people";
import { ROLE_LABELS } from "@/server/authz/roles";
import { formatCount, formatDateTime, timeAgo, timeUntil } from "@/modules/zinny-team-panel/lib/format";
import { activeSessions, extendedSessions, recentSessions, sessionChanges, sessionState, supportPicker } from "@/modules/zinny-team-panel/services/support";
import { firstName } from "@/server/lib/names";
import { extendSupportAction } from "@/modules/zinny-team-panel/actions";
import { LookInsidePicker } from "@/modules/zinny-team-panel/components/look-inside-button";
import { OwnWordsField } from "@/modules/zinny-team-panel/components/own-words-field";
import { SessionSummaryCard } from "@/modules/zinny-team-panel/components/session-summary";
import { OWN_REASON, SUPPORT_REASONS, safeAdminPath } from "@/modules/zinny-team-panel/lib/support-links";
import { NotFoundError } from "@/server/errors";

export const metadata = { title: "Support mode" };

export default async function SupportPage({ searchParams }: { searchParams: Promise<{ university?: string; to?: string; left?: string }> }) {
  const actor = await platformContext();
  if (!canPlatform(actor, "platform.support_mode")) return <NoAccess section="Support mode" />;
  const { university, to, left } = await searchParams;
  const [active, recent, picker] = await Promise.all([activeSessions(actor), recentSessions(actor, 25), supportPicker(actor)]);
  const now = new Date();
  // Just left a session: what changed in it, roles given first.
  const summary = left
    ? await sessionChanges(actor, left).catch((e) => {
        if (e instanceof NotFoundError) return null;
        throw e;
      })
    : null;
  // "Open in institute": the admin page the session lands on.
  const landing = safeAdminPath(to);
  const mine = active.filter((s) => s.staffUserId === actor.userId).map((s) => s.id);
  const extended = await extendedSessions(actor, mine);
  const canInspect = canPlatform(actor, "platform.inspect");
  // An institute's page links here with it picked; otherwise you pick one yourself.
  const picked = picker.universities.some((u) => u.id === university) ? university! : "";
  // Super Admins can also become one of the institute's people instead of acting as themselves.
  const superAdmin = isSuperAdmin(actor);
  const pickedPeople = superAdmin && picked ? await institutePeople(actor, picked, 6) : null;
  const pickedName = picker.universities.find((u) => u.id === picked)?.name;

  return (
    <>
      <PageHeader
        title="Support mode"
        subtitle="The Zinny team only enters an institute's space through support mode. You act as yourself with Institute Admin powers for up to 2 hours, and every change is logged with who, what and when."
        actions={
          <Link href="/platform/support/log" className="inline-flex h-10 items-center whitespace-nowrap rounded-full border border-line bg-surface px-5 text-body font-medium hover:border-brand/40">
            Activity log
          </Link>
        }
      />

      {summary && (
        <div className="mb-6">
          <SessionSummaryCard summary={summary} />
        </div>
      )}

      <div className="grid gap-6 grid-cols-1 xl:grid-cols-[1.55fr_1fr]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardTitle hint={active.length ? `${active.length} open` : undefined}>Who is in which institute now</CardTitle>
            {active.length === 0 ? (
              <p className="text-body text-muted">Nobody from the Zinny team is inside an institute.</p>
            ) : (
              <ul className="divide-y divide-line">
                {active.map((s) => {
                  const mine = s.staffUserId === actor.userId;
                  return (
                    <li key={s.id} id={`session-${s.id}`} className="scroll-mt-6 py-4 first:pt-0 last:pb-0">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 text-body">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="now-dot inline-block h-2 w-2 rounded-full bg-gold" aria-hidden />
                            <span className="font-medium">{s.staffName}</span>
                            <span className="text-muted">in</span>
                            <span className="font-medium">{s.universityName}</span>
                            {mine && <Badge>You</Badge>}
                          </div>
                          <div className="mt-1 text-muted">&ldquo;{s.reason}&rdquo;</div>
                          <div className="mt-1 text-meta text-muted">
                            Started {timeAgo(s.startedAt, now)} · ends in {timeUntil(s.expiresAt, now)} · {formatCount(s.actions)} change{s.actions === 1 ? "" : "s"} so far ·{" "}
                            <Link href={`/platform/support/log?scope=all&university=${s.universityId}&person=${s.staffUserId}`} className="text-brand hover:underline">
                              See activity
                            </Link>
                          </div>
                        </div>
                        {mine && (
                          <div className="flex items-center gap-3">
                            <ActionAnchor href={`/${s.slug}/admin`} icon="forward">
                              Go to {s.universityName}
                            </ActionAnchor>
                            {superAdmin && !extended.has(s.id) && (
                              <ActionForm action={extendSupportAction}>
                                <input type="hidden" name="sessionId" value={s.id} />
                                <SubmitButton size="sm" variant="secondary" icon="extend" pendingText="Adding…">
                                  Add 60 minutes
                                </SubmitButton>
                              </ActionForm>
                            )}
                            <ActionForm action={leaveSupportAction}>
                              <input type="hidden" name="sessionId" value={s.id} />
                              <SubmitButton size="sm" variant="secondary">
                                Leave support mode
                              </SubmitButton>
                            </ActionForm>
                          </div>
                        )}
                      </div>
                      {!mine && (
                        <ActionForm action={forceEndSupportAction} className="mt-3 flex flex-wrap items-end gap-2" confirm={`End ${s.staffName}'s session at ${s.universityName} now?`}>
                          <input type="hidden" name="sessionId" value={s.id} />
                          <label className="min-w-[220px] flex-1">
                            <span className="sr-only">Why are you ending this session?</span>
                            <Input name="endReason" placeholder="Why you are ending it, e.g. ticket closed" required minLength={5} maxLength={300} />
                          </label>
                          {/* A row's own action: quiet red. The confirm above is the final step. */}
                          <SubmitButton variant="quietDanger" pendingText="Ending…">
                            Force-end session
                          </SubmitButton>
                        </ActionForm>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <div>
            <h2 className="mb-3 text-lead font-medium">Latest sessions</h2>
            {recent.length === 0 ? (
              <Empty title="No support sessions yet" />
            ) : (
              <DataTable
                label="Latest sessions"
                rows={recent}
                rowKey={(s) => s.id}
                rowLabel={(s) => `${s.staffName} at ${s.universityName}`}
                columns={[
                  { key: "who", header: "Who and where", priority: 1, width: "minmax(180px, 1.6fr)", render: (s) => <RowTitle title={s.staffName} meta={s.universityName} /> },
                  { key: "started", header: "Started", priority: 2, width: "minmax(0, 1.2fr)", render: (s) => <span className="truncate text-muted">{formatDateTime(s.startedAt)}</span> },
                  { key: "reason", header: "Reason", priority: 3, width: "minmax(0, 2fr)", render: (s) => <span className="truncate text-muted">{s.reason}</span> },
                  { key: "changes", header: "Changes", priority: 1, width: 96, align: "right", render: (s) => formatCount(s.actions) },
                  {
                    key: "status",
                    header: "Status",
                    priority: 1,
                    width: "auto",
                    stack: "status",
                    render: (s) => {
                      const state = sessionState(s, now);
                      const shown = statusTone("support", state === "open" ? "open" : state === "expired" ? "timed_out" : "ended");
                      return (
                        <span title={s.forcedByName ? `Ended by ${s.forcedByName}` : undefined}>
                          <Badge tone={shown.tone}>{state !== "open" && state !== "expired" && s.forcedByName ? `${shown.word} by ${firstName(s.forcedByName)}` : shown.word}</Badge>
                        </span>
                      );
                    },
                  },
                ]}
                actions={(s) => ({ primary: { label: "See changes", href: `/platform/support/log?scope=all&university=${s.universityId}&person=${s.staffUserId}` } })}
              />
            )}
          </div>
        </div>

        <div className="min-w-0 space-y-6">
        <Card className="h-fit" id="start">
          <CardTitle>Start a support session</CardTitle>
          {picker.universities.length === 0 ? (
            <p className="text-body text-muted">There are no institutes yet.</p>
          ) : (
            <ActionForm action={startSupportAction} className="space-y-4" resetOnSuccess={false}>
              <Field label="Institute">
                <Select name="universityId" defaultValue={picked} required>
                  <option value="" disabled>
                    Pick an institute
                  </option>
                  {picker.universities.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                      {u.status === "suspended" ? " (suspended)" : ""}
                    </option>
                  ))}
                </Select>
              </Field>
              {landing && <input type="hidden" name="to" value={landing} />}
              <fieldset className="space-y-2">
                <legend className="mb-1 text-body font-medium text-ink">Reason</legend>
                {SUPPORT_REASONS.map((r, i) => (
                  <label key={r} className="flex items-center gap-3 text-body">
                    <input type="radio" name="reason" value={r} defaultChecked={i === 0} required className="size-4 shrink-0 accent-brand" />
                    {r}
                  </label>
                ))}
                <label className="flex items-center gap-3 text-body">
                  <input type="radio" id="support-own-reason" name="reason" value={OWN_REASON} className="size-4 shrink-0 accent-brand" />
                  In my own words
                </label>
                <OwnWordsField radioId="support-own-reason" className="block pl-7">
                  <span className="sr-only">Your own words</span>
                  <Input name="ownReason" placeholder="Ticket 4512: help with batches" minLength={5} maxLength={300} />
                </OwnWordsField>
                <p className="text-meta text-muted">Logged with every change you make inside. Your own words need 5 or more characters.</p>
              </fieldset>
              <SubmitButton pendingText="Opening…">Enter support mode</SubmitButton>
              <p className="text-meta text-muted">
                {landing ? `You'll land on ${landing.split("?")[0]} in its admin panel. ` : ""}In support mode you act as yourself for 2 hours. Leave from the gold bar at the top when you are done.
              </p>
            </ActionForm>
          )}
        </Card>
        {canInspect && picker.universities.length > 0 && (
          <Card className="h-fit">
            <CardTitle>Look inside, read only</CardTitle>
            <p className="mb-4 text-body text-muted">
              Only need to see something? Look inside opens the institute&apos;s own admin panel for 30 minutes. Nothing can be changed, and the start and end go in its log.
            </p>
            <LookInsidePicker universities={picker.universities} picked={picked || undefined} />
          </Card>
        )}
        {superAdmin && (
          <Card className="h-fit">
            <CardTitle hint="Super Admins only">Sign in as one of its people</CardTitle>
            <p className="text-body text-muted">
              To see or fix something exactly as a person has it, sign in as them. You get everything they can do for up to 2 hours, and each change is recorded as them with your name
              alongside.
            </p>
            {pickedPeople && pickedPeople.rows.length > 0 ? (
              <>
                <ul className="mt-4 divide-y divide-line">
                  {pickedPeople.rows.map((p) => (
                    <li key={p.userId} className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                      <div className="min-w-0">
                        <Link href={`/platform/people/${p.userId}`} className="block truncate text-body font-medium hover:text-brand">
                          {p.name}
                        </Link>
                        <div className="truncate text-meta text-muted">{p.roles.map((r) => ROLE_LABELS[r]).join(", ")}</div>
                      </div>
                      <PersonActions userId={p.userId} name={p.name} email={p.email} phone={p.phone} universityId={picked} self={p.userId === actor.userId} />
                    </li>
                  ))}
                </ul>
                <Link href={`/platform/people?university=${picked}`} className="mt-4 inline-block text-meta font-medium text-brand hover:underline">
                  All {formatCount(pickedPeople.total)} users at {pickedName}
                </Link>
              </>
            ) : (
              <form action="/platform/people" className="mt-4 flex flex-wrap gap-2" role="search">
                {picked && <input type="hidden" name="university" value={picked} />}
                <label className="min-w-[180px] flex-1">
                  <span className="sr-only">Find a person</span>
                  <Input name="q" placeholder="Name, email or phone" />
                </label>
                <button className="h-10 rounded-full border border-line bg-surface px-5 text-body font-medium hover:border-brand/40">Find person</button>
              </form>
            )}
          </Card>
        )}
        </div>
      </div>
    </>
  );
}
