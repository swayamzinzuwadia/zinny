import type { ReactNode } from "react";
import { ActionForm, SubmitButton } from "@/components/forms";
import { describeConcession, describeLateFees, describeLimits, describeParts, describeReminders } from "@/components/fees/describe";
import { AddPanel, EditRow, PickOne } from "@/components/fees/fold";
import { PartsEditor } from "@/components/fees/parts-editor";
import { LateFeeFields, LimitFields, ReminderFields, RuleCheck } from "@/components/fees/rule-fields";
import { ActionLink, Badge, ButtonLabel, Card, CardTitle, Field, Input, PageHeader, Select, buttonClass } from "@/components/ui";
import { platformContext } from "@/server/context";
import { canManageFeeRules, listConcessionTypes, listFeeRuleInstitutes, listFeeTemplates, readFeeDefaults, type ConcessionType, type FeeTemplate } from "@/server/core";
import { NoAccess } from "@/modules/zinny-team-panel/components/bits";
import { formatDateTime } from "@/modules/zinny-team-panel/lib/format";
import {
  addConcessionAction,
  addTemplateAction,
  archiveConcessionAction,
  archiveTemplateAction,
  moveItemAction,
  saveInstitutesMayAction,
  saveLateFeesAction,
  saveLimitsAction,
  saveRemindersAction,
  updateConcessionAction,
  updateTemplateAction,
} from "./actions";

export const metadata = { title: "Fees" };
export const dynamic = "force-dynamic";

