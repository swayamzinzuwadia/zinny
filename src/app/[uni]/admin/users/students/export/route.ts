import { reach } from "@/server/authz/engine";
import { spaceContext } from "@/server/context";
import { STUDENT_VIEWS, listStudentRows, type StudentRow, type StudentView } from "@/server/core";
import { waitingStudentIds } from "@/modules/connect/arrivals";
import { studentFeeStates } from "@/modules/payments/fees";
import { studentsCsv } from "../csv";

/**
 * The students list as a CSV file: the same search and filter as on screen, every row of it,
 * and only the students the viewer may see. For people who see students across the institute
 * or a department (an admin, a HOD): a teacher sees their batch's students on screen, and is
 * not handed their contacts as a file. Fees are left out; Finance has its own exports.
 */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const CHUNK = 2000;
const MOST = 50_000;

export async function GET(req: Request, ctx: { params: Promise<{ uni: string }> }) {
  const { uni } = await ctx.params;
  const { actor, university } = await spaceContext(uni);
  const sees = reach(actor, "user.view", university.id);
  if (!sees.all && sees.departmentIds.size === 0) return new Response("Not found", { status: 404 });
  const sp = new URL(req.url).searchParams;
  const view: StudentView = STUDENT_VIEWS.includes(sp.get("view") as StudentView) ? (sp.get("view") as StudentView) : "everyone";
  const [waitingIds, due] = await Promise.all([waitingStudentIds(actor), studentFeeStates(actor)]);
  const rows: StudentRow[] = [];
  let total = 0;
  for (let offset = 0; offset < MOST; offset += CHUNK) {
    const list = await listStudentRows(actor, { view, search: sp.get("q") ?? "", waitingStudentIds: waitingIds, feesDueUserIds: [...due.keys()], limit: CHUNK, offset });
    rows.push(...list.rows);
    total = list.total;
    if (list.rows.length < CHUNK) break;
  }
  return new Response(studentsCsv(rows, total > rows.length ? rows.length : undefined), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="students-${uni}.csv"`, "cache-control": "no-store" },
  });
}
