import { ActionForm, SubmitButton, type FormAction } from "@/components/forms";
import { describeConcession } from "@/components/fees/describe";
import { AddPanel, EditRow, StillRow } from "@/components/fees/fold";
import { Field, Input, Select } from "@/components/ui";
import { can, listConcessionTypes, type Actor } from "@/server/core";
import type { SeatFees } from "../fee-dues";
import { inr } from "../money";
import { DueActions, DueBadge, DueLine, PaidDueActions } from "./due-parts";

/**
 * The student page's instalments (v2 fees): each seat's dues with what to do about them,
 * the concessions given, "Give a concession", and "Set up fees" for a seat that has none yet.
 * Shown to people who see Finance; actions for people who manage it.
 */
export type DueFormActions = { pay: FormAction; waive: FormAction; remind: FormAction; setUp: FormAction; give: FormAction; waiveLate: FormAction; undo: FormAction };

/** `seats` from `studentFees`; `back` is the student page, to come back to after an action. */
export async function StudentDues({ uni, actor, seats, today, back, actions }: { uni: string; actor: Actor; seats: SeatFees[]; today: string; back: string; actions: DueFormActions }) {
  if (seats.length === 0) return null;
  const manages = !!actor.universityId && can(actor, "finance.manage", { universityId: actor.universityId });
  const types = manages ? await listConcessionTypes() : [];
  const { pay, waive, remind, setUp, give, waiveLate, undo } = actions;
  return (
    <div className="mt-5 space-y-5 border-t border-line pt-4">
      <h3 className="text-[15px] font-semibold">Instalments</h3>
      {seats.map((seat) => (
        <section key={seat.enrolmentId} className="space-y-2">
          <p className="text-[14px] font-medium">
            {seat.courseTitle}, {seat.batchName}
          </p>
          {seat.dues.length === 0 ? (
            manages ? (
              <ActionForm action={setUp} className="space-y-2">
                <input type="hidden" name="enrolmentId" value={seat.enrolmentId} />
                <p className="text-[14px] text-muted">This seat came before its course had a fee plan, so nothing is owed on it yet.</p>
                <SubmitButton size="sm" variant="secondary" icon="add" pendingText="Setting up…">
                  Set up fees from the plan
                </SubmitButton>
              </ActionForm>
            ) : (
              <p className="text-[14px] text-muted">No instalments set up for this seat yet.</p>
            )
          ) : (
            <ol className="-mx-5 divide-y divide-line border-y border-line">
              {seat.dues.map((d) => {
                const line = (
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <DueLine due={d} />
                    <DueBadge due={d} />
                  </div>
                );
                if (manages && (d.status === "open" || d.status === "paid")) {
                  return (
                    <EditRow
                      key={d.id}
                      itemId={`due-${d.id}`}
                      editLabel="Manage"
                      editIcon="settings"
                      form={
                        d.status === "open" ? (
                          <DueActions due={d} today={today} pay={pay} waive={waive} remind={remind} waiveLate={waiveLate} back={back} />
                        ) : (
                          <PaidDueActions uni={uni} due={d} undo={undo} back={back} />
                        )
                      }
                    >
                      {line}
                    </EditRow>
                  );
                }
                return (
                  <StillRow key={d.id} itemId={`due-${d.id}`} className="px-5 py-2.5">
                    {line}
                  </StillRow>
                );
              })}
            </ol>
          )}
          {seat.concessions.length > 0 && (
            <ul className="space-y-1 text-[13px] text-muted">
              {seat.concessions.map((c) => (
                <li key={c.id}>
                  {c.typeName}: {inr(c.amountPaise)} off{c.kind === "percent" ? ` (${c.value / 100}%)` : ""}, because {c.reason}
                </li>
              ))}
            </ul>
          )}
          {manages && seat.dues.length > 0 && seat.concessionRoomPaise > 0 && types.length > 0 && (
            <AddPanel key={`conc-${seat.concessions.length}`} label="Give a concession" icon="add">
              <ActionForm action={give} resetOnSuccess={false} className="space-y-3">
                <input type="hidden" name="enrolmentId" value={seat.enrolmentId} />
                <Field label="Concession">
                  <Select name="typeId" defaultValue={types[0].id}>
                    {types.map((t) => (
                      <option key={t.id} value={t.id}>
                        {`${t.name}: ${describeConcession(t)}`}
                      </option>
                    ))}
                  </Select>
                </Field>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Take off" hint="A percent, or rupees for a fixed amount. Empty for the usual value.">
                    <Input name="value" inputMode="decimal" />
                  </Field>
                  <Field label="Because">
                    <Input name="reason" required maxLength={300} placeholder="Sister in the same batch" />
                  </Field>
                </div>
                <p className="text-[12px] text-muted">Up to {inr(seat.concessionRoomPaise)} more can come off this seat, before GST. It comes off the last instalments first.</p>
                <SubmitButton size="sm" pendingText="Giving…">
                  Give concession
                </SubmitButton>
              </ActionForm>
            </AddPanel>
          )}
        </section>
      ))}
    </div>
  );
}
