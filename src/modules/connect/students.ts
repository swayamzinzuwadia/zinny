/**
 * "Send a student": the institute's website tells Zinny about someone who signed up there.
 *
 *  - The website's own ID (`ref`) is the student's name for every later call.
 *  - A login is made when the email is new to Zinny. A login that already exists is never
 *    changed, and the answer is the same either way, so the call can't be used to find out
 *    who has a Zinny account.
 *  - A new login gets no mobile number. The number sent is kept on the institute's record,
 *    and reaches the login only when the student confirms it with a code on their first visit.
 *  - No invitation email goes out: the student comes in through the website's
 *    "Go to my classes" button.
 *  - Sending the same `ref` again changes the institute's copy of the details and nothing else.
 *
 * Runs in one `withTenant`, so a test key's call is rolled back whole.
 */
import { and, eq, sql } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { students, users } from "@/db/schema";
import { allowWebsiteSignInTx, assertCan, audit, createSignInLinkTx, ensureStudentRoleTx, updateStudentTx, upsertPerson, wasErasedTx, withTenant, type Actor, type StudentDetails } from "@/server/core";
import { AppError, ConflictError, ForbiddenError, ValidationError, isUniqueViolation } from "@/server/errors";
import { normalizePhone } from "@/server/auth/phone";
import { logEventTx, maskRef } from "./events";

/** The sentence kept when a student is first sent. The order that follows folds it into its own (orders.ts). */
export const SIGNED_UP = "{student} signed up. No order yet.";

function uni(actor: Actor) {
  if (!actor.universityId) throw new ForbiddenError("No institute selected.");
  return actor.universityId;
}

export type SendStudentInput = {
  name: string;
  email: string;
  mobile?: string | null;
  guardianName?: string | null;
  guardianMobile?: string | null;
  school?: string | null;
  city?: string | null;
  extra?: Record<string, unknown>;
};

export type SendStudentResult = {
  ref: string;
  /** The student ID Zinny gave them, like "SCC/26/0042". */
  studentId: string;
  /** True when the institute's record of this student was made by this call. */
  created: boolean;
  name: string;
  status: "active" | "left" | "alumni";
};

/**
 * The website's ID for a student, an order or a course: 1 to 100 letters, digits and
 * `. _ : @ -`, with no spaces. Anything looser could be stored one way and looked up another.
 */
export function cleanRef(ref: string, what: "student" | "order" | "course"): string {
  const r = (ref ?? "").trim();
  if (!/^[A-Za-z0-9._:@-]{1,100}$/.test(r)) throw new ValidationError(`The ${what} ID from your website must be 1 to 100 letters, digits or . _ : @ - with no spaces.`);
  return r;
}

/** The connection's calls are made by the website's key or an Institute Admin signed in fully, never from a session limited to one institute. */
export function assertConnection(actor: Actor) {
  assertCan(actor, "connection.manage", { universityId: uni(actor) });
  if (actor.limitedSession) throw new ForbiddenError("Sign in with your password to do this.");
}

/** One call at a time per website ID and per email, until the transaction ends, so two at once can't both make the student. */
async function lockTx(tx: Tx, universityId: string, kind: "ref" | "email", value: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`connect:${universityId}:${kind}:${value}`}, 0))`);
}

/** A mobile number as sent, in E.164, or a refusal that says which field is wrong. */
function mobileOf(value: string | null | undefined, field: string): string | null {
  if (value === null || value === undefined || !String(value).trim()) return null;
  const phone = normalizePhone(String(value));
  if (!phone) throw new ValidationError(`${field} isn't a mobile number we can use. Send it with its country code, like +919820011001.`);
  return phone;
}

/** The student of this institute with this website ID, inside an open transaction. */
export async function studentByRefTx(tx: Tx, universityId: string, ref: string) {
  const [row] = await tx.select().from(students).where(and(eq(students.universityId, universityId), eq(students.sourceRef, ref)));
  return row ?? null;
}

