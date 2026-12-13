import { formatDate } from "@/components/format";

const WEEKDAY = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** "Thu 4 Dec" ("Thu 4 Dec 2031" outside the current year): a class's day, on the server and in the browser. */
export function dayLabel(date: string, timeZone = "Asia/Kolkata", now?: Date): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "";
  const w = new Date(`${date}T00:00:00Z`).getUTCDay();
  return `${WEEKDAY[(w + 6) % 7]} ${formatDate(date, { year: "auto", timeZone, now })}`;
}
