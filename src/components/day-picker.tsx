import { Input } from "./ui";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Day checkboxes (name="day", values 1–7) plus one start and end time. */
export function DayTimePicker({ days = [], start = "", end = "" }: { days?: number[]; start?: string; end?: string }) {
  return (
    <div>
      <span className="mb-1.5 block text-meta font-medium">Days</span>
      <div className="flex flex-wrap gap-1.5">
        {DAYS.map((d, i) => (
          <label key={d} className="cursor-pointer">
            <input type="checkbox" name="day" value={i + 1} defaultChecked={days.includes(i + 1)} className="peer sr-only" />
            <span className="inline-flex h-9 w-11 items-center justify-center rounded-chip border border-control bg-surface text-meta font-medium text-muted transition-colors duration-150 hover:border-muted hover:text-ink peer-checked:border-brand peer-checked:bg-brand-soft peer-checked:text-brand-strong peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand">
              {d}
            </span>
          </label>
        ))}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <label className="block">
          <span className="mb-1.5 block text-meta font-medium">Starts at</span>
          <Input type="time" name="startTime" defaultValue={start} />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-meta font-medium">Ends at</span>
          <Input type="time" name="endTime" defaultValue={end} />
        </label>
      </div>
    </div>
  );
}
