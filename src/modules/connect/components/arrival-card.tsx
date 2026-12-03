import { SubmitButton } from "@/components/forms";
import { Avatar, cx } from "@/components/ui";
import type { FormAction } from "@/components/forms";
import type { Arrival } from "../arrivals";
import { rupees } from "../events";
import { ago } from "../lib/time";
import { BatchPicker } from "./batch-picker";
import { Unfold } from "./motion";
import { PlaceForm } from "./place-form";

/** Seats as dots, with the one this student would take in gold. Large batches fall back to a line. */
function SeatsWithMine({ limit, taken }: { limit: number; taken: number }) {
  const label = `${taken} of ${limit} seats taken. The gold seat is the one this student would take.`;
  if (limit > 60) {
    const pct = (n: number) => `${Math.min(100, (n / limit) * 100)}%`;
    return (
      <div className="flex h-2.5 overflow-hidden rounded-full bg-line" role="img" aria-label={label}>
        <div className="bg-brand" style={{ width: pct(taken) }} />
        <div className="bg-gold" style={{ width: pct(1) }} />
      </div>
    );
  }
  return (
    <div className="flex max-w-[420px] flex-wrap gap-[5px]" role="img" aria-label={label}>
      {Array.from({ length: limit }, (_, i) => (
        <span key={i} className={cx("h-[11px] w-[11px] rounded-[4px]", i < taken ? "bg-brand" : i === taken ? "conn-seat bg-gold" : "border border-[#d9cfb6] bg-transparent")} />
      ))}
    </div>
  );
}

/**
 * One student who paid and has no seat: who they are and what they bought on the left, the
 * suggested batch with its seats on the right. The card is gold only when a person is needed.
 */
export function ArrivalCard({ uni, arrival, timezone, placeAction }: { uni: string; arrival: Arrival; timezone: string; placeAction: FormAction }) {
  const s = arrival.suggestion;
  const hidden = (
    <>
      <input type="hidden" name="uni" value={uni} />
      <input type="hidden" name="key" value={arrival.key} />
    </>
  );
  // The batches this order can go in, without the one already offered.
  const others = arrival.choices.filter((b) => b.id !== s?.id);
  const placeable = arrival.reason?.kind !== "already_enrolled";
  return (
    <article className={cx("rounded-2xl border p-5 sm:p-6", arrival.reason ? "border-gold/50 bg-gold-soft" : "border-line bg-surface")}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-8">
        <div className="min-w-0">
          <div className="flex items-center gap-3.5">
            {/* The ring keeps a gold avatar visible on a gold card. */}
            <span className="shrink-0 rounded-full ring-2 ring-surface">
              <Avatar name={arrival.student.name} size={44} />
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-[17px] font-medium">{arrival.student.name}</h2>
              <p className="text-[14px] text-muted">
                {arrival.paidPaise !== null ? `Paid ${rupees(arrival.paidPaise)} on your website` : "Paid on your website"}
                <span className="tabular"> · {arrival.student.studentNo}</span>
              </p>
            </div>
          </div>
          <p className="mt-4 text-[14px] text-muted">
            Bought <span className="font-medium text-ink">{arrival.bought}</span> · {ago(arrival.paidAt, timezone)}
          </p>
        </div>

        <div className="min-w-0 lg:border-l lg:border-line lg:pl-8">
          {arrival.reason && <p className="mb-4 inline-block rounded-xl bg-gold/20 px-3.5 py-2 text-[14px] text-gold-strong">{arrival.reason.text}</p>}
          {s ? (
            <>
              <h3 className="text-[16px] font-medium">
                {s.course}, {s.name}
              </h3>
              <p className="mt-0.5 mb-3 text-[14px] text-muted">
                {s.timings} · <span className="tabular">{s.taken} of {s.seatLimit}</span> seats taken
              </p>
              <SeatsWithMine limit={s.seatLimit} taken={s.taken} />
            </>
          ) : (
            placeable && others.some((b) => !b.blocked) && <p className="text-[14px] text-muted">Choose the batch this student joins.</p>
          )}
          {placeable && s && (
            <div className="mt-5 flex flex-wrap items-center gap-x-2 gap-y-3">
              <PlaceForm action={placeAction} className="contents">
                {hidden}
                <input type="hidden" name="batchId" value={s.id} />
                <SubmitButton icon="check" pendingText="Placing…">{`Place in ${s.name}`}</SubmitButton>
              </PlaceForm>
              {others.length > 0 && (
                <Unfold label="Choose another batch" icon="move" closeLabel="Close the list">
                  <BatchPicker uni={uni} arrivalKey={arrival.key} batches={others} action={placeAction} />
                </Unfold>
              )}
            </div>
          )}
          {/* Nothing is suggested, so the choice is the whole job: the list is simply there. */}
          {placeable && !s && (others.length > 0 ? <BatchPicker uni={uni} arrivalKey={arrival.key} batches={others} action={placeAction} /> : <p className="text-[14px] text-muted">There is no running batch to place them in yet. Add a batch first.</p>)}
        </div>
      </div>
    </article>
  );
}
