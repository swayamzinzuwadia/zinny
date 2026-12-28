import { unstable_rethrow } from "next/navigation";
// First, so the registry and every module are whole before this handler reaches into one
// (tests/core/route-load-order.test.ts).
import "@/server/core";
import { spaceContext } from "@/server/context";
import { AppError } from "@/server/errors";
import { attendanceReport } from "@/modules/live-classes/reports";
import { csvCell, reportParams } from "../report-params";

export const dynamic = "force-dynamic";

/**
 * Live classes › Attendance's report as a CSV, with the filters shown (the same report as
 * Insights › Reports: `attendance.view`, each person in their own reach, faculty their batches).
 */
export async function GET(req: Request, { params }: { params: Promise<{ uni: string }> }) {
  const { uni } = await params;
  try {
    const { actor } = await spaceContext(uni);
    const sp = Object.fromEntries(new URL(req.url).searchParams.entries());
    const report = await attendanceReport(actor, reportParams(sp));
    const lines = [report.columns.map((c) => csvCell(c.label)).join(","), ...report.rows.map((r) => report.columns.map((c) => csvCell(r[c.key])).join(","))];
    return new Response(`${lines.join("\r\n")}\r\n`, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="live-class-attendance.csv"`,
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (e) {
    unstable_rethrow(e);
    if (e instanceof AppError) return new Response(e.message, { status: e.status, headers: { "content-type": "text/plain; charset=utf-8" } });
    console.error("[live-classes] attendance CSV failed:", e);
    return new Response("The download failed. Try again in a minute.", { status: 500, headers: { "content-type": "text/plain; charset=utf-8" } });
  }
}
