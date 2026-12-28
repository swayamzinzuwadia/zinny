import "server-only";
/**
 * Joining an institute with its joining code.
 *
 * Every institute has a short code (made the first time someone needs it). A learner types
 * it when signing up, or later from /join. The institute chooses what happens next:
 *  - "instant": the learner becomes a student straight away;
 *  - "approval" (the default): a join request waits until an Institute Admin, or the HOD of
 *    the department the learner picked, accepts it and chooses the student's departments.
 * Inside the institute a student only sees the courses of their departments (core students.ts).
 *
 * Brief exception (as for sign-up in auth.ts): the learner has no role in the institute yet,
 * so their side runs on the system connection; the admin side runs under row-level security.
 */
import { randomInt } from "node:crypto";
import { and, desc, eq, inArray, isNotNull, isNull, ne, or } from "drizzle-orm";
import { systemDb, type Tx } from "@/db/client";
import { departments, roleAssignments, universities, users } from "@/db/schema";
import type { DomainEvent } from "@/contracts/events";
import {
  addStudentDepartmentsTx,
  admitStudentTx,
  assertCan,
  audit,
  ensureStudentRoleTx,
  hodsOf,
  notify,
  reach,
  retitleNotifications,
  sendEmail,
  settleNotifications,
  systemActorFor,
  withTenant,
  type Actor,
} from "@/server/core";
import { ConflictError, NotFoundError, ValidationError } from "@/server/errors";
import { personActor } from "@/server/auth/audit";
import { LIMITS, appUrl, humanDuration } from "@/server/auth/config";
import { lockedUntil, recordFailure, throttleKey } from "@/server/auth/throttle";
import { mktLearners } from "@/modules/marketplace/schema";
import { joinDecisionEmail } from "./emails";
import { landingFor } from "./labels";
import { idnJoinRequests, idnSettings } from "./schema";

export type JoinMode = "approval" | "instant";

/* ───────────────────────────── Codes ───────────────────────────── */

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O or 1/I mix-ups
const CODE_LENGTH = 6;

