"use client";

import { useState } from "react";
import { Combobox, Highlight } from "@/components/combobox";
import { DateRangeFilter } from "@/components/date-range-filter";
import type { RangeKey } from "@/components/date-range";
import { DayTimePicker } from "@/components/day-picker";
import { ActionForm, SubmitButton, type FormAction } from "@/components/forms";
import { DateField, DateTimeField, Field, Input, Select, Textarea, TimeField, type ButtonVariant } from "@/components/ui";

/*
 * The parts of the kit page that need the browser: forms that submit (to a function here,
 * never to the server), the dropdowns and pickers, and the search box.
 */

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const saved: FormAction = async () => {
  await wait(900);
  return { ok: "Saved. This is how a success reads.", at: Date.now() };
};

const refused: FormAction = async () => {
  await wait(600);
  return { error: "The end date is before the start date. Pick an end date on or after 7 Dec 2026.", at: Date.now() };
};

/** Shows the pending state for a moment, then nothing: for the grid of buttons. */
const pause: FormAction = async () => {
  await wait(1500);
  return null;
};

const VARIANTS: ButtonVariant[] = ["primary", "secondary", "quiet", "ghost", "danger", "dangerSolid", "gold", "onDark"];

/** Each variant's submit button with an ordinary label and with Delete, which turns red. */
export function SubmitButtons() {
  return (
    <div className="grid gap-3">
      {VARIANTS.map((v) => (
        <div key={v} className={v === "onDark" ? "on-dark flex flex-wrap items-center gap-3 rounded-control bg-brand-deep p-3" : "flex flex-wrap items-center gap-3"}>
          <span className={v === "onDark" ? "w-24 text-meta text-canvas" : "w-24 text-meta text-muted"}>{v}</span>
          <ActionForm action={pause} resetOnSuccess={false} className="contents">
            <SubmitButton variant={v} pendingText="Saving…">
              Save changes
            </SubmitButton>
          </ActionForm>
          <ActionForm action={pause} resetOnSuccess={false} className="contents">
            <SubmitButton variant={v} size="sm" pendingText="Deleting…">
              Delete batch
            </SubmitButton>
          </ActionForm>
          <ActionForm action={pause} resetOnSuccess={false} className="contents">
            <SubmitButton variant={v} size="sm" pendingText="Removing…">
              Remove student
            </SubmitButton>
          </ActionForm>
        </div>
      ))}
    </div>
  );
}

/** A form that succeeds and one that comes back with an error, to see both messages. */
export function FormResults() {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <ActionForm action={saved} resetOnSuccess={false}>
        <Field label="Batch name" hint="Students see this name on their timetable.">
          <Input name="name" defaultValue="Weekday morning" />
        </Field>
        <div className="mt-4">
          <SubmitButton pendingText="Saving…">Save batch</SubmitButton>
        </div>
      </ActionForm>
      <ActionForm action={refused} resetOnSuccess={false}>
        <Field label="Ends on">
          <DateField name="end" defaultValue="2026-12-01" />
        </Field>
        <div className="mt-4">
          <SubmitButton variant="secondary" pendingText="Checking…">
            Check dates
          </SubmitButton>
        </div>
      </ActionForm>
    </div>
  );
}

const SUBJECTS = ["Accountancy", "Biology", "Business studies", "Chemistry", "Computer science", "Economics", "English", "Geography", "History", "Mathematics", "Physics", "Political science"];

