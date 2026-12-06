import { notFound } from "next/navigation";
import { ActionForm, SubmitButton } from "@/components/forms";
import { formatDate, formatRelative } from "@/components/format";
import { KeyValue } from "@/components/key-value";
import { Morph, morphName } from "@/components/motion";
import { Section } from "@/components/section";
import { Sheet, SheetForm, SheetLink } from "@/components/sheet";
import { statusTone } from "@/components/status";
import { ActionLink, Badge, ButtonLabel, Card, CardTitle, DateField, Field, PageHeader, Select, actionClass } from "@/components/ui";
import type { RoleName } from "@/db/schema";
import { can, reach } from "@/server/authz/engine";
import { ROLE_LABELS } from "@/server/authz/roles";
import { spaceContext } from "@/server/context";
import { NotFoundError } from "@/server/errors";
import { listDepartments } from "@/server/services/departments";
import { customRoleChoices } from "@/server/services/roles";
import { STAFF_ROLES, staffMember, type StaffMember } from "@/server/services/users";
import { hrefs } from "@/server/site/context";
import { activityLabel } from "@/modules/reports-board/activity";
import { changeRoleAction, removeStaffAction, resendStaffInviteAction, setRoleEndAction, staffPasswordResetAction } from "../actions";

export const metadata = { title: "Staff member" };

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const words = activityLabel;

/**
 * People › Staff › a person (admin redesign 4.5): their roles with scope, the batches they teach,
 * and their recent activity (for people who read the activity log). Change role is one step: the
 * new role is given and the old one taken back together, so nobody is left with none. A visiting
 * teacher's end date changes here. Resend invite, send a password reset, remove from the
 * institute. Their email and mobile belong to their account across Zinny, so they aren't edited here.
 */
