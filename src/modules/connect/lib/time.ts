import { formatDate, todayIn } from "@/components/format";

/** How long ago, the way a person says it: "just now", "20 minutes ago", "yesterday, 6:40 pm", "28 Nov". */
export function ago(at: Date, timezone: string, now = new Date()): string {
  const minutes = Math.floor((now.getTime() - at.getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} ${minutes === 1 ? "minute" : "minutes"} ago`;
  const day = (d: Date) => todayIn(timezone, d);
  const time = at.toLocaleTimeString("en-IN", { timeZone: timezone, hour: "numeric", minute: "2-digit", hour12: true }).replace(/\s?([AaPp])\.?[Mm]\.?/, (_, m: string) => ` ${m.toLowerCase()}m`);
  if (day(at) === day(now)) {
    const hours = Math.floor(minutes / 60);
    return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  }
  if (day(at) === day(new Date(now.getTime() - 86_400_000))) return `yesterday, ${time}`;
  return formatDate(at, { timeZone: timezone, year: "auto", now });
}

/** "Wednesday, 2 December" */
export function longDay(date: string): string {
  return formatDate(date, { style: "long" });
}

/** Capital first letter, for a phrase that starts a line. */
export const sentenceCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
