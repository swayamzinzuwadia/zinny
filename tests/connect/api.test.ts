/**
 * The website connection (v2 first release, step 2, parts 1 and 2): the four calls an
 * institute's website makes, the courses that match themselves, and the rule that places a
 * student or leaves them waiting with one reason.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { apiIdempotency, auditLog, enrolments, orders, roleAssignments, sessions, signInLinks, students, users } from "@/db/schema";
import { handleApi } from "@/server/api/handler";
import { redeemSignInLink } from "@/server/auth/sign-in-links";
import { hashPassword } from "@/server/auth/passwords";
import { createSession, sessionCookieName, type CookieJar } from "@/server/auth/session";
import { createApiKey, systemActorFor } from "@/server/core";
import { createBatch } from "@/server/services/batches";
import { createCourse, updateCourse } from "@/server/services/courses";
import { addStudentToBatch } from "@/server/services/enrolment";
import { addPerson } from "@/server/services/users";
import { listWebsiteCourses } from "@/modules/connect/catalogue";
import { batchChoices, chooseForCourse, listSiteCourses } from "@/modules/connect/courses";
import { REFUSALS_AN_HOUR, fillSentence, listHeard, logRefusal, maskPayload, maskRef, pruneEvents, rupees } from "@/modules/connect/events";
import { feeMatches, sendOrder } from "@/modules/connect/orders";
import { connCourses, connEvents, connOrders } from "@/modules/connect/schema";
import { sendStudent } from "@/modules/connect/students";
import { eventsOfType } from "../helpers/events";
import { expectTenantIsolated } from "../helpers/isolation";
import { makeUser, person, setupCourse, slots, WEEKDAYS } from "../fixtures";

afterAll(() => closeDb());

type Shop = Awaited<ReturnType<typeof setupCourse>>;

/** ₹18,000, the fee of the course every shop here sells. */
const FEE = 1_800_000;

let s: Shop;
let live: string;
let test: string;

beforeAll(async () => {
  s = await setupCourse({ name: "Sahyog Coaching Classes", pricePaise: FEE });
  live = (await createApiKey(s.admin, { name: "Website", mode: "live" })).key;
  test = (await createApiKey(s.admin, { name: "Trying it out", mode: "test" })).key;
});

let ipSeq = 0;
const nextIp = () => `10.88.${Math.floor(++ipSeq / 250)}.${ipSeq % 250}`;

