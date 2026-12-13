import "server-only";
/**
 * Selling on the marketplace (admin redesign, part 1): the institute's application, applying
 * and withdrawing, and what Zinny reads to decide. Zinny's decision itself is core's
 * (marketplaceAccessOf, requestMarketplaceAccess, setMarketplaceAccess); the application is
 * the marketplace's, and only the marketplace screens read it.
 *
 * Zinny's pages read through withPlatformRead (admin redesign, part 7), which checks
 * platform.marketplace and runs read only: the queue across institutes, and one institute's
 * seller page under that institute's row-level security. The application's status after a
 * decision is written as the Zinny team member pointed at that institute, under its
 * row-level security.
 */
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { auditLog, batches, courses, orders, roleAssignments, sellerAccess, universities, users } from "@/db/schema";
import { readyVideoLessons } from "@/modules/content-progress/recorded";
import {
  SELLER_STATE_LABEL,
  assertPlatform,
  audit,
  marketplaceAccessOf,
  marketplaceRequestRefusal,
  peopleLite,
  reach,
  requestMarketplaceAccess,
  setMarketplaceAccess,
  todayFor,
  withPlatformRead,
  withTenant,
  type Actor,
  type MarketplaceAccess,
  type MarketplaceAccessChange,
  type SellerReview,
  type SellerState,
} from "@/server/core";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError, isUniqueViolation } from "@/server/errors";
import { BUYERS } from "./listings";
import { mktListings, mktSellerApplications, type SellerApplicationStatus, type SellsWhat } from "./schema";

/** The version of the Zinny seller terms an application agrees to. */
export const SELLER_TERMS_VERSION = "2026-12";