export default async function FeesPage() {
  const actor = await platformContext();
  if (!canManageFeeRules(actor)) return <NoAccess section="Fees" who="The Super Admin and Zinny's Finance team" />;
  const [rules, templates, concessions, institutes] = await Promise.all([
    readFeeDefaults(),
    listFeeTemplates({ includeArchived: true }),
    listConcessionTypes({ includeArchived: true }),
    listFeeRuleInstitutes(actor),
  ]);
  const liveTemplates = templates.filter((t) => !t.archived);
  const liveConcessions = concessions.filter((c) => !c.archived);
  const ownRules = institutes.filter((u) => u.own.reminders || u.own.lateFees || u.own.limits);

  return (
    <>
      <PageHeader
        title="Fees"
        subtitle="The rules every institute's student fees follow: reminders, late fees, limits, and the instalment templates and concessions institutes choose from. A change applies at once to every institute that follows Zinny's default."
      />
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[1.25fr_1fr]">
        <div className="min-w-0 space-y-4">
          <GroupCard title="Reminders" now={describeReminders(rules.reminders)}>
            <ActionForm action={saveRemindersAction} resetOnSuccess={false} className="space-y-4">
              <ReminderFields value={rules.reminders} />
              <SubmitButton pendingText="Saving…">Save reminders</SubmitButton>
            </ActionForm>
          </GroupCard>

          <GroupCard title="Late fees" now={describeLateFees(rules.lateFees)}>
            <ActionForm action={saveLateFeesAction} resetOnSuccess={false} className="space-y-4">
              <LateFeeFields value={rules.lateFees} />
              <SubmitButton pendingText="Saving…">Save late fees</SubmitButton>
            </ActionForm>
          </GroupCard>

          <GroupCard title="Limits" now={describeLimits(rules.limits)}>
            <ActionForm action={saveLimitsAction} resetOnSuccess={false} className="space-y-4">
              <LimitFields value={rules.limits} />
              <p className="text-[13px] text-muted">Plans and concessions that already exist keep their amounts. Only Zinny sets limits; you can give one institute its own.</p>
              <SubmitButton pendingText="Saving…">Save limits</SubmitButton>
            </ActionForm>
          </GroupCard>

          <GroupCard title="What institutes may change" now="Their own values for the groups ticked here, in Finance, Fee rules">
            <ActionForm action={saveInstitutesMayAction} resetOnSuccess={false} className="space-y-4">
              <RuleCheck name="mayReminders" checked={rules.institutesMay.reminders} label="Institutes may set their own reminders" />
              <RuleCheck name="mayLateFees" checked={rules.institutesMay.lateFees} label="Institutes may set their own late fees" />
              <p className="text-[13px] text-muted">
                Untick one and institutes that set their own follow Zinny&apos;s default again; what they set is kept for if you tick it later. Values you set for
                one institute on its fee rules page always count, and that institute can&apos;t change them.
              </p>
              <SubmitButton pendingText="Saving…">Save what institutes may change</SubmitButton>
            </ActionForm>
          </GroupCard>
          <p className="px-1 text-[13px] text-muted">{rules.updatedAt ? `Zinny's rules last changed ${formatDateTime(rules.updatedAt)}.` : "Zinny's rules haven't been set yet: nothing is sent or charged."}</p>
        </div>

        <div className="min-w-0 space-y-4">
          <Card>
            <CardTitle hint={`${liveTemplates.length} in use`}>Instalment templates</CardTitle>
            <p className="mb-3 text-[14px] text-muted">Institutes start a fee plan from one of these, then adjust it within the limits.</p>
            <ol className="-mx-5 divide-y divide-line border-y border-line">
              {liveTemplates.map((t, i) => (
                <EditRow
                  key={t.id}
                  itemId={t.id}
                  form={<TemplateForm template={t} />}
                  actions={<MoveAndArchive list="templates" id={t.id} first={i === 0} last={i === liveTemplates.length - 1} archive={archiveTemplateAction} />}
                >
                  <div className="font-medium">{t.name}</div>
                  <div className="text-[13px] text-muted">{describeParts(t.parts)}</div>
                </EditRow>
              ))}
            </ol>
            <div className="mt-4 space-y-3">
              <AddPanel key={`add-${templates.length}`} label="Add template">
                <TemplateForm />
              </AddPanel>
              <Archived items={templates.filter((t) => t.archived)} what="templates" action={archiveTemplateAction} describe={(t) => describeParts((t as FeeTemplate).parts)} />
            </div>
          </Card>

          <Card>
            <CardTitle hint={`${liveConcessions.length} in use`}>Concession types</CardTitle>
            <p className="mb-3 text-[14px] text-muted">What institutes may take off a student&apos;s fee, and how much at most. Staff give one with a reason.</p>
            <ol className="-mx-5 divide-y divide-line border-y border-line">
              {liveConcessions.map((c, i) => (
                <EditRow
                  key={c.id}
                  itemId={c.id}
                  form={<ConcessionForm concession={c} />}
                  actions={<MoveAndArchive list="concessions" id={c.id} first={i === 0} last={i === liveConcessions.length - 1} archive={archiveConcessionAction} />}
                >
                  <div className="font-medium">{c.name}</div>
                  <div className="text-[13px] text-muted">{describeConcession(c)}</div>
                </EditRow>
              ))}
            </ol>
            <div className="mt-4 space-y-3">
              <AddPanel key={`add-${concessions.length}`} label="Add concession type">
                <ConcessionForm />
              </AddPanel>
              <Archived items={concessions.filter((c) => c.archived)} what="concession types" action={archiveConcessionAction} describe={(c) => describeConcession(c as ConcessionType)} />
            </div>
          </Card>

          <Card id="institutes" className="scroll-mt-24">
            <CardTitle hint={ownRules.length ? `${ownRules.length} with their own` : "All follow Zinny"}>An institute&apos;s own rules</CardTitle>
            {ownRules.length > 0 && (
              <ul className="-mx-5 mb-4 divide-y divide-line border-y border-line">
                {ownRules.map((u) => (
                  <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5">
                    <span className="min-w-0">
                      <span className="block font-medium">{u.name}</span>
                      <span className="flex flex-wrap gap-1.5 pt-1">
                        {u.own.reminders && <Badge>Reminders</Badge>}
                        {u.own.lateFees && <Badge>Late fees</Badge>}
                        {u.own.limits && <Badge>Limits</Badge>}
                      </span>
                    </span>
                    <ActionLink href={`/platform/fees/institutes/${u.id}`}>Open</ActionLink>
                  </li>
                ))}
              </ul>
            )}
            <form action="/platform/fees/institutes" className="flex flex-wrap items-end gap-2">
              <div className="min-w-0 flex-1">
                <Field label="Set an institute's own rules">
                  <Select name="id" defaultValue="" required>
                    <option value="" disabled>
                      Choose an institute
                    </option>
                    {institutes.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <button type="submit" className={buttonClass("secondary")}>
                <ButtonLabel>Open its fee rules</ButtonLabel>
              </button>
            </form>
          </Card>
        </div>
      </div>
    </>
  );
}

function GroupCard({ title, now, children }: { title: string; now: string; children: ReactNode }) {
  return (
    <Card className="p-6">
      <h2 className="text-[16px] font-medium">{title}</h2>
      <p className="mb-4 mt-0.5 text-[13px] text-muted">Now: {now}</p>
      {children}
    </Card>
  );
}

function TemplateForm({ template }: { template?: FeeTemplate }) {
  return (
    <ActionForm action={template ? updateTemplateAction : addTemplateAction} resetOnSuccess={false} className="space-y-4">
      {template && <input type="hidden" name="id" value={template.id} />}
      <Field label="Name" hint="As institutes see it, such as Three parts">
        <Input name="name" defaultValue={template?.name ?? ""} required maxLength={60} />
      </Field>
      <PartsEditor initial={(template?.parts ?? []).map((p) => ({ percent: p.shareBp / 100, afterDays: p.afterDays }))} />
      <SubmitButton pendingText="Saving…">{template ? "Save template" : "Add template"}</SubmitButton>
    </ActionForm>
  );
}

function ConcessionForm({ concession }: { concession?: ConcessionType }) {
  const shown = (v: number | undefined, kind: "percent" | "flat") => (v === undefined ? "" : kind === "percent" ? String(v / 100) : String(v / 100));
  const kind = concession?.kind ?? "percent";
  const values = (k: "percent" | "flat") => (
    <div className="grid gap-4 pt-1 sm:grid-cols-2">
      <Field label={k === "percent" ? "Usually (%)" : "Usually (₹)"} hint="What staff see first">
        <Input name={`defaultValue-${k}`} inputMode="decimal" defaultValue={kind === k ? shown(concession?.defaultValue, k) : ""} />
      </Field>
      <Field label={k === "percent" ? "At most (%)" : "At most (₹)"}>
        <Input name={`maxValue-${k}`} inputMode="decimal" defaultValue={kind === k ? shown(concession?.maxValue, k) : ""} />
      </Field>
    </div>
  );
  return (
    <ActionForm action={concession ? updateConcessionAction : addConcessionAction} resetOnSuccess={false} className="space-y-4">
      {concession && <input type="hidden" name="id" value={concession.id} />}
      <Field label="Name" hint="Such as Sibling or Merit scholarship">
        <Input name="name" defaultValue={concession?.name ?? ""} required maxLength={60} />
      </Field>
      <PickOne
        name="kind"
        defaultValue={kind}
        options={[
          { value: "percent", label: "A percent of the fee", fields: values("percent") },
          { value: "flat", label: "A fixed amount", fields: values("flat") },
        ]}
      />
      <SubmitButton pendingText="Saving…">{concession ? "Save concession type" : "Add concession type"}</SubmitButton>
    </ActionForm>
  );
}

type Action = (prev: import("@/components/forms").ActionState, d: FormData) => Promise<import("@/components/forms").ActionState>;

function MoveAndArchive({ list, id, first, last, archive }: { list: "templates" | "concessions"; id: string; first: boolean; last: boolean; archive: Action }) {
  const move = (direction: "up" | "down") => (
    <ActionForm action={moveItemAction}>
      <input type="hidden" name="list" value={list} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="direction" value={direction} />
      <SubmitButton variant="quiet" size="sm" pendingText="Moving…">
        {direction === "up" ? "Move up" : "Move down"}
      </SubmitButton>
    </ActionForm>
  );
  return (
    <>
      {!first && move("up")}
      {!last && move("down")}
      <ActionForm action={archive}>
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="archive" value="1" />
        <SubmitButton variant="quiet" size="sm" pendingText="Archiving…">
          Archive
        </SubmitButton>
      </ActionForm>
    </>
  );
}

function Archived({ items, what, action, describe }: { items: (FeeTemplate | ConcessionType)[]; what: string; action: Action; describe: (x: FeeTemplate | ConcessionType) => string }) {
  if (items.length === 0) return null;
  return (
    <AddPanel label={`Show archived ${what} (${items.length})`}>
      <ul className="divide-y divide-line">
        {items.map((x) => (
          <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
            <span className="min-w-0">
              <span className="block font-medium">{x.name}</span>
              <span className="block text-[13px] text-muted">{describe(x)}</span>
            </span>
            <ActionForm action={action}>
              <input type="hidden" name="id" value={x.id} />
              <input type="hidden" name="archive" value="0" />
              <SubmitButton variant="quiet" size="sm" pendingText="Restoring…">
                Restore
              </SubmitButton>
            </ActionForm>
          </li>
        ))}
      </ul>
    </AddPanel>
  );
}
