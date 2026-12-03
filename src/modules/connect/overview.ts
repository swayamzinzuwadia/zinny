/**
 * Everything the Website connection settings page shows, read in one go: the keys, when Zinny
 * last heard from the website, this month's counts, the website's courses with their choices,
 * and what arrived as sentences. Needs `connection.manage`.
 */
import { and, eq, gte, sql } from "drizzle-orm";
import { students } from "@/db/schema";
import { assertCan, listApiKeys, universityLite, withTenant, type Actor, type ApiKeyInfo } from "@/server/core";
import { ForbiddenError } from "@/server/errors";
import { batchChoices, listSiteCourses, type BatchChoice, type SiteCourse } from "./courses";
import { connectionPulseTx, listHeard, type HeardLine } from "./events";
import { connOrders } from "./schema";

export type ConnectionOverview = {
  keys: ApiKeyInfo[];
  /** The newest live key that still works. */
  liveKey: ApiKeyInfo | null;
  lastHeard: Date | null;
  lastLink: Date | null;
  /** Calls refused in the last 30 days. */
  failed: number;
  signUpsThisMonth: number;
  ordersThisMonth: number;
  courses: SiteCourse[];
  batches: BatchChoice[];
  heard: HeardLine[];
};

export async function connectionOverview(actor: Actor): Promise<ConnectionOverview> {
  const universityId = actor.universityId;
  if (!universityId) throw new ForbiddenError("No institute selected.");
  assertCan(actor, "connection.manage", { universityId });
  const [keys, courses, batches, heard, numbers] = await Promise.all([
    listApiKeys(actor),
    listSiteCourses(actor),
    batchChoices(actor),
    listHeard(actor, 12),
    withTenant(actor, async (tx) => {
      const { timezone } = await universityLite(tx);
      // The first moment of this month, in the institute's time zone.
      const monthStart = sql`date_trunc('month', now() at time zone ${timezone}) at time zone ${timezone}`;
      const [signUps] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(students)
        .where(and(eq(students.universityId, universityId), eq(students.source, "website"), gte(students.createdAt, monthStart)));
      const [orders] = await tx.select({ n: sql<number>`count(*)::int` }).from(connOrders).where(and(eq(connOrders.universityId, universityId), gte(connOrders.createdAt, monthStart)));
      return { ...(await connectionPulseTx(tx, universityId)), signUps: signUps?.n ?? 0, orders: orders?.n ?? 0 };
    }),
  ]);
  const working = keys.filter((k) => !k.revokedAt);
  return {
    keys: working,
    liveKey: working.filter((k) => k.mode === "live").sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0] ?? null,
    lastHeard: numbers.lastHeard,
    lastLink: numbers.lastLink,
    failed: numbers.failed,
    signUpsThisMonth: numbers.signUps,
    ordersThisMonth: numbers.orders,
    courses,
    batches,
    heard,
  };
}