type CallOpts = { key?: string | null; method?: string; body?: unknown; headers?: Record<string, string> };
async function call(path: string, o: CallOpts = {}) {
  const headers: Record<string, string> = { "x-forwarded-for": nextIp(), ...(o.headers ?? {}) };
  if (o.key !== null) headers.authorization = `Bearer ${o.key ?? live}`;
  if (o.body !== undefined) headers["content-type"] = "application/json";
  const req = new Request(`http://localhost/api/v1/${path}`, { method: o.method ?? (o.body !== undefined ? "PUT" : "GET"), headers, body: o.body !== undefined ? JSON.stringify(o.body) : undefined });
  const res = await handleApi(req, path.split("/").filter(Boolean));
  const text = await res.text();
  return { status: res.status, headers: res.headers, json: text ? (JSON.parse(text) as Record<string, any>) : null }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

let n = 0;
const uniq = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${++n}`;
const emailFor = (ref: string) => `${ref.toLowerCase()}@example.test`;

/** Sends a student from the website with a live key and returns their ref and record. */
async function signUp(name: string, shop: Shop = s, key = live, over: Record<string, unknown> = {}) {
  const ref = uniq("wp");
  const res = await call(`students/${ref}`, { key, body: { name, email: emailFor(ref), mobile: "98200 11001", ...over } });
  expect(res.status, JSON.stringify(res.json)).toBe(200);
  const [student] = await systemDb().select().from(students).where(and(eq(students.universityId, shop.uni.id), eq(students.sourceRef, ref)));
  return { ref, student, answer: res.json!.data as Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

const orderBody = (studentRef: string, course: { id: string; name: string }, over: Record<string, unknown> = {}) => ({
  student_ref: studentRef,
  course_id: course.id,
  course_name: course.name,
  amount_paise: FEE,
  payment_ref: "pay_Test123",
  paid_at: "2026-12-01T10:15:00+05:30",
  ...over,
});

/** A website course that staff have matched to a batch of `shop`. */
async function matchedCourse(shop: Shop, batchId = shop.batch.id, key = live) {
  const course = { id: uniq("prod"), name: "JEE Main 2027 (Morning)" };
  const first = await signUp("First Buyer", shop, key);
  const res = await call(`orders/${uniq("WC")}`, { key, body: orderBody(first.ref, course) });
  expect(res.json!.data.waiting.reason).toBe("not_matched");
  const [row] = await systemDb().select().from(connCourses).where(and(eq(connCourses.universityId, shop.uni.id), eq(connCourses.externalId, course.id)));
  await chooseForCourse(shop.admin, row.id, { batchId });
  return { ...course, rowId: row.id };
}

const seatOf = async (userId: string, batchId: string) =>
  (await systemDb().select().from(enrolments).where(and(eq(enrolments.userId, userId), eq(enrolments.batchId, batchId), eq(enrolments.status, "active"))))[0];
const orderByRef = async (shop: Shop, ref: string) => (await systemDb().select().from(orders).where(and(eq(orders.universityId, shop.uni.id), eq(orders.externalRef, ref))))[0];
const heldByRef = async (shop: Shop, ref: string) => (await systemDb().select().from(connOrders).where(and(eq(connOrders.universityId, shop.uni.id), eq(connOrders.externalRef, ref))))[0];
const sentences = async (shop: Shop) => (await listHeard(shop.admin, 100)).map((l) => l.sentence);

describe("tenant isolation", () => {
  const courseRow = (uniId: string) => ({ universityId: uniId, externalId: uniq("prod"), name: "Foundation, Class 10" });
  it("conn_courses is isolated", () => expectTenantIsolated(connCourses, (uni) => courseRow(uni.id)));
  it("conn_events is isolated", () => expectTenantIsolated(connEvents, (uni) => ({ universityId: uni.id, kind: "student" as const, ok: true, sentence: "{student} signed up. No order yet." })));
  it("conn_orders is isolated", () =>
    expectTenantIsolated(connOrders, async (uni) => {
      const u = await makeUser("Held Order");
      const [student] = await systemDb().insert(students).values({ universityId: uni.id, userId: u.id, studentNo: uniq("TU/26/"), displayName: "Held Order", source: "website" }).returning();
      const [course] = await systemDb().insert(connCourses).values(courseRow(uni.id)).returning();
      return { universityId: uni.id, externalRef: uniq("WC"), studentId: student.id, connCourseId: course.id, basePaise: FEE, gstPaise: 0, totalPaise: FEE, paidAt: new Date() };
    }));
});

describe("send a student", () => {
  it("makes the login, the student record and the student ID, from what the website sent", async () => {
    const ref = uniq("wp");
    const res = await call(`students/${ref}`, {
      body: { name: "Riya Shah", email: emailFor(ref), mobile: "98200 11001", guardian_name: "Meena Shah", guardian_mobile: "+91 98200 22002", school: "St. Xavier's", city: "Mumbai", extra: { board: "CBSE", class: 11 } },
    });
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ data: { ref, student_id: expect.stringMatching(/^TU\/\d\d\/\d{4}$/), created: true, name: "Riya Shah", status: "active" }, mode: "live" });

    const [student] = await systemDb().select().from(students).where(and(eq(students.universityId, s.uni.id), eq(students.sourceRef, ref)));
    expect(student).toMatchObject({
      studentNo: res.json!.data.student_id,
      displayName: "Riya Shah",
      contactEmail: emailFor(ref),
      contactPhone: "+919820011001",
      guardianName: "Meena Shah",
      guardianPhone: "+919820022002",
      school: "St. Xavier's",
      city: "Mumbai",
      extra: { board: "CBSE", class: 11 },
      source: "website",
      status: "active",
    });
    const [login] = await systemDb().select().from(users).where(eq(users.id, student.userId));
    // The number waits on the institute's record until the student confirms it with a code.
    expect(login).toMatchObject({ email: emailFor(ref), name: "Riya Shah", phone: null, passwordHash: null });
    const roles = await systemDb().select().from(roleAssignments).where(and(eq(roleAssignments.userId, student.userId), eq(roleAssignments.universityId, s.uni.id)));
    expect(roles.map((r) => r.role)).toEqual(["student"]);
    // They come in through the website's button, so no invitation email goes out.
    expect((await eventsOfType("user.invited", s.uni.id)).filter((e) => (e.payload as { userId: string }).userId === student.userId)).toHaveLength(0);
    expect(await sentences(s)).toContain("Riya Shah signed up. No order yet.");
  });

  it("sending again changes the institute's copy only, never the login", async () => {
    const { ref, student } = await signUp("Arjun Mehta");
    const again = await call(`students/${ref}`, { body: { name: "Arjun K. Mehta", email: "arjun.new@example.test", mobile: "+919820033003", city: "Pune" } });
    expect(again.json!.data).toMatchObject({ ref, student_id: student.studentNo, created: false, name: "Arjun K. Mehta" });
    const [after] = await systemDb().select().from(students).where(eq(students.id, student.id));
    expect(after).toMatchObject({ displayName: "Arjun K. Mehta", contactEmail: "arjun.new@example.test", contactPhone: "+919820033003", city: "Pune" });
    const [login] = await systemDb().select().from(users).where(eq(users.id, student.userId));
    expect(login).toMatchObject({ name: "Arjun Mehta", email: emailFor(ref), phone: null });
    // A field left out keeps what the institute has.
    await call(`students/${ref}`, { body: { name: "Arjun K. Mehta", email: "arjun.new@example.test" } });
    expect((await systemDb().select().from(students).where(eq(students.id, student.id)))[0]).toMatchObject({ contactPhone: "+919820033003", city: "Pune" });
  });

  it("never changes a login that already exists, and answers the same as for a new email", async () => {
    const existing = await makeUser("Private Person");
    await systemDb().update(users).set({ phone: "+919999900000", passwordHash: await hashPassword("their-own-password") }).where(eq(users.id, existing.id));
    const [before] = await systemDb().select().from(users).where(eq(users.id, existing.id));

    const ref = uniq("wp");
    const known = await call(`students/${ref}`, { body: { name: "Somebody Else", email: existing.email.toUpperCase(), mobile: "9820044004" } });
    const fresh = await signUp("Somebody Else");
    expect(known.status).toBe(200);
    expect(Object.keys(known.json!.data).sort()).toEqual(Object.keys(fresh.answer).sort());
    expect(known.json!.data).toMatchObject({ created: true, name: "Somebody Else", status: "active" });

    expect((await systemDb().select().from(users).where(eq(users.id, existing.id)))[0]).toEqual(before);
    const [record] = await systemDb().select().from(students).where(and(eq(students.universityId, s.uni.id), eq(students.userId, existing.id)));
    // The institute's copy is what its website sent. The login's own name and number stay private.
    expect(record).toMatchObject({ displayName: "Somebody Else", contactPhone: "+919820044004", sourceRef: ref });

    // With no mobile sent, the institute still doesn't get the login's.
    const other = await makeUser("Another Private");
    await systemDb().update(users).set({ phone: "+919999911111" }).where(eq(users.id, other.id));
    const ref2 = uniq("wp");
    await call(`students/${ref2}`, { body: { name: "No Mobile", email: other.email } });
    expect((await systemDb().select().from(students).where(and(eq(students.universityId, s.uni.id), eq(students.userId, other.id))))[0]).toMatchObject({ contactPhone: null, displayName: "No Mobile" });
  });

  it("ties a student the institute already had to the website's ID", async () => {
    const email = emailFor(uniq("staff"));
    const userId = await addPerson(s.admin, { name: "Kabir Jain", email, role: "student" });
    const ref = uniq("wp");
    const res = await call(`students/${ref}`, { body: { name: "Kabir Jain", email, mobile: "9820055005" } });
    expect(res.json!.data).toMatchObject({ created: false, ref });
    expect((await systemDb().select().from(students).where(and(eq(students.universityId, s.uni.id), eq(students.userId, userId))))[0]).toMatchObject({ sourceRef: ref, source: "staff", contactPhone: "+919820055005" });
  });

  it("refuses a second student with an email one of their students already uses", async () => {
    const a = await signUp("Twin One");
    const res = await call(`students/${uniq("wp")}`, { body: { name: "Twin Two", email: emailFor(a.ref) } });
    expect(res.status).toBe(409);
    expect(res.json!.error).toMatchObject({ code: "email_in_use" });
    expect(res.json!.error.message).toContain(a.ref);
  });

  it("says which fields are wrong, and keeps a sentence with nothing personal in it", async () => {
    const ref = uniq("wp");
    const res = await call(`students/${ref}`, { body: { name: "R", email: "not-an-email", moblie: "98200 11001" } });
    expect(res.status).toBe(422);
    expect(res.json!.error.code).toBe("invalid");
    expect((res.json!.error.details as { field: string }[]).map((d) => d.field).sort()).toEqual(["(body)", "email", "name"].sort());
    const bad = await call(`students/${ref}`, { body: { name: "Riya Shah", email: emailFor(ref), mobile: "12345" } });
    expect(bad.status).toBe(422);
    expect(bad.json!.error.message).toContain("mobile");
    expect(await systemDb().select().from(students).where(eq(students.sourceRef, ref))).toHaveLength(0);

    // Spaces inside an ID and control characters in text are refused, not stored one way and looked up another.
    expect((await call("students/has%20space", { body: { name: "Riya Shah", email: emailFor(ref) } })).status).toBe(422);
    expect((await call(`students/${ref}`, { body: { name: "Riya\u0000Shah", email: emailFor(ref) } })).status).toBe(422);
    expect((await call(`students/${ref}`, { body: { name: "Riya Shah", email: emailFor(ref), extra: { note: "a\u0000b" } } })).status).toBe(422);

    const rows = await systemDb().select().from(connEvents).where(and(eq(connEvents.universityId, s.uni.id), eq(connEvents.ok, false)));
    expect(rows.map((r) => r.sentence)).toEqual(expect.arrayContaining(["A student was refused: some fields were missing or wrong."]));
    // The student's ID is left out too: some websites use the email or the mobile as the ID.
    expect(JSON.stringify(rows)).not.toMatch(new RegExp(`not-an-email|11001|12345|${ref}`));
  });

  it("two calls at once for the same student make one student", async () => {
    const ref = uniq("wp");
    const body = { name: "Race Rani", email: emailFor(ref), mobile: "9820088008" };
    const both = await Promise.all([call(`students/${ref}`, { body }), call(`students/${ref}`, { body })]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect(both.map((r) => r.json!.data.created).sort()).toEqual([false, true]);
    const rows = await systemDb().select().from(students).where(and(eq(students.universityId, s.uni.id), eq(students.sourceRef, ref)));
    expect(rows).toHaveLength(1);
    expect(await systemDb().select().from(roleAssignments).where(and(eq(roleAssignments.userId, rows[0].userId), eq(roleAssignments.universityId, s.uni.id)))).toHaveLength(1);

    // Two of their IDs with one email at once: one is the student, the other is told the email is in use.
    const email = emailFor(uniq("shared"));
    const [r1, r2] = [uniq("wp"), uniq("wp")];
    const pair = await Promise.all([call(`students/${r1}`, { body: { name: "Shared One", email } }), call(`students/${r2}`, { body: { name: "Shared Two", email } })]);
    expect(pair.map((r) => r.status).sort()).toEqual([200, 409]);
    // The same ID with two emails at once: one student, never a server error.
    const r3 = uniq("wp");
    const split = await Promise.all([call(`students/${r3}`, { body: { name: "Split", email: emailFor(uniq("a")) } }), call(`students/${r3}`, { body: { name: "Split", email: emailFor(uniq("b")) } })]);
    expect(split.map((r) => r.status)).toEqual([200, 200]);
    expect(await systemDb().select().from(students).where(and(eq(students.universityId, s.uni.id), eq(students.sourceRef, r3)))).toHaveLength(1);
  });

  it("with a test key says what would happen and saves nothing", async () => {
    const ref = uniq("wp");
    const before = (await systemDb().select().from(connEvents).where(eq(connEvents.universityId, s.uni.id))).length;
    const res = await call(`students/${ref}`, { key: test, body: { name: "Test Student", email: emailFor(ref), mobile: "9820066006" } });
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ mode: "test", data: { ref, created: true, name: "Test Student", student_id: expect.stringMatching(/^TU\/\d\d\/\d{4}$/) } });
    expect(await systemDb().select().from(students).where(eq(students.sourceRef, ref))).toHaveLength(0);
    expect(await systemDb().select().from(users).where(eq(users.email, emailFor(ref)))).toHaveLength(0);
    expect((await systemDb().select().from(connEvents).where(eq(connEvents.universityId, s.uni.id))).length).toBe(before);
    // A refused test call leaves nothing either.
    await call(`students/${ref}`, { key: test, body: { name: "Test Student", email: "nope" } });
    expect((await systemDb().select().from(connEvents).where(eq(connEvents.universityId, s.uni.id))).length).toBe(before);
  });

  it("needs a key, and a key reaches only its own institute", async () => {
    const ref = uniq("wp");
    expect((await call(`students/${ref}`, { key: null, body: { name: "No Key", email: emailFor(ref) } })).status).toBe(401);

    const other = await setupCourse({ name: "Other Institute", pricePaise: FEE });
    const otherKey = (await createApiKey(other.admin, { name: "Website", mode: "live" })).key;
    const mine = await signUp("Only Mine");
    // The other institute's key doesn't see this student: the same ref is a new student of its own.
    expect((await call(`students/${mine.ref}/sign-in-link`, { key: otherKey, method: "POST" })).status).toBe(404);
    const theirs = await call(`students/${mine.ref}`, { key: otherKey, body: { name: "Their Own", email: emailFor(uniq("theirs")) } });
    expect(theirs.json!.data.created).toBe(true);
    expect((await systemDb().select().from(students).where(eq(students.id, mine.student.id)))[0].displayName).toBe("Only Mine");
  });

  it("is for the website connection: an admin may call the service, a HOD or a student may not", async () => {
    const input = { name: "By Service", email: emailFor(uniq("svc")) };
    await expect(sendStudent(s.admin, uniq("wp"), input)).resolves.toMatchObject({ created: true });
    await expect(sendStudent(s.hod, uniq("wp"), input)).rejects.toMatchObject({ code: "forbidden" });
    await expect(sendStudent(await s.student("Plain Student"), uniq("wp"), input)).rejects.toMatchObject({ code: "forbidden" });
    // An admin in a session limited to one institute (a mobile code) can't make logins.
    await expect(sendStudent({ ...s.admin, limitedSession: "phone" }, uniq("wp"), input)).rejects.toMatchObject({ code: "forbidden" });
  });
});

describe("send an order", () => {
  it("records a new website course by itself and leaves the student waiting: not matched", async () => {
    const { ref, student } = await signUp("Fatima Khan");
    const course = { id: uniq("prod"), name: "Foundation, Class 10" };
    const orderRef = uniq("WC");
    const res = await call(`orders/${orderRef}`, { body: orderBody(ref, course, { amount_paise: 950_000 }) });
    expect(res.status).toBe(200);
    expect(res.json!.data).toEqual({
      ref: orderRef,
      created: true,
      status: "waiting",
      message: "Fatima Khan is waiting in Arrivals. Foundation, Class 10 isn't matched to a batch yet.",
      student: { ref, student_id: student.studentNo },
      batch: null,
      waiting: { reason: "not_matched", message: "Foundation, Class 10 isn't matched to a batch yet." },
    });
    const [row] = await systemDb().select().from(connCourses).where(and(eq(connCourses.universityId, s.uni.id), eq(connCourses.externalId, course.id)));
    expect(row).toMatchObject({ name: "Foundation, Class 10", orderCount: 1, batchId: null, decidedAt: null });
    expect((await listSiteCourses(s.admin)).find((c) => c.id === row.id)).toMatchObject({ choice: "new", orderCount: 1, batch: null });
    // No Zinny course is known yet, so the order is held by the connection.
    expect(await heldByRef(s, orderRef)).toMatchObject({ studentId: student.id, connCourseId: row.id, totalPaise: 950_000, orderId: null, paymentRef: "pay_Test123" });
    expect(await orderByRef(s, orderRef)).toBeUndefined();
    // One piece of news: the sign-up line is folded into the order's.
    const lines = await sentences(s);
    expect(lines).toContain("Fatima Khan signed up and paid ₹9,500 for Foundation, Class 10. Waiting in Arrivals: Foundation, Class 10 isn't matched to a batch yet.");
    expect(lines).not.toContain("Fatima Khan signed up. No order yet.");
  });

  it("places the student when the course is matched, the amount is the fee, and the batch has a seat and no clash", async () => {
    const course = await matchedCourse(s);
    const { ref, student } = await signUp("Riya Shah");
    const orderRef = uniq("WC");
    const res = await call(`orders/${orderRef}`, { body: orderBody(ref, course) });
    expect(res.json!.data).toMatchObject({
      created: true,
      status: "placed",
      message: "Riya Shah is placed in Data Analytics, Weekday morning.",
      batch: { id: s.batch.id, name: "Weekday morning", course: "Data Analytics" },
      waiting: null,
    });
    expect(await seatOf(student.userId, s.batch.id)).toBeTruthy();
    const order = await orderByRef(s, orderRef);
    expect(order).toMatchObject({ channel: "website", status: "paid", batchId: s.batch.id, totalPaise: FEE, basePaise: FEE, gstPaise: 0, gatewayPaymentId: "pay_Test123", waitingReason: null });
    expect(await heldByRef(s, orderRef)).toMatchObject({ orderId: order.id });
    expect(await sentences(s)).toContain(`Riya Shah signed up and paid ₹18,000 for ${course.name}. Placed in Data Analytics, Weekday morning.`);
    expect((await listSiteCourses(s.admin)).find((c) => c.id === course.rowId)).toMatchObject({ choice: "batch", orderCount: 2, batch: { id: s.batch.id } });
  });

  it("counts the fee as met by the price before tax too", async () => {
    const course = await matchedCourse(s);
    const { ref } = await signUp("Tax Split");
    const res = await call(`orders/${uniq("WC")}`, { body: orderBody(ref, course, { amount_paise: 2_124_000, tax_paise: 324_000 }) });
    expect(res.json!.data.status).toBe("placed");
    expect(feeMatches(FEE, FEE, 2_124_000)).toBe(true);
    expect(feeMatches(FEE, 1_525_424, FEE)).toBe(true);
    expect(feeMatches(FEE, 2_000_000, 2_000_000)).toBe(false);
    expect(feeMatches(0, 500, 500)).toBe(true);
  });

  it("leaves the student waiting when the amount differs from the fee", async () => {
    const course = await matchedCourse(s);
    const { ref, student } = await signUp("Arjun Mehta");
    const orderRef = uniq("WC");
    const res = await call(`orders/${orderRef}`, { body: orderBody(ref, course, { amount_paise: 2_000_000 }) });
    expect(res.json!.data).toMatchObject({ status: "waiting", batch: null, waiting: { reason: "amount_differs", message: "Paid ₹20,000. The fee is ₹18,000." } });
    expect(await seatOf(student.userId, s.batch.id)).toBeUndefined();
    // The Zinny course is known, so the money is in Sales at once, with no batch yet.
    expect(await orderByRef(s, orderRef)).toMatchObject({ status: "paid", batchId: null, enrolmentId: null, totalPaise: 2_000_000, courseId: s.course.id });
    expect(await sentences(s)).toContain(`Arjun Mehta signed up and paid ₹20,000 for ${course.name}. Waiting in Arrivals: paid ₹20,000. The fee is ₹18,000.`);
  });

  it("leaves the student waiting when the batch is full", async () => {
    const shop = await setupCourse({ name: "Full House", pricePaise: FEE, seatLimit: 1 });
    const key = (await createApiKey(shop.admin, { name: "Website", mode: "live" })).key;
    const course = await matchedCourse(shop, shop.batch.id, key);
    const a = await signUp("Seat Taker", shop, key);
    expect((await call(`orders/${uniq("WC")}`, { key, body: orderBody(a.ref, course) })).json!.data.status).toBe("placed");
    const b = await signUp("Late Comer", shop, key);
    const res = await call(`orders/${uniq("WC")}`, { key, body: orderBody(b.ref, course) });
    expect(res.json!.data).toMatchObject({ status: "waiting", waiting: { reason: "batch_full", message: "Weekday morning is full." } });
    expect(await seatOf(b.student.userId, shop.batch.id)).toBeUndefined();
  });

  it("leaves the student waiting when the batch clashes with one they are in, and names it", async () => {
    const shop = await setupCourse({ name: "Clash College", pricePaise: FEE });
    const key = (await createApiKey(shop.admin, { name: "Website", mode: "live" })).key;
    const physics = await createCourse(shop.hod, { departmentId: shop.dept.id, title: "Physics", pricePaise: 0 });
    const evening = await createBatch(shop.hod, { courseId: physics.id, name: "Same time", startDate: "2030-11-04", endDate: "2031-01-31", seatLimit: 20, slots: slots(WEEKDAYS, "10:00", "12:00"), faculty: [{ userId: shop.facultyUserId, role: "permanent_faculty" }] });
    await updateCourse(shop.hod, physics.id, { status: "published" });
    const course = await matchedCourse(shop, shop.batch.id, key);
    const { ref, student } = await signUp("Double Booked", shop, key);
    await addStudentToBatch(shop.admin, { batchId: evening.id, email: emailFor(ref) });

    const res = await call(`orders/${uniq("WC")}`, { key, body: orderBody(ref, course) });
    expect(res.json!.data).toMatchObject({ status: "waiting", waiting: { reason: "clash" } });
    expect(res.json!.data.waiting.message).toContain("Physics – Same time");
    expect(await seatOf(student.userId, shop.batch.id)).toBeUndefined();
  });

  it("keeps no name in the sentence when the student already studies the course", async () => {
    const course = await matchedCourse(s);
    const { ref, student } = await signUp("Zubin Twice");
    expect((await call(`orders/${uniq("WC")}`, { body: orderBody(ref, course) })).json!.data.status).toBe("placed");
    const res = await call(`orders/${uniq("WC")}`, { body: orderBody(ref, course) });
    expect(res.json!.data).toMatchObject({ status: "waiting", waiting: { reason: "already_enrolled" } });
    const rows = await systemDb().select().from(connEvents).where(eq(connEvents.studentId, student.id));
    expect(rows.map((r) => r.sentence)).toContain(`{student} paid ₹18,000 for ${course.name}. Waiting in Arrivals: they already study Data Analytics.`);
    expect(JSON.stringify(rows)).not.toContain("Zubin");
    // A course name can't smuggle the placeholder in.
    const { ref: ref2, student: s2 } = await signUp("Brace Tester");
    await call(`orders/${uniq("WC")}`, { body: orderBody(ref2, { id: uniq("prod"), name: "Maths {student} {x}" }) });
    const [row] = await systemDb().select().from(connEvents).where(and(eq(connEvents.studentId, s2.id), eq(connEvents.kind, "order")));
    expect(row.sentence.match(/\{student\}/g)).toHaveLength(1);
    expect(row.sentence).toContain("for Maths student x.");
  });

  it("the same order ID again changes nothing; with other details it is refused", async () => {
    const course = await matchedCourse(s);
    const { ref } = await signUp("Sent Twice");
    const orderRef = uniq("WC");
    const first = await call(`orders/${orderRef}`, { body: orderBody(ref, course) });
    const again = await call(`orders/${orderRef}`, { body: orderBody(ref, course) });
    expect(again.status).toBe(200);
    expect(again.json!.data).toEqual({ ...first.json!.data, created: false });
    expect(await systemDb().select().from(orders).where(and(eq(orders.universityId, s.uni.id), eq(orders.externalRef, orderRef)))).toHaveLength(1);
    expect((await systemDb().select().from(connCourses).where(eq(connCourses.id, course.rowId)))[0].orderCount).toBe(2);

    const other = await call(`orders/${orderRef}`, { body: orderBody(ref, course, { amount_paise: 100 }) });
    expect(other.status).toBe(409);
    expect(other.json!.error.code).toBe("external_ref_reused");

    // A held order (no Zinny order yet) answers again the same way.
    const { ref: ref2 } = await signUp("Held Twice");
    const unmatched = { id: uniq("prod"), name: "NEET Crash Course (Weekend)" };
    const heldRef = uniq("WC");
    const h1 = await call(`orders/${heldRef}`, { body: orderBody(ref2, unmatched) });
    const h2 = await call(`orders/${heldRef}`, { body: orderBody(ref2, unmatched) });
    expect(h2.json!.data).toEqual({ ...h1.json!.data, created: false });
    expect(await systemDb().select().from(connOrders).where(eq(connOrders.externalRef, heldRef))).toHaveLength(1);
  });

  it("a retry with the same Idempotency-Key gets the first answer back", async () => {
    const { ref } = await signUp("Retry Safe");
    const course = { id: uniq("prod"), name: "Olympiad Prep" };
    const orderRef = uniq("WC");
    const headers = { "idempotency-key": uniq("idem") };
    const first = await call(`orders/${orderRef}`, { body: orderBody(ref, course), headers });
    const again = await call(`orders/${orderRef}`, { body: orderBody(ref, course), headers });
    expect(again.headers.get("idempotent-replayed")).toBe("true");
    expect(again.json).toEqual(first.json);
  });

  it("asks for the student first, and checks the amounts and the time", async () => {
    const course = { id: uniq("prod"), name: "Anything" };
    const missing = await call(`orders/${uniq("WC")}`, { body: orderBody("nobody-here", course) });
    expect(missing.status).toBe(404);
    expect(missing.json!.error).toMatchObject({ code: "student_not_found" });
    expect(missing.json!.error.message).toContain("PUT /api/v1/students/nobody-here");

    const { ref } = await signUp("Careful Sender");
    const bad = await call(`orders/${uniq("WC")}`, { body: orderBody(ref, course, { amount_paise: 180.5, paid_at: "yesterday" }) });
    expect(bad.status).toBe(422);
    expect((bad.json!.error.details as { field: string }[]).map((d) => d.field).sort()).toEqual(["amount_paise", "paid_at"]);
    const tax = await call(`orders/${uniq("WC")}`, { body: orderBody(ref, course, { amount_paise: 100, tax_paise: 200 }) });
    expect(tax.status).toBe(422);
    expect(tax.json!.error.message).toContain("tax");
    const refused = await systemDb().select().from(connEvents).where(and(eq(connEvents.universityId, s.uni.id), eq(connEvents.ok, false), eq(connEvents.kind, "order")));
    expect(refused.some((r) => /^Order WC-[\w-]+ was refused: student not found\.$/.test(r.sentence))).toBe(true);
    // Nothing of a refused order is kept, and the course doesn't appear.
    expect(await systemDb().select().from(connCourses).where(eq(connCourses.externalId, course.id))).toHaveLength(0);
  });

  it("with a test key says what would happen and saves nothing", async () => {
    const course = await matchedCourse(s);
    const { ref, student } = await signUp("Dry Run");
    const orderRef = uniq("WC");
    const res = await call(`orders/${orderRef}`, { key: test, body: orderBody(ref, course) });
    expect(res.json).toMatchObject({ mode: "test", data: { created: true, status: "placed", message: "Dry Run is placed in Data Analytics, Weekday morning." } });
    expect(await orderByRef(s, orderRef)).toBeUndefined();
    expect(await heldByRef(s, orderRef)).toBeUndefined();
    expect(await seatOf(student.userId, s.batch.id)).toBeUndefined();
    expect((await systemDb().select().from(connCourses).where(eq(connCourses.id, course.rowId)))[0].orderCount).toBe(1);

    // A course the website has never sold doesn't appear from a test call.
    const fresh = { id: uniq("prod"), name: "Only In Test" };
    const waiting = await call(`orders/${uniq("WC")}`, { key: test, body: orderBody(ref, fresh) });
    expect(waiting.json!.data).toMatchObject({ status: "waiting", waiting: { reason: "not_matched" } });
    expect(await systemDb().select().from(connCourses).where(eq(connCourses.externalId, fresh.id))).toHaveLength(0);
  });

  it("with a test key answers for a student who was only sent with a test key", async () => {
    const course = await matchedCourse(s);
    const ref = uniq("wp");
    await call(`students/${ref}`, { key: test, body: { name: "Only Tested", email: emailFor(ref) } });
    const res = await call(`orders/${uniq("WC")}`, { key: test, body: orderBody(ref, course) });
    expect(res.status).toBe(200);
    expect(res.json!.data).toMatchObject({ status: "placed", student: { ref }, note: expect.stringContaining("a test key saves nothing") });
    expect(await systemDb().select().from(students).where(eq(students.sourceRef, ref))).toHaveLength(0);
    expect(await systemDb().select().from(users).where(eq(users.name, "A new student"))).toHaveLength(0);
    // A live key still asks for the student first.
    expect((await call(`orders/${uniq("WC")}`, { body: orderBody(ref, course) })).status).toBe(404);
  });

  it("is for the website connection: an admin may call the service, a HOD may not", async () => {
    const { ref } = await signUp("Service Order");
    const input = { studentRef: ref, courseId: uniq("prod"), courseName: "By Service", amountPaise: FEE, paidAt: new Date("2026-12-01T10:15:00+05:30") };
    await expect(sendOrder(s.admin, uniq("WC"), input)).resolves.toMatchObject({ status: "waiting" });
    await expect(sendOrder(s.hod, uniq("WC"), input)).rejects.toMatchObject({ code: "forbidden" });
  });
});

describe("courses that match themselves", () => {
  it("offers running batches, and only an admin chooses", async () => {
    const shop = await setupCourse({ name: "Match Maker", pricePaise: FEE });
    const key = (await createApiKey(shop.admin, { name: "Website", mode: "live" })).key;
    const course = await matchedCourse(shop, shop.batch.id, key);
    expect(await batchChoices(shop.admin)).toEqual([{ id: shop.batch.id, label: "Data Analytics, Weekday morning", timings: "Mon to Fri, 9 am to 11 am" }]);

    expect(await chooseForCourse(shop.admin, course.rowId, "ask")).toBe("ask");
    expect((await listSiteCourses(shop.admin))[0]).toMatchObject({ choice: "ask", batch: null });
    // "Ask me each time": a student who paid the exact fee still waits.
    const { ref } = await signUp("Asked For", shop, key);
    const res = await call(`orders/${uniq("WC")}`, { key, body: orderBody(ref, course) });
    expect(res.json!.data).toMatchObject({ status: "waiting", waiting: { reason: "not_matched", message: `You chose to place students of ${course.name} yourself.` } });

    await expect(chooseForCourse(shop.hod, course.rowId, "ask")).rejects.toMatchObject({ code: "forbidden" });
    await expect(listSiteCourses(shop.hod)).rejects.toMatchObject({ code: "forbidden" });
    await expect(batchChoices(shop.hod)).rejects.toMatchObject({ code: "forbidden" });
    await expect(chooseForCourse(s.admin, course.rowId, "ask")).rejects.toMatchObject({ code: "not_found" });
    await expect(chooseForCourse(shop.admin, course.rowId, { batchId: s.batch.id })).rejects.toMatchObject({ code: "not_found" });
    const log = await systemDb().select().from(auditLog).where(and(eq(auditLog.universityId, shop.uni.id), eq(auditLog.action, "connect.course_choice")));
    expect(log.length).toBe(2);
  });
});

describe("list courses", () => {
  it("lists published courses with open batches, the fee, timings and seats left", async () => {
    const shop = await setupCourse({ name: "Catalogue College", pricePaise: FEE, seatLimit: 5 });
    const key = (await createApiKey(shop.admin, { name: "Website", mode: "live" })).key;
    const draft = await createCourse(shop.hod, { departmentId: shop.dept.id, title: "Not Yet", pricePaise: 100 });
    await createBatch(shop.hod, { courseId: draft.id, name: "Hidden", startDate: "2030-11-04", endDate: "2031-01-31", seatLimit: 5, slots: slots([6], "09:00", "11:00"), faculty: [{ userId: shop.facultyUserId, role: "permanent_faculty" }] });
    await addStudentToBatch(shop.admin, { batchId: shop.batch.id, email: (await signUp("Seated", shop, key)).student.contactEmail! });

    const res = await call("courses", { key });
    expect(res.status).toBe(200);
    expect(res.json!.data).toEqual([
      {
        id: shop.course.id,
        title: "Data Analytics",
        description: "",
        fee_paise: FEE,
        tax_percent: 18,
        batches: [
          {
            id: shop.batch.id,
            name: "Weekday morning",
            starts_on: "2030-11-04",
            ends_on: "2031-01-31",
            timings: "Mon to Fri, 9 am to 11 am",
            slots: WEEKDAYS.map((weekday) => ({ weekday, start: "09:00", end: "11:00" })),
            seats: 5,
            seats_left: 4,
          },
        ],
      },
    ]);
    await expect(listWebsiteCourses(shop.hod)).rejects.toMatchObject({ code: "forbidden" });
    await expect(listWebsiteCourses(shop.admin)).resolves.toHaveLength(1);
  });
});

describe("get a sign-in link", () => {
  function jar(): CookieJar & { all: Map<string, string> } {
    const all = new Map<string, string>();
    return { all, get: (name) => (all.has(name) ? { value: all.get(name)! } : undefined), set: (name, value) => void all.set(name, value), delete: (name) => void all.delete(name) };
  }
  const client = { ip: "203.0.113.9", userAgent: "vitest" };

  it("returns a one-time link that signs the student in, and is never kept for retries", async () => {
    const { ref, student } = await signUp("Link Me");
    const headers = { "idempotency-key": uniq("idem") };
    const res = await call(`students/${ref}/sign-in-link`, { method: "POST", headers });
    expect(res.status).toBe(200);
    expect(res.json!.data).toEqual({ url: expect.stringMatching(/\/enter\/[A-Za-z0-9_-]{43}$/), expires_at: expect.any(String) });
    const token = (res.json!.data.url as string).split("/enter/")[1];
    await expect(redeemSignInLink(token, { jar: jar(), client })).resolves.toMatchObject({ status: "signed_in", userId: student.userId, universityId: s.uni.id });

    // A second call makes a second link; nothing of the first answer was stored.
    const again = await call(`students/${ref}/sign-in-link`, { method: "POST", headers });
    expect(again.headers.get("idempotent-replayed")).toBeNull();
    expect(again.json!.data.url).not.toBe(res.json!.data.url);
    expect(await systemDb().select().from(apiIdempotency).where(eq(apiIdempotency.key, headers["idempotency-key"]))).toHaveLength(0);
    // The link is used on the Button step; it is not news for the list.
    const rows = await systemDb().select().from(connEvents).where(and(eq(connEvents.studentId, student.id), eq(connEvents.kind, "link")));
    // One row per student, the latest use.
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(token);
    expect(await sentences(s)).not.toContain("Link Me opened their classes from your website.");
  });

  it("never opens a login somebody already had: the link leads to their own sign-in", async () => {
    const existing = await makeUser("Private Person");
    await systemDb().update(users).set({ phone: "+919999900000", passwordHash: await hashPassword("their-own-password") }).where(eq(users.id, existing.id));
    const ref = uniq("wp");
    await call(`students/${ref}`, { body: { name: "Somebody Else", email: existing.email } });
    // The API answers exactly as for any student.
    const res = await call(`students/${ref}/sign-in-link`, { method: "POST" });
    expect(res.status).toBe(200);
    expect(res.json!.data).toEqual({ url: expect.stringMatching(/\/enter\/[A-Za-z0-9_-]{43}$/), expires_at: expect.any(String) });
    const device = jar();
    await expect(redeemSignInLink((res.json!.data.url as string).split("/enter/")[1], { jar: device, client })).resolves.toEqual({ status: "sign_in_first", universitySlug: s.uni.slug, home: `/${s.uni.slug}/learn` });
    expect(device.all.size).toBe(0);
    expect(await systemDb().select().from(sessions).where(eq(sessions.userId, existing.id))).toHaveLength(0);

    // Signed in as themselves in this browser, the link just takes them to their classes.
    const own = jar();
    const { token } = await createSession(existing.id, "password", client);
    own.set(sessionCookieName(), token, { httpOnly: true, sameSite: "lax", secure: false, path: "/" });
    const second = await call(`students/${ref}/sign-in-link`, { method: "POST" });
    await expect(redeemSignInLink((second.json!.data.url as string).split("/enter/")[1], { jar: own, client })).resolves.toMatchObject({ status: "signed_in", userId: existing.id });
    expect(own.get(sessionCookieName())?.value).toBe(token);

    // A login the website's own call made is opened by its link (the test above), and its record says so.
    const fresh = await signUp("Made By Website");
    expect(fresh.student.websiteSignIn).toBe(true);
    expect((await systemDb().select().from(students).where(and(eq(students.universityId, s.uni.id), eq(students.userId, existing.id))))[0].websiteSignIn).toBe(false);
    // So is not a student the institute already had, when the website ties its ID to them.
    const email = emailFor(uniq("staff"));
    const userId = await addPerson(s.admin, { name: "Added By Staff", email, role: "student" });
    await call(`students/${uniq("wp")}`, { body: { name: "Added By Staff", email } });
    expect((await systemDb().select().from(students).where(and(eq(students.universityId, s.uni.id), eq(students.userId, userId))))[0].websiteSignIn).toBe(false);
  });

  it("refuses an unknown student, a student who has left, and a body", async () => {
    expect((await call("students/nobody-here/sign-in-link", { method: "POST" })).json!.error.code).toBe("student_not_found");
    const { ref, student } = await signUp("Has Left");
    expect((await call(`students/${ref}/sign-in-link`, { method: "POST", body: { anything: 1 } })).status).toBe(422);
    await systemDb().update(students).set({ status: "left" }).where(eq(students.id, student.id));
    const res = await call(`students/${ref}/sign-in-link`, { method: "POST" });
    expect(res.status).toBe(409);
    expect(res.json!.error.code).toBe("student_left");
  });

  it("with a test key returns a link that opens nothing", async () => {
    const { ref, student } = await signUp("Test Link");
    const res = await call(`students/${ref}/sign-in-link`, { method: "POST", key: test });
    expect(res.json).toMatchObject({ mode: "test", data: { url: expect.stringContaining("/enter/") } });
    expect(await systemDb().select().from(signInLinks).where(eq(signInLinks.studentId, student.id))).toHaveLength(0);
    await expect(redeemSignInLink((res.json!.data.url as string).split("/enter/")[1], { jar: jar(), client })).resolves.toEqual({ status: "invalid" });
  });
});

describe("what arrived, as sentences", () => {
  it("masks personal details in the payload it keeps", () => {
    expect(
      maskPayload({ ref: "wp-1", name: "Riya Shah", email: "riya@gmail.com", mobile: "98200 11127", guardian_name: "Meena Shah", guardian_mobile: "+919820022002", school: "St. Xavier's", city: "Mumbai", extra: { board: "CBSE", aadhaar: "1234" }, amount_paise: 1800000, course_name: "JEE Main 2027 (Morning)" }),
    ).toEqual({
      ref: "wp-1",
      name: "R•••",
      email: "r•••",
      mobile: "•••127",
      guardian_name: "•••",
      guardian_mobile: "•••002",
      school: "•••",
      city: "•••",
      extra: { keys: ["board", "aadhaar"] },
      amount_paise: 1800000,
      course_name: "JEE Main 2027 (Morning)",
    });
    expect(maskPayload("text")).toEqual({});
    expect(maskPayload({ nested: { email: "a@b.c" }, address_line: "12 Hill Road" })).toEqual({ nested: "•••", address_line: "•••" });
  });

  it("keeps no name or contact in the row, and follows the student record's name", async () => {
    const { ref, student } = await signUp("Erasable Person", s, live, { mobile: "9820077127" });
    const rows = await systemDb().select().from(connEvents).where(eq(connEvents.studentId, student.id));
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toMatch(/Erasable|9820077127/);
    expect(rows[0].payload).toMatchObject({ ref, name: "E•••", mobile: "•••127" });
    await systemDb().update(students).set({ displayName: "Erased student" }).where(eq(students.id, student.id));
    expect(await sentences(s)).toContain("Erased student signed up. No order yet.");
    expect(fillSentence("{student} signed up.", null)).toBe("A student signed up.");
    expect(fillSentence("{student} signed up.", "A $& B")).toBe("A $& B signed up.");
    expect(rupees(1_800_000)).toBe("₹18,000");
    expect(rupees(1_800_050)).toBe("₹18,000.50");
  });

  it("D8: a website ID is masked only when it looks like an email or a mobile", () => {
    // Ordinary IDs are what staff look for: they stay as sent.
    for (const plain of ["wp-1042", "WC-1042", "1042", "2026120001", "user:77", "sw-0123456789abcdef", "A.B_C"]) expect([plain, maskRef(plain)]).toEqual([plain, plain]);
    expect(maskRef("riya.shah@gmail.com")).toBe("r•••");
    expect(maskRef("Riya@Example.Test")).toBe("R•••");
    expect(maskRef("9820011127")).toBe("•••127");
    expect(maskRef("919820011127")).toBe("•••127");
    expect(maskRef("09820011127")).toBe("•••127");
    expect(maskRef("98200-11127")).toBe("•••127");
    expect(maskRef("91.98200.11127")).toBe("•••127");
    // The payload's own IDs go through the same rule, whatever else it holds.
    expect(maskPayload({ ref: "riya@gmail.com", student_ref: "9820011127", course_id: "prod-7" })).toEqual({ ref: "r•••", student_ref: "•••127", course_id: "prod-7" });
    expect(maskPayload({ ref: "WC-1042", student_ref: "wp-1042" })).toEqual({ ref: "WC-1042", student_ref: "wp-1042" });
  });

  it("D8: a student ID that is an email or a mobile is never kept in the log or the audit trail, and still finds the student", async () => {
    const shop = await setupCourse({ name: "Email As ID Classes", pricePaise: FEE });
    const key = (await createApiKey(shop.admin, { name: "Website", mode: "live" })).key;
    const tail = String(Date.now() % 1_000_000).padStart(6, "0");
    const emailRef = `riya.d8.${tail}@gmail.com`;
    const mobileRef = `9821${tail}`;
    const course = { id: uniq("prod"), name: "JEE Main 2027 (Morning)" };

    for (const ref of [emailRef, mobileRef]) {
      const path = `students/${ref}`;
      const body = { name: "Riya Shah", email: emailFor(uniq("d8")), mobile: "98200 11001" };
      const first = await call(path, { key, body });
      expect(first.status, JSON.stringify(first.json)).toBe(200);
      // The website gets its own ID back as it sent it, and the record is found by it.
      expect(first.json!.data).toMatchObject({ ref, created: true });
      const [student] = await systemDb().select().from(students).where(and(eq(students.universityId, shop.uni.id), eq(students.sourceRef, ref)));
      expect(student).toBeTruthy();
      // Sent again, it is the same student: the real ID is still the lookup key.
      expect((await call(path, { key, body: { ...body, city: "Pune" } })).json!.data).toMatchObject({ ref, created: false, student_id: student.studentNo });
      const order = await call(`orders/${uniq("WC")}`, { key, body: orderBody(ref, course) });
      expect(order.json!.data).toMatchObject({ created: true, student: { ref, student_id: student.studentNo } });
      expect((await call(`${path}/sign-in-link`, { method: "POST", key })).status).toBe(200);
      // An order for an ID nobody has is refused, and the refusal is kept too.
      expect((await call(`orders/${uniq("WC")}`, { key, body: orderBody(`x${ref}`, course) })).status).toBe(404);
    }

    const events = await systemDb().select().from(connEvents).where(eq(connEvents.universityId, shop.uni.id));
    const audits = await systemDb().select().from(auditLog).where(eq(auditLog.universityId, shop.uni.id));
    expect(events.filter((e) => e.kind === "order" && e.ok)).toHaveLength(2);
    expect(audits.filter((a) => a.action === "connect.student")).toHaveLength(2);
    expect(audits.filter((a) => a.action === "connect.order")).toHaveLength(2);
    for (const kept of [JSON.stringify(events), JSON.stringify(audits)]) {
      expect(kept).not.toContain(emailRef);
      expect(kept).not.toContain(mobileRef);
      expect(kept).not.toContain("gmail.com");
    }
    // What is kept still tells two students apart.
    expect(audits.filter((a) => a.action === "connect.student").map((a) => (a.data as { ref: string }).ref).sort()).toEqual(["r•••", `•••${mobileRef.slice(-3)}`].sort());
    expect(events.filter((e) => e.kind === "order" && e.ok).map((e) => (e.payload as { student_ref: string }).student_ref).sort()).toEqual(["r•••", `•••${mobileRef.slice(-3)}`].sort());
  });

  it("stops keeping refusals from a website stuck in a loop", async () => {
    const shop = await setupCourse({ name: "Loop Institute" });
    const sys = systemActorFor(shop.uni.id);
    for (let i = 0; i < REFUSALS_AN_HOUR + 5; i++) await logRefusal(sys, { kind: "order", sentence: `An order ${i} was refused: invalid.` });
    expect(await systemDb().select().from(connEvents).where(eq(connEvents.universityId, shop.uni.id))).toHaveLength(REFUSALS_AN_HOUR);
  });

  it("is for whoever manages the connection, and old sentences are cleared", async () => {
    await expect(listHeard(s.hod)).rejects.toMatchObject({ code: "forbidden" });
    await expect(pruneEvents(s.hod)).rejects.toMatchObject({ code: "forbidden" });
    const shop = await setupCourse({ name: "Old News" });
    const old = new Date(Date.now() - 100 * 86_400_000);
    await systemDb().insert(connEvents).values([
      { universityId: shop.uni.id, kind: "student", ok: true, sentence: "Old.", createdAt: old },
      { universityId: shop.uni.id, kind: "student", ok: true, sentence: "New." },
    ]);
    expect(await pruneEvents(shop.admin)).toBe(1);
    expect(await sentences(shop)).toEqual(["New."]);
  });
});

describe("the people it never becomes", () => {
  it("a website student who is also staff elsewhere gets only the student role here", async () => {
    const elsewhere = await setupCourse({ name: "Elsewhere" });
    const staff = await person("Busy Teacher", "institute_admin", { universityId: elsewhere.uni.id });
    const ref = uniq("wp");
    await call(`students/${ref}`, { body: { name: "Busy Teacher", email: staff.user.email } });
    const roles = await systemDb().select().from(roleAssignments).where(and(eq(roleAssignments.userId, staff.user.id), eq(roleAssignments.universityId, s.uni.id)));
    expect(roles.map((r) => r.role)).toEqual(["student"]);
  });
});
