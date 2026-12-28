/**
 * What arrived from the website, as sentences (conn_events).
 *
 * A row is written in the same transaction as the work it describes, so a test key (whose
 * transaction is rolled back) leaves nothing here. A call that was refused has no transaction
 * left to write in, so `logRefusal` writes its row in a short one of its own.
 *
 * Nothing personal is stored: the sentence says "{student}" where the name goes and the
 * student record fills it in when the sentence is shown (so an erased student reads as
 * erased here too), and `maskPayload` blanks contact details before the payload is kept,
 * the website's own ID for the student included when it is their email or mobile (`maskRef`).
 */
import { and, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { students } from "@/db/schema";
import { assertCan, withTenant, type Actor } from "@/server/core";
import { ForbiddenError } from "@/server/errors";
import { normalizePhone } from "@/server/auth/phone";
import { connEvents } from "./schema";

export type ConnEventKind = "student" | "order" | "link";

function uni(actor: Actor) {
  if (!actor.universityId) throw new ForbiddenError("No institute selected.");
  return actor.universityId;
}

/** "₹18,000" or "₹18,000.50": rupees from integer paise, the way a person writes them. */
export function rupees(paise: number) {
  const whole = paise % 100 === 0;
  return `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`;
}

const PERSONAL = /mail|phone|mobile|contact|whats|guardian|parent|father|mother|address|birth|dob|aadhaar|aadhar|pan$|^pan|passport/i;

/** "r•••": the first letter only. A domain can name a person as surely as the address does. */
function maskEmailish(v: string) {
  return v.indexOf("@") > 0 ? `${v[0]}•••` : "•••";
}

/** "•••127": the last three characters of a number, enough to tell two apart. */
function maskTail(v: string) {
  const digits = v.replace(/\D/g, "");
  return digits.length >= 6 ? `•••${digits.slice(-3)}` : "•••";
}

/**
 * A website's ID (for a student, an order or a payment) as it may be written to this log or
 * the audit trail. Some websites use the student's email or mobile number as the ID: then
 * only "r•••" or "•••127" is kept. Any other ID stays as sent, because staff look for it.
 * Never use this for the lookup: the student record keeps the real ID to be found by.
 */
export function maskRef(ref: string): string {
  if (ref.includes("@")) return maskEmailish(ref);
  // Digits with the separators an ID may hold ("98200-11127"), read the way a typed mobile is.
  if (/^[\d.:-]+$/.test(ref) && normalizePhone(ref.replace(/:/g, "-"))) return maskTail(ref);
  return ref;
}

/**
 * The payload as it may be kept: names of people and contact details are masked, anything
 * under a key that sounds personal is blanked, long text is cut, and `extra` keeps only its
 * keys. Course names, IDs, amounts and times stay, because they are what staff look for; an
 * ID that is itself an email or a mobile number is masked (`maskRef`).
 */
export function maskPayload(payload: unknown): Record<string, unknown> {
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) return {};
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(payload as Record<string, unknown>).slice(0, 40)) {
    const k = key.slice(0, 60);
    if (key === "extra") {
      out[k] = value && typeof value === "object" ? { keys: Object.keys(value as object).slice(0, 40).map((x) => x.slice(0, 60)) } : "•••";
    } else if (key === "name") {
      out[k] = typeof value === "string" && value.trim() ? `${value.trim()[0]}•••` : "•••";
    } else if (/mail/i.test(key)) {
      out[k] = typeof value === "string" ? maskEmailish(value.trim()) : "•••";
    } else if (/phone|mobile/i.test(key)) {
      out[k] = typeof value === "string" || typeof value === "number" ? maskTail(String(value)) : "•••";
    } else if (PERSONAL.test(key) || key === "school" || key === "city") {
      out[k] = value === null || value === undefined || value === "" ? null : "•••";
    } else if (typeof value === "string" && /(^|_)ref$/i.test(key)) {
      out[k] = maskRef(value.length > 200 ? `${value.slice(0, 200)}…` : value);
    } else if (typeof value === "string") {
      out[k] = value.length > 200 ? `${value.slice(0, 200)}…` : value;
    } else if (typeof value === "number" || typeof value === "boolean" || value === null) {
      out[k] = value;
    } else {
      out[k] = "•••";
    }
  }
  return out;
}

export type NewConnEvent = {
  kind: ConnEventKind;
  ok: boolean;
  /** "{student}" stands for the student's name. */
  sentence: string;
  studentId?: string | null;
  /** As sent; it is masked here. */
  payload?: unknown;
};

/**
 * Writes one row in the caller's transaction. A student's use of the "Go to my classes"
 * button keeps one row, the latest: it is there to say when the button was last used.
 */