/** Every field in its states: empty, filled, focused, disabled and in error. */
export function Fields() {
  const [from, setFrom] = useState("2026-12-07");
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      <Field label="Text" hint="A hint under the field.">
        <Input name="text" placeholder="Name, email or phone" />
      </Field>
      <Field label="Filled">
        <Input name="filled" defaultValue="Asha Admin" />
      </Field>
      <Field label="Focused (shown)">
        <Input name="focused" defaultValue="The brand ring" className="border-brand ring-3 ring-brand/15" />
      </Field>
      <Field label="Disabled">
        <Input name="disabled" defaultValue="Can't change this" disabled />
      </Field>
      <Field label="In error" error="Enter a mobile number with 10 digits, like 98200 11041.">
        <Input name="error" defaultValue="98200" aria-invalid />
      </Field>
      <Field label="Number">
        <Input name="number" inputMode="numeric" defaultValue="30" className="tabular-nums" />
      </Field>
      <Field label="Select">
        <Select name="mode" defaultValue="hybrid">
          <option value="online">Online</option>
          <option value="hybrid">Hybrid</option>
          <option value="classroom">In the classroom</option>
        </Select>
      </Field>
      <Field label="Select with a prompt">
        <Select name="pick" defaultValue="">
          <option value="" disabled>
            Pick a subject
          </option>
          {SUBJECTS.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </Select>
      </Field>
      <Field label="Select, disabled">
        <Select name="locked" disabled defaultValue="a">
          <option value="a">Locked by Zinny</option>
        </Select>
      </Field>
      <Field label="Date" hint='Shows "7 Dec 2026", posts 2026-12-07.'>
        <DateField name="date" value={from} onChange={(e) => setFrom(e.target.value)} />
      </Field>
      <Field label="Date, empty">
        <DateField name="date2" />
      </Field>
      <Field label="Date, disabled">
        <DateField name="date3" defaultValue="2026-12-24" disabled />
      </Field>
      <Field label="Time" hint='Shows "9:30 am", posts 09:30.'>
        <TimeField name="time" defaultValue="09:30" />
      </Field>
      <Field label="Time, on the hour">
        <TimeField name="time2" defaultValue="14:00" />
      </Field>
      <Field label="Date and time">
        <DateTimeField name="at" defaultValue="2026-12-07T18:30" />
      </Field>
      <div className="sm:col-span-2 xl:col-span-3">
        <Field label="Long text">
          <Textarea name="about" defaultValue="Weekday batches meet Monday to Friday. The weekend batch meets on Saturday and Sunday mornings." />
        </Field>
      </div>
      <div className="sm:col-span-2 xl:col-span-3">
        <DayTimePicker days={[1, 3, 5]} start="09:00" end="11:00" />
      </div>
      <fieldset className="flex flex-wrap gap-x-6 gap-y-2 sm:col-span-2 xl:col-span-3">
        <legend className="mb-1.5 text-meta font-medium">Checkboxes and radios</legend>
        <label className="flex items-center gap-2 text-body">
          <input type="checkbox" defaultChecked className="size-4 accent-brand" /> Faculty approve each enrolment
        </label>
        <label className="flex items-center gap-2 text-body">
          <input type="checkbox" className="size-4 accent-brand" /> Send a reminder the day before
        </label>
        <label className="flex items-center gap-2 text-body">
          <input type="radio" name="r" defaultChecked className="size-4 accent-brand" /> Whole rupees
        </label>
        <label className="flex items-center gap-2 text-body">
          <input type="radio" name="r" className="size-4 accent-brand" /> With paise
        </label>
      </fieldset>
    </div>
  );
}

type Person = { id: string; name: string; role: string };
const PEOPLE: Person[] = [
  { id: "1", name: "Asha Admin", role: "Institute Admin" },
  { id: "2", name: "Farah Faculty", role: "Permanent Faculty" },
  { id: "3", name: "Hema Head", role: "Head of Department" },
  { id: "4", name: "Kabir Mehta", role: "Student" },
  { id: "5", name: "Riya Sharma", role: "Student" },
];

function parts(text: string, q: string) {
  const at = text.toLowerCase().indexOf(q.toLowerCase());
  if (at < 0 || !q) return [{ text, hit: false }];
  return [
    { text: text.slice(0, at), hit: false },
    { text: text.slice(at, at + q.length), hit: true },
    { text: text.slice(at + q.length), hit: false },
  ].filter((p) => p.text);
}

/** The search box with a live list (type "a"). */
export function Search() {
  const [chosen, setChosen] = useState<string | null>(null);
  return (
    <div className="max-w-md">
      <Combobox<Person>
        label="Find a person"
        placeholder="Search people… try “a”"
        search={async (q) => {
          await wait(150);
          return PEOPLE.filter((p) => p.name.toLowerCase().includes(q.toLowerCase()));
        }}
        itemKey={(p) => p.id}
        renderItem={(p, q) => (
          <span className="flex items-center justify-between gap-3 text-body">
            <span>
              <Highlight parts={parts(p.name, q)} />
            </span>
            <span className="text-meta text-muted">{p.role}</span>
          </span>
        )}
        onChoose={(p) => setChosen(p.name)}
        hotkey="/"
      />
      <p className="mt-2 text-meta text-muted">{chosen ? `Chose ${chosen}.` : "Nothing chosen yet."}</p>
    </div>
  );
}

/** The date range filter; presets move the page's address. */
export function Range({ active, today }: { active: { key: RangeKey; from: string; to: string }; today: string }) {
  return <DateRangeFilter basePath="/dev/kit" active={active} today={today} keep={{ section: "range" }} />;
}