/** "Send a student" inside the caller's transaction. Permission is the caller's job. */
export async function sendStudentTx(tx: Tx, actor: Actor, rawRef: string, input: SendStudentInput): Promise<SendStudentResult> {
  const ref = cleanRef(rawRef, "student");
  const email = input.email.trim().toLowerCase();
  // Only the keys the website sent are changed; a key it left out keeps what the institute has.
  const details: StudentDetails = { displayName: input.name, contactEmail: email };
  if (input.mobile !== undefined) details.contactPhone = mobileOf(input.mobile, "mobile");
  if (input.guardianName !== undefined) details.guardianName = input.guardianName;
  if (input.guardianMobile !== undefined) details.guardianPhone = mobileOf(input.guardianMobile, "guardian_mobile");
  if (input.school !== undefined) details.school = input.school;
  if (input.city !== undefined) details.city = input.city;
  if (input.extra !== undefined) details.extra = input.extra;

  await lockTx(tx, uni(actor), "ref", ref);
  await lockTx(tx, uni(actor), "email", email);
  let student = await studentByRefTx(tx, uni(actor), ref);
  let created = false;
  if (student) {
    student = await updateStudentTx(tx, actor, student.id, details);
  } else {
    // Makes the login only when the email is new. An existing login is returned untouched.
    const userId = await upsertPerson(tx, email, input.name.trim(), null);
    const mine = and(eq(students.universityId, uni(actor)), eq(students.userId, userId));
    const [before] = await tx.select().from(students).where(mine);
    if (before?.sourceRef && before.sourceRef !== ref) {
      // Their own student, under another of their own IDs: nothing about Zinny accounts is told here.
      throw new ConflictError(`Your student ${before.sourceRef} already uses this email. Each student needs their own email.`, "email_in_use");
    }
    // A record erased at the person's own request is never filled in again, by anyone.
    if (before && (await wasErasedTx(tx, uni(actor), before.id))) throw new ConflictError("This student asked your institute to erase their details, so Zinny keeps none for them. If they join again, ask them to sign up afresh with your institute.", "student_erased");
    if (before) {
      // Someone the institute already had (added by staff, or imported): now tied to the website's ID.
      student = await updateStudentTx(tx, actor, before.id, { ...details, sourceRef: ref });
    } else {
      // The record starts from what the website sent, never from the login's own details.
      await ensureStudentRoleTx(tx, actor, userId, { source: "website", sourceRef: ref, details: { contactPhone: null, ...details } });
      [student] = await tx.select().from(students).where(mine);
      created = true;
      // A login this very call made has no owner but this student, so the website's link may
      // open it. One that existed before is its owner's: the link won't open it until they
      // have come in signed in as themselves (first-visit.ts). The answer is the same either way.
      const [login] = await tx.select({ madeNow: sql<boolean>`${users.createdAt} = now()` }).from(users).where(eq(users.id, userId));
      if (login?.madeNow) await allowWebsiteSignInTx(tx, actor, student.id);
    }
    // The ID may be the student's email or mobile: the audit trail keeps it masked then.
    await audit(tx, actor, "connect.student", "student", student.id, { ref: maskRef(ref), created });
  }
  await logEventTx(tx, actor, {
    kind: "student",
    ok: true,
    sentence: created ? SIGNED_UP : "{student}'s details were sent again and updated.",
    studentId: student.id,
    payload: { ref, ...input },
  });
  return { ref, studentId: student.studentNo, created, name: student.displayName, status: student.status };
}

/**
 * "Send a student". Needs `connection.manage` (the website's key, or an Institute Admin).
 * Two calls at once for the same student wait for each other; if one still trips over the
 * other (a unique ID taken in between), it runs once more and finds the student there.
 */
export async function sendStudent(actor: Actor, ref: string, input: SendStudentInput): Promise<SendStudentResult> {
  assertConnection(actor);
  const run = () => withTenant(actor, (tx) => sendStudentTx(tx, actor, ref, input));
  try {
    return await run();
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    return run();
  }
}

/**
 * "Get a sign-in link": the one-time link for the student with this website ID. Only the
 * website's key may ask (core refuses a person). The link itself is never kept anywhere.
 */
export async function signInLinkForRef(actor: Actor, rawRef: string): Promise<{ url: string; expiresAt: Date }> {
  assertConnection(actor);
  const ref = cleanRef(rawRef, "student");
  return withTenant(actor, async (tx) => {
    const student = await studentByRefTx(tx, uni(actor), ref);
    if (!student) throw new AppError(`There is no student ${ref} yet. Send the student first (PUT /api/v1/students/${ref}).`, "student_not_found", 404);
    const link = await createSignInLinkTx(tx, actor, student.id);
    await logEventTx(tx, actor, { kind: "link", ok: true, sentence: "{student} opened their classes from your website.", studentId: student.id });
    return { url: link.url, expiresAt: link.expiresAt };
  });
}