export default async function StaffMemberPage({ params, searchParams }: { params: Promise<{ uni: string; userId: string }>; searchParams: Promise<Search> }) {
  const { uni, userId } = await params;
  const sp = await searchParams;
  if (!UUID.test(userId)) notFound();
  const { actor, university } = await spaceContext(uni);
  const base = (await hrefs(uni)).app("/admin");
  let data: StaffMember;
  try {
    data = await staffMember(actor, userId);
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
  const { person: p, batches, activity } = data;
  const tz = university.timezone;
  const now = new Date();
  const isAdmin = can(actor, "user.manage_roles", { universityId: university.id });
  const hodReach = reach(actor, "user.manage_roles", university.id);
  const departments = await listDepartments(actor);
  const myDepts = departments.filter((d) => isAdmin || hodReach.departmentIds.has(d.id));
  // What this person may change: an admin any staff role (not their own admin role), a HOD faculty roles in their department.
  const staffRoles = p.roles.filter((r) => STAFF_ROLES.includes(r.role));
  const mayTakeBack = staffRoles.filter((r) => {
    if (isAdmin) return true;
    return (r.role === "permanent_faculty" || r.role === "visiting_faculty") && !!r.departmentId && hodReach.departmentIds.has(r.departmentId);
  });
  const manageable = mayTakeBack.filter((r) => !(r.role === "institute_admin" && p.id === actor.userId));
  const kept = [...new Set(staffRoles.filter((r) => !mayTakeBack.includes(r)).map((r) => r.label))];
  const custom = isAdmin ? (await customRoleChoices(actor, university.id)).filter((c) => c.kind === "custom_institute" || c.kind === "custom_department") : [];
  const choices: RoleName[] = isAdmin ? ["institute_admin", "board_owner", "accounts_fees", "hod", "permanent_faculty", "visiting_faculty"] : ["permanent_faculty", "visiting_faculty"];
  const changing = manageable.find((r) => r.assignmentId === one(sp.role));
  const sheet = one(sp.sheet);
  const account = statusTone("account", p.invited ? "invited" : "active");
  const canRemove = mayTakeBack.length > 0 && p.id !== actor.userId;
  // Where a role applies, as the Change role sheet's "Where" values (see changeRoleAction).
  const whereOf = (r: (typeof p.roles)[number]) => (r.scopeType === "batch" ? `batch:${r.batchId}:${r.departmentId ?? ""}` : r.scopeType === "department" ? `dept:${r.departmentId}` : "uni");
  const roleValue = (r: (typeof p.roles)[number]) => (r.customRoleId ? `custom:${r.customRoleId}` : r.role);

  return (
    <>
      <Morph name={morphName("staff", p.id)}>
        <PageHeader
          title={p.name}
          crumbs={[{ label: "People" }, { label: "Staff", href: `${base}/users/staff` }, { label: p.name }]}
          status={<Badge tone={account.tone}>{account.label}</Badge>}
          facts={[p.email, p.phone, [...new Set(p.roles.map((r) => r.label))].join(", "), p.lastActive ? `Last active ${formatRelative(p.lastActive, { timeZone: tz, now })}` : "Not active here yet"]}
          actions={
            <>
              {p.invited && isAdmin && (
                <ActionForm action={resendStaffInviteAction}>
                  <input type="hidden" name="uni" value={uni} />
                  <input type="hidden" name="userId" value={p.id} />
                  <SubmitButton variant="secondary" pendingText="Sending…">
                    Resend invite
                  </SubmitButton>
                </ActionForm>
              )}
              {!p.invited && isAdmin && p.id !== actor.userId && (
                <ActionForm action={staffPasswordResetAction} confirm={`Send ${p.name} an email with a link to set a new password?`}>
                  <input type="hidden" name="uni" value={uni} />
                  <input type="hidden" name="userId" value={p.id} />
                  <SubmitButton variant="secondary" icon="key" pendingText="Sending…">
                    Send password reset
                  </SubmitButton>
                </ActionForm>
              )}
            </>
          }
        />
      </Morph>

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-8">
          <Section title="Roles" description="What they can do here, and where.">
            <Card className="p-0!">
              <ul className="divide-y divide-line">
                {p.roles.map((r) => {
                  const editable = manageable.includes(r);
                  const ended = r.endsAt && r.endsAt <= now;
                  return (
                    <li key={r.assignmentId} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5">
                      <div className="min-w-0 flex-1">
                        <div className="font-medium text-ink">{r.label}</div>
                        <div className="text-meta text-muted">
                          {r.scope}
                          {r.endsAt && (ended ? " · Access ended" : ` · Until ${formatDate(r.endsAt, { timeZone: tz })}`)}
                        </div>
                      </div>
                      {editable && (
                        <div className="flex flex-wrap gap-1">
                          <SheetLink sheet="change-role" params={{ role: r.assignmentId }} className={actionClass("Change role")}>
                            <ButtonLabel>Change role</ButtonLabel>
                          </SheetLink>
                          {(r.role === "visiting_faculty" || r.endsAt) && (
                            <SheetLink sheet="role-end" params={{ role: r.assignmentId }} className={actionClass("Change end date")}>
                              <ButtonLabel icon="extend">{r.endsAt ? "Change end date" : "Set end date"}</ButtonLabel>
                            </SheetLink>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </Card>
          </Section>

          <Section title="Batches they teach" description={batches.length ? undefined : "None yet. A teacher is put on a batch from the batch's page."}>
            {batches.length > 0 && (
              <Card className="p-0!">
                <ul className="divide-y divide-line">
                  {batches.map((b) => (
                    <li key={b.batchId} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                      <span className="min-w-0 truncate">
                        <span className="font-medium">{b.course}</span> <span className="text-muted">· {b.name}</span>
                      </span>
                      <ActionLink href={`${base}/products/batches/${b.batchId}`}>Open batch</ActionLink>
                    </li>
                  ))}
                </ul>
                <div className="border-t border-line px-5 py-3">
                  <ActionLink href={`${base}/live/timetable?teacher=${p.id}`} icon="view">
                    See their timetable
                  </ActionLink>
                </div>
              </Card>
            )}
          </Section>

          {activity && (
            <Section title="Recent activity" description={activity.length ? "Their latest changes here, from the activity log." : "Nothing recorded here yet."}>
              {activity.length > 0 && (
                <Card className="p-0!">
                  <ol className="divide-y divide-line">
                    {activity.map((a) => (
                      <li key={a.id} className="grid grid-cols-[120px_minmax(0,1fr)] gap-x-4 px-5 py-3 text-body">
                        <time dateTime={a.at.toISOString()} className="text-muted" title={formatDate(a.at, { timeZone: tz })}>
                          {formatRelative(a.at, { timeZone: tz, now })}
                        </time>
                        <span className="min-w-0 truncate">{words(a.action)}</span>
                      </li>
                    ))}
                  </ol>
                  <div className="border-t border-line px-5 py-3">
                    <ActionLink href={`${base}/insights/activity?person=${p.id}`}>See all in the activity log</ActionLink>
                  </div>
                </Card>
              )}
            </Section>
          )}
        </div>

        <aside className="space-y-6">
          <Card>
            <CardTitle>Facts</CardTitle>
            <KeyValue
              items={[
                { label: "Email", value: p.email },
                { label: "Mobile", value: p.phone ?? "Not given" },
                { label: "Batches taught", value: String(p.batches) },
                { label: "Account", value: p.invited ? "Invited, no password yet" : "Signs in" },
              ]}
            />
            <p className="mt-4 text-meta text-muted">Their email and mobile belong to their Zinny account, which they may use at other institutes too, so they change them in their own profile.</p>
          </Card>
          {canRemove && (
            <Card>
              <CardTitle>{kept.length ? "Remove from your department" : "Remove from the institute"}</CardTitle>
              <p className="mb-3 text-body text-muted">
                {kept.length
                  ? `Takes back their ${[...new Set(mayTakeBack.map((r) => r.label))].join(" and ")} roles in your department. ${kept.join(", ")} ${kept.length === 1 ? "stays" : "stay"}: only an Institute Admin can take ${kept.length === 1 ? "it" : "them"} back.`
                  : "Takes back every staff role here. Their account and anything they did stay."}
              </p>
              <ActionForm
                action={removeStaffAction}
                confirm={kept.length ? `Take back ${p.name}'s roles in your department? ${kept.join(", ")} ${kept.length === 1 ? "stays" : "stay"}.` : `Remove ${p.name} from ${university.name}? They lose every staff role here at once.`}
              >
                <input type="hidden" name="uni" value={uni} />
                <input type="hidden" name="userId" value={p.id} />
                <SubmitButton variant="danger" pendingText="Removing…">
                  {kept.length ? "Remove from your department" : "Remove from the institute"}
                </SubmitButton>
              </ActionForm>
            </Card>
          )}
        </aside>
      </div>

      {changing && sheet === "change-role" && (
        <Sheet id="change-role" params={["role"]} title={`Change ${changing.label}`} size="simple" description="The new role is given and this one taken back in one step, so they always keep a role here.">
          <SheetForm action={changeRoleAction} submitLabel="Change role" pendingText="Changing…">
            <input type="hidden" name="uni" value={uni} />
            <input type="hidden" name="assignmentId" value={changing.assignmentId} />
            <input type="hidden" name="whereWas" value={whereOf(changing)} />
            <Field label="New role">
              <Select name="role" defaultValue={roleValue(changing)}>
                {choices.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
                {custom.map((c) => (
                  <option key={c.id} value={`custom:${c.id}`}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Where" hint="Starts where the role applies now. Pick another place only to move or widen it: admin and office roles cover the whole institute, Heads of Department and department roles one department, faculty a department or one batch.">
              <Select name="where" defaultValue={whereOf(changing)}>
                {changing.scopeType === "batch" && <option value={whereOf(changing)}>Only {changing.scope}</option>}
                {myDepts.map((d) => (
                  <option key={d.id} value={`dept:${d.id}`}>
                    {d.name}
                  </option>
                ))}
                {isAdmin && <option value="uni">Whole institute</option>}
              </Select>
            </Field>
            <Field label="Access ends" hint="Needed for visiting faculty.">
              <DateField name="endsAt" />
            </Field>
          </SheetForm>
        </Sheet>
      )}
      {changing && sheet === "role-end" && (
        <Sheet id="role-end" params={["role"]} title="When their access ends" size="simple" description={`${changing.label} · ${changing.scope}. Their access stops after this day.`}>
          <SheetForm action={setRoleEndAction} submitLabel="Save end date">
            <input type="hidden" name="uni" value={uni} />
            <input type="hidden" name="assignmentId" value={changing.assignmentId} />
            <Field label="Last day of access" hint={changing.role === "visiting_faculty" ? "Visiting faculty always have one." : "Leave it empty to keep the role until someone removes it."}>
              <DateField name="endsAt" defaultValue={changing.endsAt ? new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(changing.endsAt) : ""} required={changing.role === "visiting_faculty"} />
            </Field>
          </SheetForm>
        </Sheet>
      )}
    </>
  );
}
