import { SubmitButton } from "@/components/forms";
import type { AdmissionsQueueProps } from "@/contracts/module";
import { listArrivals, placedByPlaceAll } from "../arrivals";
import { placeAction, placeAllAction } from "../actions";
import { ArrivalCard } from "./arrival-card";
import { ListItem } from "./motion";
import { PlaceForm, PlacedNotice, PlacingProvider } from "./place-form";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * People › Admissions › Paid, no seat yet (admissionsQueues.paid, admin redesign 4.5): everyone
 * who paid on the institute's website and has no seat yet, with the batch suggested for each.
 * Place one, or everyone where suggested. Was the Arrivals page.
 */
export async function ArrivalsQueue({ uni, actor, university }: AdmissionsQueueProps) {
  const arrivals = await listArrivals(actor);
  const n = arrivals.length;
  // Only those Place all really places: a payment that isn't the fee is decided one at a time.
  const withSuggestion = arrivals.filter(placedByPlaceAll).length;
  const count = (kind: string) => arrivals.filter((a) => a.reason?.kind === kind).length;
  const facts = [
    count("not_matched") && `${count("not_matched")} bought a course that isn't matched to a batch`,
    count("amount_differs") && `${count("amount_differs")} paid an amount that isn't the fee`,
    count("batch_full") && `${count("batch_full")} found the batch full`,
    count("clash") && `${plural(count("clash"), "has", "have")} a class at the same time`,
    count("batch_closed") + count("already_enrolled") && `${count("batch_closed") + count("already_enrolled")} can't be placed as bought`,
  ].filter(Boolean) as string[];

  return (
    <PlacingProvider placeAction={placeAction} placeAllAction={placeAllAction}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-body text-ink">
              {n === 0 ? "Nobody is waiting for a seat." : `${plural(n, "student", "students")} paid on your website and ${n === 1 ? "is" : "are"} waiting for a seat.`}
            </p>
            {facts.length > 0 && <p className="mt-0.5 text-meta text-muted">{facts.join(" · ")}</p>}
            {n === 0 && <p className="mt-0.5 text-meta text-muted">A student who pays on your website is placed in their batch by Zinny. Anyone it can&apos;t place by itself appears here.</p>}
          </div>
          {withSuggestion > 0 && (
            <PlaceForm all confirm={withSuggestion > 1 ? `Place ${withSuggestion} students in the batches suggested for them?` : undefined}>
              <input type="hidden" name="uni" value={uni} />
              <SubmitButton variant="secondary" icon="check" pendingText="Placing…">
                {withSuggestion === n && n > 1 ? `Place all ${n} where suggested` : `Place ${withSuggestion} where suggested`}
              </SubmitButton>
            </PlaceForm>
          )}
        </div>
        <PlacedNotice />
        {arrivals.map((a) => (
          <ListItem key={a.key} id={a.key}>
            <ArrivalCard uni={uni} arrival={a} timezone={university.timezone} />
          </ListItem>
        ))}
        {n > 0 && <p className="text-meta text-muted">The gold seat is the one this student would take. Placing a student puts the classes on their timetable and tells them.</p>}
      </div>
    </PlacingProvider>
  );
}
