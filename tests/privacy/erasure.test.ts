/** Download my data (PAN masked), and erasure: personal fields anonymised, KYC deleted, invoices kept. */
import { afterAll, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { closeDb, systemDb } from "@/db/client";
import { auditLog, invoices, notifications, orders, roleAssignments, students, users } from "@/db/schema";
import { loadActor } from "@/server/actor";
import { updateStudent } from "@/server/core";
import { confirmPayment } from "@/server/services/enrolment";
import { addPerson } from "@/server/services/users";
import { saveKyc } from "@/modules/onboarding/services/kyc";
import { onbStudentKyc } from "@/modules/onboarding/schema";
import { dpdpConsents, dpdpRequests } from "@/modules/privacy/schema";
import { idnJoinRequests } from "@/modules/identity/schema";
import { decideJoinRequest, getJoinSettings, joinWithCode, listJoinRequests } from "@/modules/identity/joining";
import { exportMyData, ERASED_NAME, erasedEmail } from "@/modules/privacy/services/erasure";
import { decidePlatformRequest, decideRequest, fileRequest, myRequests } from "@/modules/privacy/services/requests";
import { grantConsent } from "@/modules/privacy/services/consents";
import { buyRecordings, grant, makeUniversity, makeUser, setupCourse } from "../fixtures";
import { drainEvents, eventsOfType } from "../helpers/events";
import { teamMember } from "./helpers";

afterAll(closeDb);

async function paidStudentWithKyc() {
  const t = await setupCourse({ name: "Erasure Uni", pricePaise: 150_000 });
  const student = await t.student("Kiran Erasure");
  await saveKyc(student, { pan: "ABCDE1234F", aadhaarLast4: "4321", consent: true });
  const held = await buyRecordings(student, t.batch.id);
  await confirmPayment(t.uni.id, { orderId: held.order.id, gatewayPaymentId: `pay_${held.order.id.slice(0, 8)}` });
  return { ...t, student };
}

describe("download my data", () => {
  it("contains the profile, enrolments, orders and KYC with the PAN masked, never the PAN", async () => {
    const { student } = await paidStudentWithKyc();
    const data = await exportMyData(student);
    const json = JSON.stringify(data);
    expect(data.profile?.name).toBe("Kiran Erasure");
    expect(data.kyc).toEqual([expect.objectContaining({ status: "on file", pan: "XXXXX1234F", aadhaarLast4: "4321" })]);
    expect(json).not.toContain("ABCDE1234F");
    expect(json).not.toContain("panCipher");
    expect(data.enrolments.length).toBeGreaterThanOrEqual(1);
    expect(data.orders).toEqual([expect.objectContaining({ status: "paid", total: "₹1770.00", invoiceNumber: expect.any(String) })]);
    // The download itself is logged as an answered access request.
    expect((await myRequests(student)).some((r) => r.kind === "access" && r.status === "completed")).toBe(true);
  });
});

describe("erasure", () => {
  it("anonymises personal fields and deletes KYC, but keeps invoices and the consent log", async () => {
    const { student, admin, uni } = await paidStudentWithKyc();
    await grantConsent(student, "marketing", { ip: null });
    const [invoiceBefore] = await systemDb().select().from(invoices).innerJoin(orders, eq(orders.id, invoices.orderId)).where(eq(orders.userId, student.userId));
    expect(invoiceBefore.invoices.buyerName).toBe("Kiran Erasure");

    const req = await fileRequest(student, { kind: "erasure", details: "Please erase my account." });
    expect(req.dueOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const { request, erased } = await decideRequest(admin, { requestId: req.id, status: "completed", response: "" });

    expect(erased).toMatchObject({ anonymised: true, kycDeleted: 1, invoicesKept: 1 });
    expect(request.status).toBe("completed");
    expect(request.response).toMatch(/GST invoice/);

    const [u] = await systemDb().select().from(users).where(eq(users.id, student.userId));
    expect(u).toMatchObject({ name: ERASED_NAME, phone: null, passwordHash: null });
    expect(u.email).toMatch(/@erased\.invalid$/);
    expect(await systemDb().select().from(onbStudentKyc).where(eq(onbStudentKyc.userId, student.userId))).toEqual([]);

    // Invoices stay, exactly as issued: GST law requires them.
    const [invoiceAfter] = await systemDb().select().from(invoices).where(eq(invoices.id, invoiceBefore.invoices.id));
    expect(invoiceAfter).toEqual(invoiceBefore.invoices);
    // The consent log stays, withdrawn.
    const consents = await systemDb().select().from(dpdpConsents).where(eq(dpdpConsents.userId, student.userId));
    expect(consents.length).toBeGreaterThan(0);
    expect(consents.filter((c) => c.universityId === uni.id).every((c) => c.withdrawnAt)).toBe(true);
    // Their roles here have ended.
    const roles = await systemDb().select().from(roleAssignments).where(eq(roleAssignments.userId, student.userId));
    expect(roles.every((r) => r.revokedAt)).toBe(true);
  });

  it("clears the institute's own copy of their details too, and keeps the student ID", async () => {
    const { admin, uni } = await paidStudentWithKyc();
    const userId = await addPerson(admin, { name: "Record Rekha", email: `rekha.${Date.now()}@test.zinny`, role: "student" });
    const [before] = await systemDb().select().from(students).where(eq(students.userId, userId));
    await updateStudent(admin, before.id, { guardianName: "Mrs Rao", contactPhone: "9000000009", city: "Nagpur", sourceRef: "wp-31" });
    const req = await fileRequest(await loadActor(userId, uni.id, { session: null }), { kind: "erasure", details: "" });
    await decideRequest(admin, { requestId: req.id, status: "completed", response: "" });
    const [after] = await systemDb().select().from(students).where(eq(students.userId, userId));
    expect(after).toMatchObject({ studentNo: before.studentNo, displayName: ERASED_NAME, contactEmail: null, contactPhone: null, guardianName: null, city: null, sourceRef: null, status: "left" });
  });

  it("keeps the shared sign-in when the person still studies at another institute", async () => {
    const { student, admin } = await paidStudentWithKyc();
    const other = await makeUniversity("Other Institute");
    await grant(student.userId, "student", { universityId: other.id });
    const req = await fileRequest(await loadActor(student.userId, admin.universityId, { session: null }), { kind: "erasure", details: "" });
    const { erased } = await decideRequest(admin, { requestId: req.id, status: "completed", response: "Done." });
    expect(erased).toMatchObject({ anonymised: false, kycDeleted: 1 });
    const [u] = await systemDb().select().from(users).where(eq(users.id, student.userId));
    expect(u.name).toBe("Kiran Erasure");
  });

  it("D7: clears the name, email and message kept in the person's join requests", async () => {
    const t = await setupCourse({ name: "Join Erasure Uni" });
    const { code } = await getJoinSettings(t.admin);
    const learner = await makeUser("Jaya Joiner");
    const asked = await joinWithCode(learner.id, { code, departmentId: t.dept.id, message: "I am Jaya Joiner, roll no. 12" });
    if (asked.status !== "requested") throw new Error("expected a request");
    await decideJoinRequest(t.admin, asked.requestId, { accept: true, departmentIds: [t.dept.id] });
    const requestOf = async () => (await systemDb().select().from(idnJoinRequests).where(eq(idnJoinRequests.id, asked.requestId)))[0];
    expect(await requestOf()).toMatchObject({ name: "Jaya Joiner", email: learner.email, status: "approved" });

    const req = await fileRequest(await loadActor(learner.id, t.uni.id, { session: null }), { kind: "erasure", details: "" });
    const { erased } = await decideRequest(t.admin, { requestId: req.id, status: "completed", response: "" });
    expect(erased).toMatchObject({ anonymised: true });

    // Privacy says who was erased; each module clears its own copies (here identity's join requests).
    const [event] = await eventsOfType("user.erased", t.uni.id);
    expect(event.payload).toEqual({ userId: learner.id, loginErased: true, name: ERASED_NAME, email: erasedEmail(learner.id) });
    await drainEvents({ universityId: t.uni.id });

    const after = await requestOf();
    expect(after).toMatchObject({ name: ERASED_NAME, email: erasedEmail(learner.id), message: null, status: "approved", userId: learner.id });
    expect(JSON.stringify(after)).not.toMatch(/Jaya|Joiner/);
    expect(JSON.stringify(after)).not.toContain(learner.email);
    // The staff who answer requests no longer read the name either.
    expect((await listJoinRequests(t.admin, "decided")).find((q) => q.id === asked.requestId)).toMatchObject({ name: ERASED_NAME });
    // Nor does the notification that told them about the request.
    const told = (await systemDb().select().from(notifications).where(eq(notifications.universityId, t.uni.id))).filter((n) => n.kind === "join.requested");
    expect(told.map((n) => n.title)).toEqual(told.map(() => "Someone asked to join"));
    expect(told.length).toBeGreaterThan(0);
    expect(JSON.stringify(told)).not.toMatch(/Jaya|Joiner/);
  });

  it("D7: a login that stays (another institute) keeps its requests elsewhere; only this institute's are cleared", async () => {
    const here = await setupCourse({ name: "Erase Here Uni" });
    const there = await setupCourse({ name: "Stay There Uni" });
    const waiting = await setupCourse({ name: "Still Asking Uni" });
    const learner = await makeUser("Devi Double");
    const ask = async (t: typeof here) => {
      const r = await joinWithCode(learner.id, { code: (await getJoinSettings(t.admin)).code, departmentId: t.dept.id, message: "Devi here" });
      if (r.status !== "requested") throw new Error("expected a request");
      return r.requestId;
    };
    const atHere = await ask(here);
    const atThere = await ask(there);
    const atWaiting = await ask(waiting);
    await decideJoinRequest(here.admin, atHere, { accept: true, departmentIds: [here.dept.id] });
    await decideJoinRequest(there.admin, atThere, { accept: true, departmentIds: [there.dept.id] });

    const req = await fileRequest(await loadActor(learner.id, here.uni.id, { session: null }), { kind: "erasure", details: "" });
    const { erased } = await decideRequest(here.admin, { requestId: req.id, status: "completed", response: "Done." });
    expect(erased).toMatchObject({ anonymised: false });
    await drainEvents({ universityId: here.uni.id });

    const rows = new Map((await systemDb().select().from(idnJoinRequests).where(eq(idnJoinRequests.userId, learner.id))).map((r) => [r.id, r]));
    expect(rows.get(atHere)).toMatchObject({ name: ERASED_NAME, email: erasedEmail(learner.id), message: null });
    expect(rows.get(atThere)).toMatchObject({ name: "Devi Double", email: learner.email, message: "Devi here", status: "approved" });
    expect(rows.get(atWaiting)).toMatchObject({ name: "Devi Double", email: learner.email, status: "pending" });
  });

  it("D7: when the login itself is erased, requests at every institute are cleared and a waiting one is withdrawn", async () => {
    const here = await setupCourse({ name: "Erase All Uni" });
    const declined = await setupCourse({ name: "Declined Uni" });
    const waiting = await setupCourse({ name: "Waiting Uni" });
    const learner = await makeUser("Gita Gone");
    const ask = async (t: typeof here) => {
      const r = await joinWithCode(learner.id, { code: (await getJoinSettings(t.admin)).code, departmentId: t.dept.id, message: "Gita, from the open day" });
      if (r.status !== "requested") throw new Error("expected a request");
      return r.requestId;
    };
    const atHere = await ask(here);
    const atDeclined = await ask(declined);
    const atWaiting = await ask(waiting);
    await decideJoinRequest(here.admin, atHere, { accept: true, departmentIds: [here.dept.id] });
    await decideJoinRequest(declined.admin, atDeclined, { accept: false, departmentIds: [], note: "Admissions are closed." });
    expect(await listJoinRequests(waiting.admin)).toHaveLength(1);

    const req = await fileRequest(await loadActor(learner.id, here.uni.id, { session: null }), { kind: "erasure", details: "" });
    const { erased } = await decideRequest(here.admin, { requestId: req.id, status: "completed", response: "" });
    expect(erased).toMatchObject({ anonymised: true });
    await drainEvents({ universityId: here.uni.id });

    const rows = await systemDb().select().from(idnJoinRequests).where(eq(idnJoinRequests.userId, learner.id));
    expect(rows).toHaveLength(3);
    for (const r of rows) expect(r).toMatchObject({ name: ERASED_NAME, email: erasedEmail(learner.id), message: null });
    expect(JSON.stringify(rows)).not.toMatch(/Gita|Gone/);
    // Nobody is left to admit: the request that was waiting no longer waits.
    expect(rows.find((r) => r.id === atWaiting)).toMatchObject({ status: "cancelled" });
    expect(await listJoinRequests(waiting.admin)).toHaveLength(0);
    // Each institute's own audit log says its copy was cleared, without the name.
    const logs = await systemDb().select().from(auditLog).where(and(eq(auditLog.action, "user.join_request_erase"), inArray(auditLog.entityId, [atHere, atDeclined, atWaiting])));
    expect(logs.map((l) => l.universityId).sort()).toEqual([here.uni.id, declined.uni.id, waiting.uni.id].sort());
    expect(JSON.stringify(logs)).not.toMatch(/Gita|Gone/);

    // Delivered twice, it changes nothing more.
    await drainEvents({ universityId: here.uni.id });
    expect(await systemDb().select().from(auditLog).where(and(eq(auditLog.action, "user.join_request_erase"), inArray(auditLog.entityId, [atHere, atDeclined, atWaiting])))).toHaveLength(3);
  });

  it("D7: the reason staff wrote when they declined goes too, as it is written about the person", async () => {
    const here = await setupCourse({ name: "Decline Note Uni" });
    const learner = await makeUser("Noor Noted");
    const first = await joinWithCode(learner.id, { code: (await getJoinSettings(here.admin)).code, departmentId: here.dept.id, message: "" });
    if (first.status !== "requested") throw new Error("expected a request");
    await decideJoinRequest(here.admin, first.requestId, { accept: false, departmentIds: [], note: "Noor's marksheet was not clear. Ask again with a better scan." });
    // Asked again and accepted, so there is someone here to erase.
    const again = await joinWithCode(learner.id, { code: (await getJoinSettings(here.admin)).code, departmentId: here.dept.id, message: "" });
    if (again.status !== "requested") throw new Error("expected a second request");
    await decideJoinRequest(here.admin, again.requestId, { accept: true, departmentIds: [here.dept.id] });

    const req = await fileRequest(await loadActor(learner.id, here.uni.id, { session: null }), { kind: "erasure", details: "" });
    await decideRequest(here.admin, { requestId: req.id, status: "completed", response: "" });
    await drainEvents({ universityId: here.uni.id });

    const rows = await systemDb().select().from(idnJoinRequests).where(eq(idnJoinRequests.userId, learner.id));
    expect(rows).toHaveLength(2);
    // The decision stays; what was written about the person does not.
    expect(rows.find((r) => r.id === first.requestId)).toMatchObject({ status: "rejected", decisionNote: null, name: ERASED_NAME });
    expect(JSON.stringify(rows)).not.toMatch(/Noor|marksheet/);

    // Delivered again, nothing more is cleared or logged.
    const cleared = () => systemDb().select().from(auditLog).where(and(eq(auditLog.action, "user.join_request_erase"), inArray(auditLog.entityId, [first.requestId, again.requestId])));
    const before = (await cleared()).length;
    await drainEvents({ universityId: here.uni.id });
    expect(await cleared()).toHaveLength(before);
  });

  it("D7: Zinny erasing a learner it holds clears the requests they sent to institutes", async () => {
    const t = await setupCourse({ name: "Asked Once Uni" });
    const learner = await makeUser("Mohan Market");
    const asked = await joinWithCode(learner.id, { code: (await getJoinSettings(t.admin)).code, departmentId: t.dept.id, message: "Mohan, evening batch please" });
    if (asked.status !== "requested") throw new Error("expected a request");
    const zinnyStaff = await teamMember("super_admin");
    const req = await fileRequest(await loadActor(learner.id, null, { session: null }), { kind: "erasure", details: "" });
    const { erased } = await decidePlatformRequest(zinnyStaff, { requestId: req.id, status: "completed", response: "" });
    expect(erased).toMatchObject({ anonymised: true });
    await drainEvents({ universityId: null });
    const [row] = await systemDb().select().from(idnJoinRequests).where(eq(idnJoinRequests.id, asked.requestId));
    expect(row).toMatchObject({ name: ERASED_NAME, email: erasedEmail(learner.id), message: null, status: "cancelled" });
  });

  it("a refusal needs a reason, and closed requests stay closed", async () => {
    const { student, admin } = await paidStudentWithKyc();
    const req = await fileRequest(student, { kind: "correction", details: "My name is spelt wrong on my certificate." });
    await expect(decideRequest(admin, { requestId: req.id, status: "refused", response: "No" })).rejects.toThrow(/why/);
    await decideRequest(admin, { requestId: req.id, status: "refused", response: "Certificates show the name you gave at enrolment; change it on your profile first." });
    await expect(decideRequest(admin, { requestId: req.id, status: "completed", response: "Done" })).rejects.toThrow(/already closed/);
    const [row] = await systemDb().select().from(dpdpRequests).where(eq(dpdpRequests.id, req.id));
    expect(row.status).toBe("refused");
  });

  it("one open request of a kind at a time", async () => {
    const { student } = await paidStudentWithKyc();
    await fileRequest(student, { kind: "grievance", details: "Nobody answered my email about my data." });
    await expect(fileRequest(student, { kind: "grievance", details: "Still nobody answered my email." })).rejects.toThrow(/already have/);
  });
});
