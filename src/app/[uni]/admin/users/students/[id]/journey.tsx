import { cx } from "@/components/ui";
import type { StudentSource } from "@/db/schema";
import type { JourneyStep } from "@/server/core";
import { addDays, formatDate, formatTime } from "@/server/lib/dates";
import { rupees } from "../parts";

/** "28 Nov", with the year when it isn't this one. */
export function shortDay(date: string, today: string) {
  return formatDate(date, { year: date.slice(0, 4) !== today.slice(0, 4) });
}

/** A class to come: "Mon, 7 am" within the week, else "4 Nov 2030, 9 am". */
function classLine(step: JourneyStep, today: string) {
  if (!step.on) return "No class planned yet";
  const time = step.time ? `, ${formatTime(step.time)}` : "";
  if (step.on === today) return `Today${time}`;
  if (step.on > today && step.on <= addDays(today, 6)) return `${formatDate(step.on, { weekday: true }).split(",")[0]}${time}`;
  return `${shortDay(step.on, today)}${time}`;
}

function words(step: JourneyStep, source: StudentSource, today: string): { title: string; line: string } {
  const on = step.on ? shortDay(step.on, today) : "";
  switch (step.key) {
    case "signed_up":
      return { title: source === "staff" || source === "import" ? "Added" : "Signed up", line: on };
    case "paid":
      if (step.state === "done") return { title: step.paise != null ? `Paid ${rupees(step.paise)}` : "Paid", line: on };
      return { title: "Paid", line: step.state === "skipped" ? "Nothing paid in Zinny" : step.state === "now" ? "Not yet" : "" };
    case "placed":
      return { title: "Placed", line: step.state === "done" ? on : step.state === "now" ? "Waiting for a seat" : "" };
    case "first_class":
      return { title: "First class", line: step.state === "done" ? on : step.state === "now" ? classLine(step, today) : step.state === "skipped" ? "Recordings, no classes" : "" };
    case "certificate":
      return { title: "Certificate", line: step.state === "done" ? on : step.state === "now" ? "Not yet" : "" };
  }
}

/**
 * The journey line: white for what is behind them, a bright ring for where they are now, a faint
 * ring for what is ahead. Gold only when the step waits for the institute (a seat to find); a
 * certificate or a class still to come is not waiting for anyone, so it is never gold (6.3).
 */
export function Journey({ steps, source, today }: { steps: JourneyStep[]; source: StudentSource; today: string }) {
  return (
    <ol className="mt-8 grid grid-cols-1 gap-y-4 sm:grid-cols-5 sm:gap-y-0" aria-label="Journey">
      {steps.map((step, i) => {
        const w = words(step, source, today);
        const open = step.state === "ahead" || step.state === "skipped";
        return (
          <li key={step.key} className="relative flex items-start gap-3 sm:block" aria-current={step.state === "now" ? "step" : undefined}>
            {/* The line to the next step. */}
            {i < steps.length - 1 && <span aria-hidden className="absolute left-[18px] top-[9px] hidden h-px w-[calc(100%-18px)] bg-canvas/25 sm:block" />}
            <span
              aria-hidden
              className={cx(
                "relative mt-0.5 block size-[18px] shrink-0 rounded-full sm:mt-0",
                step.state === "done" && "bg-canvas",
                step.state === "now" && (step.key === "placed" ? "bg-gold ring-4 ring-gold/30" : "border-2 border-canvas bg-canvas/25 ring-4 ring-canvas/15"),
                open && "border-2 border-canvas/45",
              )}
            />
            <span className="block sm:mt-4 sm:pr-3">
              <span className={cx("block text-body font-medium", open ? "text-canvas/60" : "text-canvas")}>{w.title}</span>
              {w.line && <span className="block text-meta text-canvas/65">{w.line}</span>}
              <span className="sr-only">{step.state === "done" ? "Done" : step.state === "now" ? "Where they are now" : step.state === "skipped" ? "Did not happen" : "Still to come"}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
