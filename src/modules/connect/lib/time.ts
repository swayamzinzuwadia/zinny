/** How long ago, the way a person says it: "just now", "20 minutes ago", "yesterday, 6:40 pm", "28 Nov". */
export function ago(at: Date, timezone: string, now = new Date()): string {
  const minutes = Math.floor((now.getTime() - at.getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} ${minutes === 1 ? "minute" : "minutes"} ago`;
  const day = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: timezone });
  const time = at.toLocaleTimeString("en-IN", { timeZone: timezone, hour: "numeric", minute: "2-digit", hour12: true }).replace(/\s?([AaPp])\.?[Mm]\.?/, (_, m: string) => ` ${m.toLowerCase()}m`);
  if (day(at) === day(now)) {
    const hours = Math.floor(minutes / 60);
    return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  }
  if (day(at) === day(new Date(now.getTime() - 86_400_000))) return `yesterday, ${time}`;
  const sameYear = at.toLocaleDateString("en-CA", { timeZone: timezone, year: "numeric" }) === now.toLocaleDateString("en-CA", { timeZone: timezone, year: "numeric" });
  return at.toLocaleDateString("en-IN", { timeZone: timezone, day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) });
}

/** "Wednesday, 2 December" */
export function longDay(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-IN", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });
}

/** Capital first letter, for a phrase that starts a line. */
export const sentenceCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