export async function logEventTx(tx: Tx, actor: Actor, e: NewConnEvent) {
  if (e.kind === "link" && e.studentId) {
    await tx.delete(connEvents).where(and(eq(connEvents.universityId, uni(actor)), eq(connEvents.studentId, e.studentId), eq(connEvents.kind, "link")));
  }
  await tx.insert(connEvents).values({
    universityId: uni(actor),
    kind: e.kind,
    ok: e.ok,
    sentence: e.sentence.slice(0, 500),
    studentId: e.studentId ?? null,
    payload: maskPayload(e.payload),
  });
}

/** Refused calls kept per institute in any one hour. */
export const REFUSALS_AN_HOUR = 50;

/**
 * Keeps a refused call, after its own transaction is gone. A test key's row is rolled back
 * like everything else it does. A failure to write the row never changes the caller's answer.
 */
export async function logRefusal(actor: Actor, e: Omit<NewConnEvent, "ok">) {
  try {
    await withTenant(actor, async (tx) => {
      // A website stuck in a loop must not fill the table: after REFUSALS_AN_HOUR the rest go unkept.
      const [recent] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(connEvents)
        .where(and(eq(connEvents.universityId, uni(actor)), eq(connEvents.ok, false), gte(connEvents.createdAt, new Date(Date.now() - 3_600_000))));
      if ((recent?.n ?? 0) >= REFUSALS_AN_HOUR) return;
      await logEventTx(tx, actor, { ...e, ok: false });
    });
  } catch (err) {
    console.error(`[connect] couldn't keep a refused ${e.kind} call: ${(err as Error)?.name ?? "Error"}`);
  }
}

export type HeardLine = { id: string; kind: ConnEventKind; ok: boolean; sentence: string; at: Date };

/** The sentence with the student's name in place. A student who is gone reads as "A student". */
export function fillSentence(sentence: string, name: string | null) {
  // A function, so "$&" and the like in a name are just text.
  const filled = sentence.replace(/\{student\}/g, () => name ?? "A student");
  return filled.charAt(0).toUpperCase() + filled.slice(1);
}

/** What arrived lately, newest first, as sentences. Needs `connection.manage`. Sign-in links are left out: they are not news. */
export async function listHeard(actor: Actor, limit = 20): Promise<HeardLine[]> {
  assertCan(actor, "connection.manage", { universityId: uni(actor) });
  return withTenant(actor, async (tx) => {
    const rows = await tx
      .select({ id: connEvents.id, kind: connEvents.kind, ok: connEvents.ok, sentence: connEvents.sentence, at: connEvents.createdAt, name: students.displayName })
      .from(connEvents)
      .leftJoin(students, eq(students.id, connEvents.studentId))
      .where(and(eq(connEvents.universityId, uni(actor)), inArray(connEvents.kind, ["student", "order"])))
      .orderBy(desc(connEvents.createdAt))
      .limit(Math.min(Math.max(limit, 1), 100));
    return rows.map((r) => ({ id: r.id, kind: r.kind, ok: r.ok, sentence: fillSentence(r.sentence, r.name), at: r.at }));
  });
}

/** How long sentences are kept. */
export const KEEP_EVENTS_DAYS = 90;

/** Housekeeping (the module's daily job): rows older than KEEP_EVENTS_DAYS, for the actor's institute. */
export async function pruneEvents(actor: Actor, now = new Date()): Promise<number> {
  assertCan(actor, "connection.manage", { universityId: uni(actor) });
  const gone = await withTenant(actor, (tx) =>
    tx
      .delete(connEvents)
      .where(and(eq(connEvents.universityId, uni(actor)), lt(connEvents.createdAt, new Date(now.getTime() - KEEP_EVENTS_DAYS * 86_400_000))))
      .returning({ id: connEvents.id }),
  );
  return gone.length;
}

/** For the board: when the website last called, when the button was last used, and what failed in the last 30 days. */
export async function connectionPulseTx(tx: Tx, universityId: string, now = new Date()) {
  const [row] = await tx
    .select({
      lastHeard: sql<Date | null>`max(${connEvents.createdAt})`.mapWith((v) => (v ? new Date(v) : null)),
      lastLink: sql<Date | null>`max(${connEvents.createdAt}) filter (where ${connEvents.kind} = 'link' and ${connEvents.ok})`.mapWith((v) => (v ? new Date(v) : null)),
    })
    .from(connEvents)
    .where(eq(connEvents.universityId, universityId));
  const [failed] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(connEvents)
    .where(and(eq(connEvents.universityId, universityId), eq(connEvents.ok, false), gte(connEvents.createdAt, new Date(now.getTime() - 30 * 86_400_000))));
  return { lastHeard: row?.lastHeard ?? null, lastLink: row?.lastLink ?? null, failed: failed?.n ?? 0 };
}
