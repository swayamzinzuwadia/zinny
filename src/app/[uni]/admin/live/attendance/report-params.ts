import type { ReportParams } from "@/contracts/module";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Live classes › Attendance's report filters from the address (`from`, `to`, `dept`, `course`, `batch`); anything malformed is left out. */
export function reportParams(sp: Record<string, string | string[] | undefined>): ReportParams {
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const id = (k: string) => (UUID.test(one(k)) ? one(k) : undefined);
  const date = (k: string) => (DATE.test(one(k)) ? one(k) : undefined);
  return { from: date("from"), to: date("to"), departmentId: id("dept"), courseId: id("course"), batchId: id("batch") };
}

/** One CSV cell: quoted when needed, and never read as a formula by a spreadsheet. */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