export const SELLS_LABEL: Record<SellsWhat, string> = {
  recorded: "Recorded courses, lectures and combos",
  live: "Seats in live batches",
  both: "Recordings and seats in live batches",
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/* ───────────────────────────── The application ───────────────────────────── */

export type ApplicationInput = {
  storefrontName: string;
  about: string;
  sells: string;
  /** Comma separated, or already split. */
  subjects: string | readonly string[];
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  agreed: boolean;
};

type CleanApplication = {
  storefrontName: string;
  about: string;
  sells: SellsWhat;
  subjects: string[];
  contactName: string;
  contactPhone: string;
  contactEmail: string;
};

const fieldError = (message: string, field: keyof ApplicationInput) => new ValidationError(message, "invalid", { field });

/**
 * Characters as Postgres counts them (char_length, which the table's checks use): an emoji is
 * one character, where String.length counts two. Counting the same way means answers that pass
 * here always fit the table.
 */
export const characters = (s: string) => [...s].length;

/**
 * A control character other than a tab or a line break: nobody can see or type one, and it
 * usually comes in with pasted text. Postgres can't store U+0000 at all.
 */
const HIDDEN = /(?![\t\n\r])\p{Cc}/u;

type TextField = "storefrontName" | "about" | "subjects" | "contactName" | "contactPhone" | "contactEmail";

const TEXT_FIELD: Record<TextField, string> = {
  storefrontName: "The storefront name",
  about: "The text about your institute",
  subjects: "The list of subjects",
  contactName: "The contact's name",
  contactPhone: "The mobile number",
  contactEmail: "The email address",
};

/**
 * The tidied answer, refused with what to fix when it holds a hidden character: the institute
 * hears which answer to type again, instead of the database failing to save it.
 */
function plainText(value: string, field: TextField): string {
  if (HIDDEN.test(value)) throw fieldError(`${TEXT_FIELD[field]} has a hidden character that can't be saved. Type it again rather than pasting it.`, field);
  return value;
}

/** Every answer checked and tidied, with what to fix when one isn't right. */
export function cleanApplication(input: ApplicationInput): CleanApplication {
  const storefrontName = plainText(input.storefrontName.trim().replace(/\s+/g, " "), "storefrontName");
  const nameLength = characters(storefrontName);
  if (nameLength < 3 || nameLength > 60) throw fieldError("Give your storefront a name of 3 to 60 characters.", "storefrontName");
  // Line breaks and tabs stay: the text is a few paragraphs.
  const about = plainText(input.about.trim(), "about");
  const aboutLength = characters(about);
  if (aboutLength < 120 || aboutLength > 600) {
    throw fieldError(`Tell learners about your institute in 120 to 600 characters. This has ${aboutLength}.`, "about");
  }
  if (input.sells !== "recorded" && input.sells !== "live" && input.sells !== "both") throw fieldError("Choose what you'll sell.", "sells");
  const raw = typeof input.subjects === "string" ? input.subjects.split(",") : input.subjects;
  const subjects: string[] = [];
  for (const s of raw.map((x) => plainText(x.trim().replace(/\s+/g, " "), "subjects")).filter(Boolean)) {
    if (characters(s) > 40) throw fieldError(`Keep each subject under 40 characters. "${[...s].slice(0, 40).join("")}…" is longer.`, "subjects");
    if (!subjects.some((t) => t.toLowerCase() === s.toLowerCase())) subjects.push(s);
  }
  if (subjects.length > 10) throw fieldError("List up to 10 subjects, separated by commas.", "subjects");
  const contactName = plainText(input.contactName.trim().replace(/\s+/g, " "), "contactName");
  const contactLength = characters(contactName);
  if (contactLength < 2 || contactLength > 80) throw fieldError("Enter the name of the person Zinny should contact.", "contactName");
  const contactPhone = plainText(input.contactPhone.trim().replace(/\s+/g, " "), "contactPhone");
  const digits = contactPhone.replace(/\D/g, "");
  if (!/^\+?[\d\s()-]+$/.test(contactPhone) || digits.length < 10 || digits.length > 13) {
    throw fieldError("Enter a mobile number Zinny can call, like 98765 43210.", "contactPhone");
  }
  const contactEmail = plainText(input.contactEmail.trim().toLowerCase(), "contactEmail");
  if (!EMAIL.test(contactEmail) || contactEmail.length > 200) throw fieldError("Enter an email address Zinny can write to.", "contactEmail");
  if (!input.agreed) throw fieldError("Tick that you agree to the Zinny seller terms.", "agreed");
  return { storefrontName, about, sells: input.sells, subjects, contactName, contactPhone, contactEmail };
}

/** Whoever may see the marketplace area: its sales, or selling, anywhere in the institute. */
export function seesMarketplace(actor: Actor, universityId: string) {
  return (["marketplace.view", "marketplace.manage"] as const).some((a) => {
    const r = reach(actor, a, universityId);
    return r.all || r.departmentIds.size > 0;
  });
}

/**
 * Applying, changing the application and withdrawing it: the Institute Admin, as themselves
 * (core's marketplaceRequestRefusal). Never the Zinny team in support mode or signed in as the
 * admin, because applying accepts the Zinny seller terms on the institute's behalf.
 */
export function canApplyToSell(actor: Actor) {
  return marketplaceRequestRefusal(actor) === null;
}

function assertCanApply(actor: Actor) {
  const refusal = marketplaceRequestRefusal(actor);
  if (refusal) throw new ForbiddenError(refusal);
}

/**
 * One institute's application in a line: applying, changing the answers, withdrawing and
 * Zinny's decision on them each hold this lock for their whole transaction. So Zinny decides
 * on answers the institute has finished sending, and never on answers changed in the meantime.
 */
async function lockApplication(tx: Tx, universityId: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`mkt_seller_application:${universityId}`}, 0))`);
}

/**
 * Applies to sell, or applies again after "Not approved" when Zinny allows it. In one
 * transaction under the institute's row-level security, the answers are saved and then, last,
 * core moves the institute to Applied (on the owner connection, checking the move under its own
 * lock). If core refuses, or anything before it fails, the answers are rolled back: nothing is
 * kept, nothing is logged, and the state stays as it was. So an answer the table can't hold
 * never moves the state, and the institute is only Applied with its answers saved (short of a
 * failure in the final commit itself, which Seller status then asks to fill in).
 */
export async function applyToSell(actor: Actor, input: ApplicationInput) {
  const fields = cleanApplication(input);
  assertCanApply(actor);
  return withTenant(actor, async (tx) => {
    await lockApplication(tx, actor.universityId!);
    const [before] = await tx.select({ state: sellerAccess.state }).from(sellerAccess);
    // At most one application waits for Zinny: one left waiting by an attempt that never reached Applied gives way.
    await tx.update(mktSellerApplications).set({ status: "withdrawn", updatedAt: new Date() }).where(eq(mktSellerApplications.status, "submitted"));
    const [app] = await tx
      .insert(mktSellerApplications)
      .values({ universityId: actor.universityId!, submittedBy: actor.userId || null, termsVersion: SELLER_TERMS_VERSION, ...fields })
      .returning();
    await audit(tx, actor, "marketplace.application_send", "mkt_seller_application", app.id, {
      storefrontName: fields.storefrontName,
      sells: fields.sells,
      again: before?.state === "declined",
      termsVersion: SELLER_TERMS_VERSION,
    });
    // Last, so a refusal (already applied, selling, paused, or not allowed to apply again) rolls all of the above back.
    await requestMarketplaceAccess(actor, { to: "applied" });
    return app;
  }).catch((e) => {
    // Two sends at the same moment: the second finds the first's answers already waiting.
    if (isUniqueViolation(e)) throw new ConflictError("Your application is already with Zinny. Edit your answers instead.", "seller_state");
    throw e;
  });
}

/** Changes the answers while Zinny is still reviewing them. */
export async function updateApplication(actor: Actor, input: ApplicationInput) {
  const fields = cleanApplication(input);
  assertCanApply(actor);
  return withTenant(actor, async (tx) => {
    await lockApplication(tx, actor.universityId!);
    const [access] = await tx.select({ state: sellerAccess.state }).from(sellerAccess);
    if (access?.state !== "applied") throw new ConflictError("You can change your answers only while Zinny is reviewing your application.", "seller_state");
    const [waiting] = await tx.select({ id: mktSellerApplications.id }).from(mktSellerApplications).where(eq(mktSellerApplications.status, "submitted"));
    const [app] = waiting
      ? await tx
          .update(mktSellerApplications)
          .set({ ...fields, termsVersion: SELLER_TERMS_VERSION, updatedAt: new Date() })
          .where(and(eq(mktSellerApplications.id, waiting.id), eq(mktSellerApplications.status, "submitted")))
          .returning()
      : await tx
          .insert(mktSellerApplications)
          .values({ universityId: actor.universityId!, submittedBy: actor.userId || null, termsVersion: SELLER_TERMS_VERSION, ...fields })
          .returning();
    if (!app) throw new ConflictError("Zinny decided on your application while you were changing it. Reload the page to see the decision.", "seller_state");
    await audit(tx, actor, "marketplace.application_update", "mkt_seller_application", app.id, { storefrontName: fields.storefrontName, sells: fields.sells });
    return app;
  });
}

/**
 * Takes the application back: Zinny stops reviewing it, and the institute can apply again any
 * time. One transaction, with core's move last, so a refused withdrawal changes nothing.
 */
export async function withdrawApplication(actor: Actor): Promise<MarketplaceAccessChange> {
  assertCanApply(actor);
  return withTenant(actor, async (tx) => {
    await lockApplication(tx, actor.universityId!);
    const done = await tx
      .update(mktSellerApplications)
      .set({ status: "withdrawn", updatedAt: new Date() })
      .where(eq(mktSellerApplications.status, "submitted"))
      .returning({ id: mktSellerApplications.id });
    await audit(tx, actor, "marketplace.application_withdraw", "mkt_seller_application", done[0]?.id ?? null);
    return requestMarketplaceAccess(actor, { to: "off" });
  });
}

/* ───────────────────────────── What both sides read ───────────────────────────── */

export type SellerApplication = typeof mktSellerApplications.$inferSelect & { submittedByName: string | null };

/** "Before you apply": each ticked from real data, under the institute's row-level security. */
export type Readiness = {
  /** Legal name and address, and the GSTIN when the institute charges GST. */
  details: boolean;
  missingDetails: string[];
  /** A course with a ready video lesson, or an open batch with class times that buyers could join. */
  sellable: boolean;
  /** An Institute Admin with a mobile number. */
  contact: boolean;
};

async function readinessTx(tx: Tx): Promise<Readiness> {
  const [u] = await tx.select({ legalName: universities.legalName, address: universities.address, gstin: universities.gstin, gstEnabled: universities.gstEnabled }).from(universities);
  const missingDetails = u ? ([!u.legalName && "legal name", !u.address && "address", u.gstEnabled && !u.gstin && "GSTIN"].filter(Boolean) as string[]) : ["details"];
  const today = await todayFor(tx);
  const mine = await tx.select({ id: courses.id }).from(courses).where(inArray(courses.status, ["draft", "published"]));
  const videos = await readyVideoLessons(tx, mine.map((c) => c.id));
  const [batch] = await tx
    .select({ id: batches.id })
    .from(batches)
    .where(
      and(
        eq(batches.recorded, false),
        eq(batches.status, "open"),
        eq(batches.approvalRequired, false),
        gte(batches.endDate, today),
        sql`exists (select 1 from batch_slots s where s.batch_id = ${batches.id})`,
      ),
    )
    .limit(1);
  const [contact] = await tx
    .select({ id: users.id })
    .from(roleAssignments)
    .innerJoin(users, eq(users.id, roleAssignments.userId))
    .where(and(eq(roleAssignments.role, "institute_admin"), isNull(roleAssignments.revokedAt), isNotNull(users.phone)))
    .limit(1);
  return { details: missingDetails.length === 0, missingDetails, sellable: videos.length > 0 || !!batch, contact: !!contact };
}

async function latestApplicationTx(tx: Tx): Promise<typeof mktSellerApplications.$inferSelect | null> {
  const [app] = await tx.select().from(mktSellerApplications).orderBy(desc(mktSellerApplications.submittedAt)).limit(1);
  return app ?? null;
}

/** Zinny's moves, as the history says them. */
const ZINNY_MOVES = new Set(["approve", "decline", "pause", "resume", "end", "turn_on", "backfill"]);

export type HistoryEntry = {
  id: string;
  at: Date;
  /** "apply", "withdraw", "approve"…, or "application_send", "application_update", "application_withdraw". */
  action: string;
  to: SellerState | null;
  note: string | null;
  review: SellerReview | null;
  liveAllowed: boolean | null;
  mayReapply: boolean | null;
  /** Zinny decided it. */
  zinny: boolean;
  actorUserId: string | null;
  /** Done in support mode by the Zinny team. */
  support: boolean;
};

const HISTORY_ACTIONS = ["marketplace.access", "marketplace.application_update"];

/** The decisions and changes, newest first, from the institute's own audit log. */
async function historyTx(tx: Tx, universityId: string): Promise<HistoryEntry[]> {
  const rows = await tx
    .select({ id: auditLog.id, at: auditLog.at, action: auditLog.action, data: auditLog.data, actorUserId: auditLog.actorUserId, supportSessionId: auditLog.supportSessionId })
    .from(auditLog)
    .where(and(eq(auditLog.universityId, universityId), inArray(auditLog.action, HISTORY_ACTIONS)))
    .orderBy(desc(auditLog.at))
    .limit(60);
  return rows.map((r) => {
    const d = (r.data ?? {}) as Record<string, unknown>;
    const action = r.action === "marketplace.access" ? String(d.action ?? "") : r.action.replace("marketplace.", "");
    return {
      id: r.id,
      at: r.at,
      action,
      to: typeof d.to === "string" ? (d.to as SellerState) : null,
      note: typeof d.note === "string" ? d.note : null,
      review: typeof d.review === "string" ? (d.review as SellerReview) : null,
      liveAllowed: typeof d.liveAllowed === "boolean" ? d.liveAllowed : null,
      mayReapply: typeof d.mayReapply === "boolean" ? d.mayReapply : null,
      zinny: ZINNY_MOVES.has(action),
      actorUserId: r.actorUserId,
      support: !!r.supportSessionId,
    };
  });
}

/** Numbers that exist today: listings on the marketplace, and sales before GST from payments the gateway confirmed. */
export type SellerNumbers = { live: number; paused: number; buyers: number; salesPaise: number; salesThisMonthPaise: number; sales30Paise: number };

/* ───────────────────────────── The institute's Seller status ───────────────────────────── */

export type SellerStatus = {
  access: MarketplaceAccess;
  canApply: boolean;
  application: SellerApplication | null;
  readiness: Readiness;
  history: (HistoryEntry & { by: string | null })[];
  /** Not approved because Zinny ended selling, rather than declining an application (access.ended). */
  ended: boolean;
};

/**
 * The Seller status page: Zinny's decision, the application, what's ready, and the history.
 * For anyone who may see the marketplace area. Zinny's team shows as "Zinny", not by name.
 */
export async function sellerStatus(actor: Actor): Promise<SellerStatus> {
  const universityId = actor.universityId;
  if (!universityId || !seesMarketplace(actor, universityId)) throw new ForbiddenError("Only people who sell or see sales on the marketplace can open seller status.");
  const access = await marketplaceAccessOf(universityId);
  return withTenant(actor, async (tx) => {
    const [app, readiness, history] = await Promise.all([latestApplicationTx(tx), readinessTx(tx), historyTx(tx, universityId)]);
    const people = await peopleLite(tx, [app?.submittedBy, ...history.map((h) => h.actorUserId)].filter((id): id is string => !!id));
    const name = new Map(people.map((p) => [p.id, p.name]));
    return {
      access,
      canApply: canApplyToSell(actor),
      application: app ? { ...app, submittedByName: app.submittedBy ? (name.get(app.submittedBy) ?? null) : null } : null,
      readiness,
      history: history.map((h) => ({ ...h, by: h.zinny ? null : h.actorUserId ? (name.get(h.actorUserId) ?? null) : null })),
      ended: access.ended,
    };
  });
}

/* ───────────────────────────── Zinny's side ───────────────────────────── */

export type SellerRow = {
  id: string;
  name: string;
  slug: string;
  /** The institute's own status: active, suspended or frozen. */
  status: string;
  trial: boolean;
  state: SellerState;
  changedAt: Date | null;
  note: string | null;
  /** The application waiting for Zinny, or the latest one. */
  application: { submittedAt: Date; storefrontName: string; sells: SellsWhat; status: SellerApplicationStatus } | null;
  /** Live listings (on the marketplace while the institute sells). */
  listings: number;
  /** Paid marketplace orders in the last 30 days, before GST. */
  sales30Paise: number;
};

export type SellerQueue = { rows: SellerRow[]; counts: Record<SellerState, number> };

/** Every institute's seller state, for Zinny's Sellers page. Applications to review come first, the oldest first. */
export async function sellerQueue(actor: Actor): Promise<SellerQueue> {
  assertPlatform(actor, "platform.marketplace");
  const since = new Date(Date.now() - 30 * 86_400_000);
  const [unis, access, apps, listed, sales] = await withPlatformRead(actor, "platform.marketplace", {}, (db) =>
    Promise.all([
      db
        .select({ id: universities.id, name: universities.name, slug: universities.slug, status: universities.status, trialEndsAt: universities.trialEndsAt })
        .from(universities)
        .orderBy(asc(universities.name)),
      db.select().from(sellerAccess),
      db
        .selectDistinctOn([mktSellerApplications.universityId], {
          universityId: mktSellerApplications.universityId,
          submittedAt: mktSellerApplications.submittedAt,
          storefrontName: mktSellerApplications.storefrontName,
          sells: mktSellerApplications.sells,
          status: mktSellerApplications.status,
        })
        .from(mktSellerApplications)
        .orderBy(mktSellerApplications.universityId, desc(mktSellerApplications.submittedAt)),
      db
        .select({ universityId: mktListings.universityId, n: sql<number>`count(*)::int` })
        .from(mktListings)
        .where(eq(mktListings.status, "live"))
        .groupBy(mktListings.universityId),
      db
        .select({ universityId: orders.universityId, paise: sql<number>`coalesce(sum(${orders.basePaise}), 0)::bigint` })
        .from(orders)
        .where(and(eq(orders.channel, "marketplace"), eq(orders.status, "paid"), isNotNull(orders.gatewayPaymentId), gte(orders.paidAt, since)))
        .groupBy(orders.universityId),
    ]),
  );
  const accessOf = new Map(access.map((a) => [a.universityId, a]));
  const appOf = new Map(apps.map((a) => [a.universityId, a]));
  const listedOf = new Map(listed.map((l) => [l.universityId, l.n]));
  const salesOf = new Map(sales.map((s) => [s.universityId, Number(s.paise)]));
  const rows: SellerRow[] = unis.map((u) => {
    const a = accessOf.get(u.id);
    const app = appOf.get(u.id);
    return {
      id: u.id,
      name: u.name,
      slug: u.slug,
      status: u.status,
      trial: !!u.trialEndsAt,
      state: a?.state ?? "off",
      changedAt: a?.changedAt ?? null,
      note: a?.note ?? null,
      application: app ? { submittedAt: app.submittedAt, storefrontName: app.storefrontName, sells: app.sells, status: app.status } : null,
      listings: listedOf.get(u.id) ?? 0,
      sales30Paise: salesOf.get(u.id) ?? 0,
    };
  });
  const waiting = (r: SellerRow) => (r.state === "applied" ? (r.application?.submittedAt.getTime() ?? 0) : Number.POSITIVE_INFINITY);
  rows.sort((a, b) => waiting(a) - waiting(b) || a.name.localeCompare(b.name));
  const counts = { off: 0, applied: 0, approved: 0, paused: 0, declined: 0 } satisfies Record<SellerState, number>;
  for (const r of rows) counts[r.state]++;
  return { rows, counts };
}

/**
 * Zinny's Sellers list as one filter and search show it: the rows, and the counts on the state
 * chips. The counts follow the search (not the state chosen), so each chip says what a click on
 * it shows, as the Institutes list's chips do.
 */
export function filterSellerRows(rows: SellerRow[], f: { state: SellerState | ""; q: string }) {
  const term = f.q.trim().toLowerCase();
  const matching = term ? rows.filter((r) => r.name.toLowerCase().includes(term) || r.slug.toLowerCase().includes(term)) : rows;
  const counts = { off: 0, applied: 0, approved: 0, paused: 0, declined: 0 } satisfies Record<SellerState, number>;
  for (const r of matching) counts[r.state]++;
  return { shown: f.state ? matching.filter((r) => r.state === f.state) : matching, counts, matching: matching.length, total: rows.length };
}

export type SellerDetail = {
  university: { id: string; name: string; slug: string; status: string; trial: boolean; createdAt: Date };
  access: MarketplaceAccess;
  decidedBy: string | null;
  application: SellerApplication | null;
  readiness: Readiness;
  numbers: SellerNumbers;
  history: (HistoryEntry & { by: string | null })[];
};

/** One institute, for Zinny's seller page: the decision, the application, what's ready, the numbers and the history. */
export async function sellerDetail(actor: Actor, universityId: string): Promise<SellerDetail> {
  assertPlatform(actor, "platform.marketplace");
  if (!UUID.test(universityId)) throw new NotFoundError("Institute");
  const [u] = await withPlatformRead(actor, "platform.marketplace", {}, (db) =>
    db
      .select({ id: universities.id, name: universities.name, slug: universities.slug, status: universities.status, trialEndsAt: universities.trialEndsAt, createdAt: universities.createdAt })
      .from(universities)
      .where(eq(universities.id, universityId)),
  );
  if (!u) throw new NotFoundError("Institute");
  const access = await marketplaceAccessOf(universityId);
  // Inside the institute, under its row-level security, read only.
  const data = await withPlatformRead(actor, "platform.marketplace", { universityId }, async (tx) => {
    const [app, readiness, history, numbers] = await Promise.all([latestApplicationTx(tx), readinessTx(tx), historyTx(tx, universityId), numbersTx(tx)]);
    return { app, readiness, history, numbers };
  });
  // The Zinny team's names are read across institutes: they hold no role at the institute.
  const ids = [...new Set([access.changedBy, data.app?.submittedBy, ...data.history.map((h) => h.actorUserId)].filter((id): id is string => !!id))];
  const names = new Map(
    ids.length
      ? (await withPlatformRead(actor, "platform.marketplace", {}, (db) => db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, ids)))).map((p) => [p.id, p.name])
      : [],
  );
  return {
    university: { id: u.id, name: u.name, slug: u.slug, status: u.status, trial: !!u.trialEndsAt, createdAt: u.createdAt },
    access,
    decidedBy: access.changedBy ? (names.get(access.changedBy) ?? null) : null,
    application: data.app ? { ...data.app, submittedByName: data.app.submittedBy ? (names.get(data.app.submittedBy) ?? null) : null } : null,
    readiness: data.readiness,
    numbers: data.numbers,
    history: data.history.map((h) => ({ ...h, by: h.actorUserId ? (names.get(h.actorUserId) ?? null) : null })),
  };
}

/** Listings and sales of the institute the transaction is pointed at. */
async function numbersTx(tx: Tx): Promise<SellerNumbers> {
  const today = await todayFor(tx);
  const firstOfMonth = `${today.slice(0, 7)}-01`;
  const since = new Date(Date.now() - 30 * 86_400_000);
  // The month as the institute counts it, in its own time zone.
  const paidOn = sql`(${orders.paidAt} at time zone (select u.timezone from universities u where u.id = ${orders.universityId}))::date`;
  const [[listing], [money]] = await Promise.all([
    tx
      .select({
        live: sql<number>`count(*) filter (where ${mktListings.status} = 'live')::int`,
        paused: sql<number>`count(*) filter (where ${mktListings.status} = 'paused')::int`,
        // People with access now, counted as the institute's own Seller status page counts them.
        buyers: sql<number>`coalesce(sum(${BUYERS}), 0)::int`,
      })
      .from(mktListings),
    tx
      .select({
        total: sql<number>`coalesce(sum(${orders.basePaise}), 0)::bigint`,
        month: sql<number>`coalesce(sum(${orders.basePaise}) filter (where ${paidOn} >= ${firstOfMonth}::date), 0)::bigint`,
        last30: sql<number>`coalesce(sum(${orders.basePaise}) filter (where ${gte(orders.paidAt, since)}), 0)::bigint`,
      })
      .from(orders)
      .where(and(eq(orders.channel, "marketplace"), eq(orders.status, "paid"), isNotNull(orders.gatewayPaymentId))),
  ]);
  return {
    live: listing?.live ?? 0,
    paused: listing?.paused ?? 0,
    buyers: listing?.buyers ?? 0,
    salesPaise: Number(money?.total ?? 0),
    salesThisMonthPaise: Number(money?.month ?? 0),
    sales30Paise: Number(money?.last30 ?? 0),
  };
}

/**
 * The application Zinny read before deciding, as its decision form sends it back: the waiting
 * application's id (null when none was waiting) and when its answers last changed.
 */
export type SeenApplication = { applicationId: string | null; updatedAt?: string | null };

function sameApplication(waiting: { id: string; updatedAt: Date } | null, seen: SeenApplication): boolean {
  if ((waiting?.id ?? null) !== (seen.applicationId || null)) return false;
  if (!waiting || !seen.updatedAt) return true;
  return new Date(seen.updatedAt).getTime() === waiting.updatedAt.getTime();
}

/** A decision, with the institute's web address, so the pages that show its marketplace can be refreshed. */
export type SellerDecision = MarketplaceAccessChange & { slug: string };

/**
 * Zinny's decision (core setMarketplaceAccess, which checks the move), run as the Zinny team
 * member pointed at the institute, under its row-level security.
 *
 * The decision is made on the state the deciding person saw (`from`, else the state now), so
 * one made on a state the institute has since left is refused rather than turned into another
 * move. Approving and declining answer an application, so they are also made on the answers
 * the person read (`seen`, else whatever waits now): if the institute changed, withdrew or sent
 * them again since, the decision is refused, and only that application takes its word. Pausing
 * and ending stop a whole institute selling, so they also need its web address typed in
 * `confirm` ("demo" or "zinny.app/demo"), checked here on the server.
 */
export async function decideSeller(
  actor: Actor,
  universityId: string,
  input: {
    to: SellerState;
    from?: SellerState;
    note?: string | null;
    review?: SellerReview;
    liveAllowed?: boolean;
    mayReapply?: boolean;
    confirm?: string | null;
    seen?: SeenApplication;
  },
): Promise<SellerDecision> {
  assertPlatform(actor, "platform.marketplace");
  if (!UUID.test(universityId)) throw new NotFoundError("Institute");
  const { confirm, seen, ...decision } = input;
  const pointed: Actor = { ...actor, universityId, supportSessionId: null };
  const [u] = await withTenant(pointed, (tx) => tx.select({ slug: universities.slug }).from(universities).where(eq(universities.id, universityId)));
  if (!u) throw new NotFoundError("Institute");
  const from = decision.from ?? (await marketplaceAccessOf(universityId)).state;
  if (stopsSelling(from, decision.to)) {
    const typed = (confirm ?? "").trim().toLowerCase().replace(/^.*\//, "");
    if (typed !== u.slug.toLowerCase()) throw new ValidationError(`Type the institute's web address, ${u.slug}, to confirm.`, "confirm");
  }
  if (!(from === "applied" && (decision.to === "approved" || decision.to === "declined"))) {
    return { ...(await setMarketplaceAccess(actor, universityId, { ...decision, from })), slug: u.slug };
  }
  return withTenant(pointed, async (tx) => {
    // Waits for an application being sent, changed or withdrawn right now, then reads it as it is.
    await lockApplication(tx, universityId);
    const [now] = await tx.select({ state: sellerAccess.state }).from(sellerAccess);
    const [waiting] = await tx
      .select({ id: mktSellerApplications.id, updatedAt: mktSellerApplications.updatedAt })
      .from(mktSellerApplications)
      .where(eq(mktSellerApplications.status, "submitted"));
    // When the state itself moved on, core says so below, which says more.
    if (seen && (now?.state ?? "off") === from && !sameApplication(waiting ?? null, seen)) {
      throw new ConflictError("The institute changed its application after you opened this page. Reload the page to read its answers as they are now, then decide.", "seller_application_changed");
    }
    // Only the application Zinny read takes the decision's word.
    if (waiting) {
      const status = decision.to === "approved" ? "approved" : "declined";
      await tx
        .update(mktSellerApplications)
        .set({ status, updatedAt: new Date() })
        .where(and(eq(mktSellerApplications.id, waiting.id), eq(mktSellerApplications.status, "submitted")));
      await audit(tx, pointed, "marketplace.application_decide", "mkt_seller_application", waiting.id, { status });
    }
    // Last, so a refused decision (a stale state, a missing reason) leaves the application waiting.
    return { ...(await setMarketplaceAccess(actor, universityId, { ...decision, from })), slug: u.slug };
  });
}

/** Pause selling, or End selling (from Selling or Paused): the decisions that need the web address typed. */
export function stopsSelling(from: SellerState, to: SellerState): boolean {
  return to === "paused" || (to === "declined" && (from === "approved" || from === "paused"));
}

/** How the history names a move, for both sides. */
export function historyLabel(h: Pick<HistoryEntry, "action" | "to">): string {
  switch (h.action) {
    case "apply":
      return "Applied to sell";
    case "withdraw":
      return "Withdrew the application";
    case "application_update":
      return "Changed the application";
    case "approve":
      return "Approved";
    case "decline":
      return "Not approved";
    case "pause":
      return "Paused selling";
    case "resume":
      return "Resumed selling";
    case "end":
      return "Ended selling";
    case "turn_on":
      return "Turned on selling";
    case "backfill":
      return "Selling, as before approvals began";
    default:
      return h.to ? SELLER_STATE_LABEL[h.to] : "Changed";
  }
}
