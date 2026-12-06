import { notFound } from "next/navigation";
import { SubmitButton } from "@/components/forms";
import { ButtonLabel, buttonClass } from "@/components/ui";
import { reach } from "@/server/authz/engine";
import { spaceContext } from "@/server/context";
import { todayIn } from "@/server/lib/dates";
import { listArrivals, placedByPlaceAll } from "@/modules/connect/arrivals";
import { ArrivalCard } from "@/modules/connect/components/arrival-card";
import { Board, BoardFacts } from "@/modules/connect/components/board";
import { ListItem } from "@/modules/connect/components/motion";
import {
  PlaceForm,
  PlacedNotice,
  PlacingProvider,
} from "@/modules/connect/components/place-form";
import { longDay } from "@/modules/connect/lib/time";
import { placeAction, placeAllAction } from "./actions";

export const metadata = { title: "Arrivals" };

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/** Everyone who paid on the institute's website and has no seat yet. */
export default async function ArrivalsPage({
  params,
}: {
  params: Promise<{ uni: string }>;
}) {
  const { uni } = await params;
  const { actor, university } = await spaceContext(uni);
  const r = reach(actor, "user.admit", university.id);
  if (!r.all && r.departmentIds.size === 0) notFound();

  const arrivals = await listArrivals(actor);
  const n = arrivals.length;
  // Only those Place all really places: a payment that isn't the fee is decided one at a time.
  const withSuggestion = arrivals.filter(placedByPlaceAll).length;
  const count = (kind: string) =>
    arrivals.filter((a) => a.reason?.kind === kind).length;
  // Each fact counts students, because that is what a card is.
  const facts = [
    { text: n === 1 ? "They paid on your website" : `All ${n} paid on your website` },
    ...(count("not_matched") ? [{ text: `${count("not_matched")} bought a course that isn't matched to a batch`, attention: true }] : []),
    ...(count("amount_differs") ? [{ text: `${count("amount_differs")} paid an amount that isn't the fee`, attention: true }] : []),
    ...(count("batch_full") ? [{ text: `${count("batch_full")} found the batch full`, attention: true }] : []),
    ...(count("clash") ? [{ text: `${plural(count("clash"), "has", "have")} a class at the same time`, attention: true }] : []),
    ...(count("batch_closed") + count("already_enrolled") ? [{ text: `${count("batch_closed") + count("already_enrolled")} can't be placed as bought`, attention: true }] : []),
  ];


  return (
    <PlacingProvider placeAction={placeAction} placeAllAction={placeAllAction}>
      <div className="space-y-6">
        <Board
          eyebrow={longDay(todayIn(university.timezone))}
          title={
            n === 0
              ? "Nobody is waiting for a seat"
              : `${plural(n, "student is", "students are")} waiting for a seat`
          }
          aside={n > 0 ? <BoardFacts facts={facts} /> : undefined}
        >
          {n === 0 ? (
            <p className="max-w-xl text-body text-canvas/75">
              A student who pays on your website is placed in their batch by
              Zinny. Anyone it can&apos;t place by itself appears here.
            </p>
          ) : (
            <div className="flex flex-wrap items-start gap-3">
              {withSuggestion > 0 && (
                <PlaceForm
                  all
                  confirm={
                    withSuggestion > 1
                      ? `Place ${withSuggestion} students in the batches suggested for them?`
                      : undefined
                  }
                >
                  <input type="hidden" name="uni" value={uni} />
                  {/* The board's main action: a light pill, so it stands out on the green
                      (primary's green would sink into it, and gold is only for live classes). */}
                  <SubmitButton
                    variant="secondary"
                    icon="check"
                    pendingText="Placing…"
                  >
                    {withSuggestion === n && n > 1
                      ? `Place all ${n} where suggested`
                      : `Place ${withSuggestion} where suggested`}
                  </SubmitButton>
                </PlaceForm>
              )}
              <a href="#waiting" className={buttonClass("onDark")}>
                <ButtonLabel icon="forward">Go one by one</ButtonLabel>
              </a>
            </div>
          )}
        </Board>
        <PlacedNotice />

        {n > 0 && (
          <>
            <div id="waiting" className="scroll-mt-6 space-y-4">
              {arrivals.map((a) => (
                <ListItem key={a.key} id={a.key}>
                  <ArrivalCard
                    uni={uni}
                    arrival={a}
                    timezone={university.timezone}
                  />
                </ListItem>
              ))}
            </div>
            <p className="text-body text-muted">
              The gold seat is the one this student would take. Placing a
              student puts the classes on their timetable and tells them.
            </p>
          </>
        )}
      </div>
    </PlacingProvider>
  );
}