function newCode() {
  return Array.from({ length: CODE_LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
}

/** "brt-4k9q " → "BRT4K9Q": what people type is forgiving about case, spaces and dashes. */
export function normaliseCode(raw: string | null | undefined) {
  return (raw ?? "").toUpperCase().replace(/[\s-]/g, "");
}

/**
 * The institute a joining code belongs to, with its departments for the student to pick from.
 * `only`: on an institute's own address, a code of any other institute counts as no match, so
 * the answer never names the other one.
 */
export async function findInstituteByCode(raw: string | null | undefined, only: string | null = null) {
  const code = normaliseCode(raw);
  if (!/^[A-Z0-9]{4,12}$/.test(code)) return null;
  const [row] = await systemDb()
    .select({ id: universities.id, slug: universities.slug, name: universities.name, status: universities.status, joinMode: idnSettings.joinMode })
    .from(idnSettings)
    .innerJoin(universities, eq(universities.id, idnSettings.universityId))
    .where(eq(idnSettings.joinCode, code));
  if (!row || row.status !== "active" || (only !== null && row.id !== only)) return null;
  const depts = await systemDb()
    .select({ id: departments.id, name: departments.name })
    .from(departments)
    .where(eq(departments.universityId, row.id))
    .orderBy(departments.name);
  return { id: row.id, slug: row.slug, name: row.name, code, joinMode: row.joinMode as JoinMode, departments: depts };
}

export type JoinTarget = NonNullable<Awaited<ReturnType<typeof findInstituteByCode>>>;

/**
 * findInstituteByCode for a code someone typed: codes that match nothing are counted per person
 * and per network (LIMITS.joinCodeGuesses), and too many pause joining by code for a while.
 */
export async function findInstituteByTypedCode(
  raw: string | null | undefined,
  who: { userId?: string | null; ip?: string | null },
  now = new Date(),
  only: string | null = null,
) {
  const keys = [who.userId ? throttleKey("join-code-user", who.userId) : null, who.ip ? throttleKey("join-code-ip", who.ip) : null].filter((k): k is string => !!k);
  for (const key of keys) {
    const until = await lockedUntil(key, now);
    if (until) {
      throw new ValidationError(`Too many joining codes didn't match an institute. Try again in ${humanDuration(until.getTime() - now.getTime())}, and check the code with your institute.`, "code_locked");
    }
  }
  const target = await findInstituteByCode(raw, only);
  if (!target) for (const key of keys) await recordFailure(key, LIMITS.joinCodeGuesses, now);
  return target;
}

/* ───────────────────────────── Learner side ───────────────────────────── */

export type JoinResult = { status: "joined"; landing: string; institute: string } | { status: "requested"; institute: string; requestId: string };

/** People who are told about a new request: every Institute Admin, and the picked department's HODs. */
async function admitters(tx: Tx, universityId: string, departmentId: string | null) {
  const admins = await tx
    .select({ userId: roleAssignments.userId })
    .from(roleAssignments)
    .where(and(eq(roleAssignments.universityId, universityId), eq(roleAssignments.role, "institute_admin"), isNull(roleAssignments.revokedAt)));
  const hods = departmentId ? await hodsOf(tx, departmentId) : [];
  return [...new Set([...admins.map((a) => a.userId), ...hods])];
}

/**
 * Joins (or asks to join) the institute inside an open system transaction. Used by sign-up
 * with a code and by /join. The person must already exist.
 */
export async function joinTx(
  tx: Tx,
  target: JoinTarget,
  person: { id: string; name: string; email: string },
  opts: { departmentId?: string | null; message?: string | null } = {},
): Promise<JoinResult> {
  const departmentId = opts.departmentId && target.departments.some((d) => d.id === opts.departmentId) ? opts.departmentId : null;
  const me = personActor(target.id, person.id);

  const [already] = await tx
    .select({ id: roleAssignments.id })
    .from(roleAssignments)
    .where(
      and(
        eq(roleAssignments.userId, person.id),
        eq(roleAssignments.universityId, target.id),
        inArray(roleAssignments.role, ["student", "alumni"]),
        isNull(roleAssignments.revokedAt),
      ),
    );
  if (already) return { status: "joined", landing: landingFor(target.slug, "student"), institute: target.name };

  if (target.joinMode === "instant") {
    await ensureStudentRoleTx(tx, me, person.id, { source: "joining_code" });
    if (departmentId) await addStudentDepartmentsTx(tx, me, person.id, [departmentId]);
    await audit(tx, me, "user.join_code", "user", person.id, { mode: "instant", departmentId });
    return { status: "joined", landing: landingFor(target.slug, "student"), institute: target.name };
  }

  const [pending] = await tx
    .select({ id: idnJoinRequests.id })
    .from(idnJoinRequests)
    .where(and(eq(idnJoinRequests.universityId, target.id), eq(idnJoinRequests.userId, person.id), eq(idnJoinRequests.status, "pending")));
  if (pending) return { status: "requested", institute: target.name, requestId: pending.id };

  const [req] = await tx
    .insert(idnJoinRequests)
    .values({
      universityId: target.id,
      userId: person.id,
      name: person.name,
      email: person.email,
      departmentId,
      message: opts.message?.trim().slice(0, 300) || null,
    })
    .returning({ id: idnJoinRequests.id });
  await notify(tx, target.id, await admitters(tx, target.id, departmentId), {
    kind: "join.requested",
    title: `${person.name} asked to join`,
    body: departmentId ? `For ${target.departments.find((d) => d.id === departmentId)?.name}. Accept or decline it under Users.` : "Accept or decline it under Users.",
    data: { requestId: req.id },
  });
  await audit(tx, me, "user.join_request", "idn_join_request", req.id, { departmentId });
  return { status: "requested", institute: target.name, requestId: req.id };
}

/** A signed-in learner joins (or asks to join) with a code, from /join. `only`: as findInstituteByCode. */
export async function joinWithCode(
  userId: string,
  input: { code: string; departmentId?: string | null; message?: string | null; ip?: string | null; only?: string | null },
) {
  const target = await findInstituteByTypedCode(input.code, { userId, ip: input.ip }, new Date(), input.only ?? null);
  if (!target) throw new ValidationError("We can't find an institute with that code. Check it with your institute and try again.", "unknown_code");
  return systemDb().transaction(async (tx) => {
    const [person] = await tx.select({ id: users.id, name: users.name, email: users.email }).from(users).where(eq(users.id, userId));
    if (!person) throw new NotFoundError("Account");
    // Until they're in, the marketplace is theirs to use.
    await tx.insert(mktLearners).values({ userId }).onConflictDoNothing();
    return joinTx(tx, target, person, input);
  });
}

/** The learner's requests, newest first, for /join. `only`: just those to this institute (on its own address). */
export async function myJoinRequests(userId: string, only: string | null = null) {
  return systemDb()
    .select({
      id: idnJoinRequests.id,
      status: idnJoinRequests.status,
      createdAt: idnJoinRequests.createdAt,
      decidedAt: idnJoinRequests.decidedAt,
      decisionNote: idnJoinRequests.decisionNote,
      institute: universities.name,
      slug: universities.slug,
    })
    .from(idnJoinRequests)
    .innerJoin(universities, eq(universities.id, idnJoinRequests.universityId))
    .where(and(eq(idnJoinRequests.userId, userId), only === null ? undefined : eq(idnJoinRequests.universityId, only)))
    .orderBy(desc(idnJoinRequests.createdAt))
    .limit(20);
}

/** The learner withdraws their own pending request. */
export async function cancelJoinRequest(userId: string, requestId: string) {
  return systemDb().transaction(async (tx) => {
    const [req] = await tx.select().from(idnJoinRequests).where(eq(idnJoinRequests.id, requestId)).for("update");
    if (!req || req.userId !== userId) throw new NotFoundError("Request");
    if (req.status !== "pending") return;
    await tx.update(idnJoinRequests).set({ status: "cancelled", decidedAt: new Date() }).where(eq(idnJoinRequests.id, requestId));
    await settleNotifications(tx, { kind: "join.requested", key: "requestId", id: requestId }, "Withdrawn by the student.");
    await audit(tx, personActor(req.universityId, userId), "user.join_request_cancel", "idn_join_request", requestId);
  });
}

/* ───────────────────────────── Erasure ───────────────────────────── */

/**
 * Clears one institute's join requests from this person: the name and email copied in when
 * they asked, their message, the reason staff wrote if they declined (it is about the person;
 * the decision itself stays), and their name in the notification staff got about it. A request
 * still waiting is withdrawn, as there is nobody left to admit. `tx` is that institute's transaction. Safe to run again: a cleared row is skipped.
 */
async function eraseJoinRequestsTx(tx: Tx, actor: Actor, userId: string, standIn: { name: string; email: string }, now = new Date()) {
  const rows = await tx
    .select({ id: idnJoinRequests.id, status: idnJoinRequests.status })
    .from(idnJoinRequests)
    .where(
      and(
        eq(idnJoinRequests.universityId, uni(actor)),
        eq(idnJoinRequests.userId, userId),
        or(
          ne(idnJoinRequests.name, standIn.name),
          ne(idnJoinRequests.email, standIn.email),
          isNotNull(idnJoinRequests.message),
          isNotNull(idnJoinRequests.decisionNote),
          eq(idnJoinRequests.status, "pending"),
        ),
      ),
    )
    .for("update");
  for (const r of rows) {
    const waiting = r.status === "pending";
    await tx
      .update(idnJoinRequests)
      .set({ name: standIn.name, email: standIn.email, message: null, decisionNote: null, ...(waiting ? { status: "cancelled", decidedAt: now } : {}) })
      .where(eq(idnJoinRequests.id, r.id));
    if (waiting) await settleNotifications(tx, { kind: "join.requested", key: "requestId", id: r.id }, "Withdrawn: this person's details were erased.");
    // The notification that told staff about the request named the person in its title.
    await retitleNotifications(tx, { kind: "join.requested", key: "requestId", id: r.id }, "Someone asked to join");
    await audit(tx, actor, "user.join_request_erase", "idn_join_request", r.id, { userId, withdrawn: waiting });
  }
}

/**
 * Handles `user.erased` (privacy): the person's join requests keep a copy of their name and
 * email, which goes with the rest. The institute that erased them is cleared in the event's
 * own transaction. When the login itself was erased, the requests they sent to every other
 * institute are cleared too, each under that institute's row-level security; finding those
 * institutes is the one read across institutes (the person's own rows, as on /join).
 * When Zinny erased only what it holds itself and the login stays, institutes keep theirs.
 */
export async function eraseJoinRequestsOnEvent(tx: Tx, actor: Actor, event: DomainEvent<"user.erased">) {
  const { userId, loginErased, name, email } = event.payload;
  if (event.universityId) await eraseJoinRequestsTx(tx, actor, userId, { name, email });
  if (!loginErased) return;
  const elsewhere = await systemDb()
    .selectDistinct({ universityId: idnJoinRequests.universityId })
    .from(idnJoinRequests)
    .where(and(eq(idnJoinRequests.userId, userId), event.universityId ? ne(idnJoinRequests.universityId, event.universityId) : undefined));
  for (const { universityId } of elsewhere) {
    const system = systemActorFor(universityId);
    await withTenant(system, (t) => eraseJoinRequestsTx(t, system, userId, { name, email }));
  }
}

/* ───────────────────────────── Institute side ───────────────────────────── */

const uni = (actor: Actor) => actor.universityId!;

/** Who may admit students: everyone (admins) or only some departments (HODs). */
function admitReach(actor: Actor) {
  return reach(actor, "user.admit", uni(actor));
}

export function canAdmit(actor: Actor) {
  const r = admitReach(actor);
  return r.all || r.departmentIds.size > 0;
}

export type JoinRequestRow = typeof idnJoinRequests.$inferSelect;

/**
 * Join requests this person may answer. Admins see every one; a HOD sees those for their
 * own department (requests with no department go to admins).
 */
export async function listJoinRequests(actor: Actor, which: "pending" | "decided" = "pending"): Promise<JoinRequestRow[]> {
  const r = admitReach(actor);
  if (!r.all && r.departmentIds.size === 0) return [];
  return withTenant(actor, async (tx) => {
    const rows = await tx
      .select()
      .from(idnJoinRequests)
      .where(which === "pending" ? eq(idnJoinRequests.status, "pending") : inArray(idnJoinRequests.status, ["approved", "rejected"]))
      .orderBy(which === "pending" ? idnJoinRequests.createdAt : desc(idnJoinRequests.decidedAt))
      .limit(which === "pending" ? 500 : 50);
    return rows.filter((q) => r.all || (q.departmentId !== null && r.departmentIds.has(q.departmentId)));
  });
}

/**
 * Accept (with the student's departments, at least one) or decline a join request.
 * A HOD can only accept into, or decline for, their own department.
 */
export async function decideJoinRequest(actor: Actor, requestId: string, input: { accept: boolean; departmentIds: string[]; note?: string }) {
  const result = await withTenant(actor, async (tx) => {
    const [req] = await tx.select().from(idnJoinRequests).where(eq(idnJoinRequests.id, requestId)).for("update");
    if (!req) throw new NotFoundError("Request");
    if (req.status !== "pending") throw new ConflictError("This request has already been answered.", "already_decided");
    const [university] = await tx.select({ name: universities.name, slug: universities.slug }).from(universities).where(eq(universities.id, uni(actor)));
    const note = input.note?.trim().slice(0, 300) || null;

    if (input.accept) {
      await admitStudentTx(tx, actor, req.userId, input.departmentIds, { source: "joining_code" });
    } else {
      assertCan(actor, "user.admit", { universityId: uni(actor), departmentIds: req.departmentId ? [req.departmentId] : [] });
    }
    await tx
      .update(idnJoinRequests)
      .set({ status: input.accept ? "approved" : "rejected", decidedBy: actor.userId || null, decidedAt: new Date(), decisionNote: note })
      .where(eq(idnJoinRequests.id, requestId));
    await settleNotifications(tx, { kind: "join.requested", key: "requestId", id: requestId }, `${input.accept ? "Accepted" : "Declined"} by ${actor.name}.`);
    if (input.accept) {
      await notify(tx, uni(actor), [req.userId], {
        kind: "join.approved",
        title: `You've joined ${university.name}`,
        body: "Your request was accepted. Courses shows what you can join now.",
        data: { requestId },
      });
    }
    await audit(tx, actor, input.accept ? "user.join_accept" : "user.join_decline", "idn_join_request", requestId, {
      userId: req.userId,
      departmentIds: input.accept ? input.departmentIds : undefined,
      note,
    });
    return { req, university, note };
  });

  // A declined person has no role here, so the notification job can't reach them: email directly.
  const { req, university, note } = result;
  if (!input.accept) {
    const mail = joinDecisionEmail({ name: req.name, institute: university.name, accepted: false, note, url: `${appUrl()}/join` });
    await sendEmail({ to: req.email, ...mail, kind: "identity.join_declined", universityId: uni(actor) }).catch(() => undefined);
  }
  return { status: input.accept ? ("approved" as const) : ("rejected" as const) };
}

/* ───────────────────────────── Settings ───────────────────────────── */

export type JoinSettings = { code: string; mode: JoinMode };

/** The institute's code and mode, making the code the first time it's asked for. Admins and HODs share it. */
export async function getJoinSettings(actor: Actor): Promise<JoinSettings> {
  if (!canAdmit(actor)) assertCan(actor, "settings.manage", { universityId: uni(actor) });
  const code = await freshCode();
  return withTenant(actor, async (tx) => {
    const [s] = await tx.select().from(idnSettings).where(eq(idnSettings.universityId, uni(actor)));
    if (s?.joinCode) return { code: s.joinCode, mode: s.joinMode as JoinMode };
    await tx
      .insert(idnSettings)
      .values({ universityId: uni(actor), joinCode: code })
      .onConflictDoUpdate({ target: idnSettings.universityId, set: { joinCode: code } });
    return { code, mode: (s?.joinMode as JoinMode) ?? "approval" };
  });
}

/** A code no institute uses yet. The code index spans every institute, which row-level security hides. */
async function freshCode() {
  for (let i = 0; i < 8; i++) {
    const code = newCode();
    const [taken] = await systemDb().select({ u: idnSettings.universityId }).from(idnSettings).where(eq(idnSettings.joinCode, code));
    if (!taken) return code;
  }
  throw new ConflictError("Couldn't make a new code. Try again.");
}

/** Institute Admins only (`settings.manage`): instant joining or approval for every join. */
export async function setJoinMode(actor: Actor, mode: JoinMode) {
  assertCan(actor, "settings.manage", { universityId: uni(actor) });
  if (mode !== "approval" && mode !== "instant") throw new ValidationError("Pick how students join.");
  return withTenant(actor, async (tx) => {
    const now = new Date();
    await tx
      .insert(idnSettings)
      .values({ universityId: uni(actor), joinMode: mode, updatedAt: now, updatedBy: actor.userId || null })
      .onConflictDoUpdate({ target: idnSettings.universityId, set: { joinMode: mode, updatedAt: now, updatedBy: actor.userId || null } });
    await audit(tx, actor, `settings.join_mode_${mode}`, "idn_settings", uni(actor));
    return { mode };
  });
}

/** Institute Admins only: a new code; the old one stops working at once. */
export async function regenerateJoinCode(actor: Actor) {
  assertCan(actor, "settings.manage", { universityId: uni(actor) });
  const code = await freshCode();
  return withTenant(actor, async (tx) => {
    const now = new Date();
    await tx
      .insert(idnSettings)
      .values({ universityId: uni(actor), joinCode: code, updatedAt: now, updatedBy: actor.userId || null })
      .onConflictDoUpdate({ target: idnSettings.universityId, set: { joinCode: code, updatedAt: now, updatedBy: actor.userId || null } });
    await audit(tx, actor, "settings.join_code_new", "idn_settings", uni(actor));
    return { code };
  });
}
