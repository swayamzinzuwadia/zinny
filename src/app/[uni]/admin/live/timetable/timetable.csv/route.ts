import { unstable_rethrow } from "next/navigation";
import { spaceContext } from "@/server/context";
import { instituteTimetable, todayIn } from "@/server/core";
import { AppError } from "@/server/errors";
import { classFacts } from "@/modules/live-classes/overview";
import { classRows, classesCsv, missingOnly, readTimetableAddress, timetableReach } from "@/modules/live-classes/timetable";

/**
 * Live classes › Timetable as a CSV: the range and filters on screen (the same address), every
 * class in reach for batch.view, with its register, attendance, link and recording where the
 * person follows attendance.
 */
export const dynamic = "force-dynamic";

const text = (body: string, status: number) => new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8" } });

export async function GET(req: Request, { params }: { params: Promise<{ uni: string }> }) {
  const { uni } = await params;
  try {
    const { actor, university } = await spaceContext(uni);
    const who = timetableReach(actor, university.id);
    if (!who.sees) return text("The timetable is for people who teach or look after batches.", 403);
    const today = todayIn(university.timezone);
    const sp = Object.fromEntries(new URL(req.url).searchParams);
    const a = readTimetableAddress(sp, today, who.mineByDefault);
    const [t, facts] = await Promise.all([instituteTimetable(actor, { from: a.from, to: a.to }, a.filters), classFacts(actor, a.from, a.to)]);
    const rows = a.view === "list" ? missingOnly(classRows(t, facts), a.missing) : classRows(t, facts);
    return new Response(classesCsv(rows), {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="timetable-${a.from}-to-${a.to}.csv"`,
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (e) {
    unstable_rethrow(e);
    if (e instanceof AppError) return text(e.message, e.status);
    console.error("[live-classes] timetable export failed:", e);
    return text("The download failed. Try again in a minute.", 500);
  }
}
