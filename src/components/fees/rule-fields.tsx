import type { LateFees, Limits, Reminders } from "@/server/core";
import { Field, Input } from "../ui";
import { PickOne, ToggleGroup } from "./fold";

/** Paise as rupees for an input: 50000 → "500", 12550 → "125.5". */
const rupeesText = (paise: number) => String(paise / 100);
/** Basis points as a percent for an input: 1250 → "12.5". */
const percentText = (bp: number) => String(bp / 100);

function Check({ name, checked, label, hint }: { name: string; checked: boolean; label: string; hint?: string }) {
  return (
    <label className="flex items-start gap-2.5 text-[14px]">
      <input type="checkbox" name={name} defaultChecked={checked} className="mt-1 h-4 w-4 accent-[#0b5e4c]" />
      <span>
        <span className="font-medium">{label}</span>
        {hint && <span className="block text-[13px] text-muted">{hint}</span>}
      </span>
    </label>
  );
}

/** When reminders go out for an instalment. Read by `remindersFrom`. */
export function ReminderFields({ value }: { value: Reminders }) {
  return (
    <ToggleGroup name="remindersOn" defaultOn={value.on} label="Send fee reminders" hint="One reminder per instalment on each day below, until it is paid.">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Days before the due date" hint="Up to five, with commas between, such as 7, 3, 1. Empty for none.">
          <Input name="daysBefore" defaultValue={value.daysBefore.join(", ")} />
        </Field>
      </div>
      <Check name="onDueDate" checked={value.onDueDate} label="Remind on the due date" />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Overdue: remind every (days)" hint="0 for none after the due date">
          <Input name="everyDaysAfter" inputMode="numeric" defaultValue={value.everyDaysAfter} />
        </Field>
        <Field label="Overdue reminders, at most">
          <Input name="maxAfter" inputMode="numeric" defaultValue={value.maxAfter} />
        </Field>
      </div>
    </ToggleGroup>
  );
}

/** What an instalment costs once it is late. Read by `lateFeesFrom`. */
export function LateFeeFields({ value }: { value: LateFees }) {
  return (
    <ToggleGroup name="lateFeesOn" defaultOn={value.on} label="Charge late fees" hint="Added to an instalment that is still unpaid after the days of grace. Staff can waive one with a reason.">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Days of grace" hint="After the due date, before the first late fee">
          <Input name="graceDays" inputMode="numeric" defaultValue={value.graceDays} />
        </Field>
      </div>
      <PickOne
        name="kind"
        defaultValue={value.kind}
        options={[
          {
            value: "flat",
            label: "A fixed amount",
            fields: (
              <div className="grid gap-4 pt-1 sm:grid-cols-2">
                <Field label="Late fee (₹)">
                  <Input name="flatRupees" inputMode="decimal" defaultValue={rupeesText(value.flatPaise)} />
                </Field>
              </div>
            ),
          },
          {
            value: "percent",
            label: "A percent of what is overdue",
            fields: (
              <div className="grid gap-4 pt-1 sm:grid-cols-2">
                <Field label="Late fee (%)" hint="Of the instalment's unpaid amount">
                  <Input name="percent" inputMode="decimal" defaultValue={percentText(value.percentBp)} />
                </Field>
              </div>
            ),
          },
        ]}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Charge again every (days)" hint="0 charges it once">
          <Input name="repeatDays" inputMode="numeric" defaultValue={value.repeatDays} />
        </Field>
        <Field label="Most late fee on one instalment (₹)" hint="Empty for no limit">
          <Input name="capRupees" inputMode="decimal" defaultValue={value.capPaise == null ? "" : rupeesText(value.capPaise)} />
        </Field>
      </div>
    </ToggleGroup>
  );
}

/** Zinny's guardrails for plans and concessions. Read by `limitsFrom`. */
export function LimitFields({ value }: { value: Limits }) {
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <Field label="Most instalments in a plan">
        <Input name="maxInstalments" inputMode="numeric" defaultValue={value.maxInstalments} />
      </Field>
      <Field label="Smallest instalment (₹)" hint="0 for no smallest">
        <Input name="minInstalmentRupees" inputMode="decimal" defaultValue={rupeesText(value.minInstalmentPaise)} />
      </Field>
      <Field label="Most a concession takes off (%)" hint="Of the fee; 100 lets it waive all of it">
        <Input name="maxConcessionPercent" inputMode="decimal" defaultValue={percentText(value.maxConcessionBp)} />
      </Field>
    </div>
  );
}

export { Check as RuleCheck };
