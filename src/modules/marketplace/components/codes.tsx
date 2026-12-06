/** How a discount code reads in a table: what it takes off, and when it works (dates in the institute's own days). */
import { formatDate, formatMoney } from "@/components/format";
import type { CodeKind } from "../schema";

export function codeTakesOff(c: { kind: CodeKind; value: number }): string {
  return c.kind === "percent" ? `${c.value}%` : formatMoney(c.value);
}

export function codeWhen(c: { startsOn: string | null; endsOn: string | null }, timeZone: string): string {
  const day = (d: string) => formatDate(d, { year: "auto", timeZone });
  if (c.startsOn && c.endsOn) return `${day(c.startsOn)} to ${day(c.endsOn)}`;
  if (c.startsOn) return `From ${day(c.startsOn)}`;
  if (c.endsOn) return `Until ${day(c.endsOn)}`;
  return "Any time";
}
