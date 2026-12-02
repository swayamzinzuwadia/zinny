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
import { and, eq } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { students } from "@/db/schema";
import { assertCan, audit, ensureStudentRoleTx, updateStudentTx, upsertPerson, withTenant, type Actor, type StudentDetails } from "@/server/core";
import { ConflictError, ForbiddenError, ValidationError } from "@/server/errors";
import { normalizePhone } from "@/server/auth/phone";
import { logEventTx } from "./events";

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

/** The website's ID for a student or an order: 1 to 100 characters with no spaces around it. */
export function cleanRef(ref: string, what: "student" | "order" | "course"): string {
  const r = (ref ?? "").trim();
  if (!r || r.length > 100 || /[\u0000-\u001f]/.test(r)) throw new ValidationError(`The ${what} ID from your website must be 1 to 100 characters.`);
  return r;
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

  let student = await studentByRefTx(tx, uni(actor), ref);
  let created = false;
  if (student) {
    student = await updateStudentTx(tx, actor, student.id, details);
  } else {
    // Makes the login only when the email is new. An existing login is returned untouched.
    const userId = await upsertPerson(tx, email, input.name.trim(), null);
    const [mine] = await tx.select().from(students).where(and(eq(students.universityId, uni(actor)), eq(students.userId, userId)));
    if (mine?.sourceRef && mine.sourceRef !== ref) {
      // Their own student, under another of their own IDs: nothing about Zinny accounts is told here.
      throw new ConflictError(`Your student ${mine.sourceRef} already uses this email. Each student needs their own email.`, "email_in_use");
    }
    if (mine) {
      // Someone the institute already had (added by staff, or imported): now tied to the website's ID.
      student = await updateStudentTx(tx, actor, mine.id, { ...details, sourceRef: ref });
    } else {
      // The record starts from what the website sent, never from the login's own details.
      await ensureStudentRoleTx(tx, actor, userId, { source: "website", sourceRef: ref, details: { contactPhone: null, ...details } });
      [student] = await tx.select().from(students).where(and(eq(students.universityId, uni(actor)), eq(students.userId, userId)));
      created = true;
    }
    await audit(tx, actor, "connect.student", "student", student.id, { ref, created });
  }
  await logEventTx(tx, actor, {
    kind: "student",
    ok: true,
    sentence: created ? "{student} signed up. No order yet." : "{student}'s details were sent again and updated.",
    studentId: student.id,
    payload: { ref, ...input },
  });
  return { ref, studentId: student.studentNo, created, name: student.displayName, status: student.status };
}

/** "Send a student". Needs `connection.manage` (the website's key, or an Institute Admin). */
export async function sendStudent(actor: Actor, ref: string, input: SendStudentInput): Promise<SendStudentResult> {
  assertCan(actor, "connection.manage", { universityId: uni(actor) });
  return withTenant(actor, (tx) => sendStudentTx(tx, actor, ref, input));
}
