/**
 * Who may sell on Zinny's marketplace (admin redesign, part 1, contracts.md section 8).
 *
 * Every institute has a seller state: Not selling ("off", or no row), Applied, Selling
 * ("approved"), Paused by Zinny ("paused") or Not approved ("declined"). The institute applies
 * and withdraws; Zinny approves, declines, pauses, resumes, ends and turns on selling. Only
 * institutes in Selling appear anywhere on the marketplace (src/modules/marketplace/service.ts).
 *
 * An institute can't change its own row: the app role may only read it (policies.sql), so
 * every change here runs on the owner connection, like updateUniversity, after its own
 * permission check. Each change locks the institute's row, checks the move is possible from
 * where the institute stands now, writes it, logs "marketplace.access" in the institute's own
 * audit log and emits "marketplace.access_changed" in the same transaction.
 */
import { cache } from "react";
import { and, desc, eq, sql } from "drizzle-orm";
import { systemDb } from "@/db/client";
import { auditLog, sellerAccess, universities, type SellerState } from "@/db/schema";
import { assertPlatform, reach, type Actor } from "../authz/engine";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../errors";
import { emitFor } from "../events";
import { audit } from "../tenant";

export type { SellerState };
/** Which new listings Zinny reviews before they go on sale. Kept now; listing review comes in a later part. */
export type SellerReview = "first" | "every" | "none";

export type MarketplaceAccess = {
  state: SellerState;
  /** Zinny's reason or note, as the institute sees it. */
  note: string | null;
  review: SellerReview;
  /** May sell seats in live batches. */
  liveAllowed: boolean;
  /** After "Not approved": whether the institute may apply again. */
  mayReapply: boolean;
  changedAt: Date | null;
  changedBy: string | null;
  /**
   * Not approved because Zinny ended the institute's selling, rather than declining an
   * application: the institute is told "Zinny ended your selling", not "didn't approve".
   */
  ended: boolean;
};

/** The status words, the same everywhere (proposals 4.11). */
export const SELLER_STATE_LABEL: Record<SellerState, string> = {
  off: "Not selling",
  applied: "Applied",
  approved: "Selling",
  paused: "Paused by Zinny",
  declined: "Not approved",
};

const REVIEWS: readonly SellerReview[] = ["first", "every", "none"];

/** An institute with no row has never applied. */
export const NOT_SELLING: MarketplaceAccess = { state: "off", note: null, review: "first", liveAllowed: true, mayReapply: true, changedAt: null, changedBy: null, ended: false };

function shape(row: typeof sellerAccess.$inferSelect | undefined, ended = false): MarketplaceAccess {
  if (!row) return NOT_SELLING;
  return {
    state: row.state,
    note: row.note,
    review: (REVIEWS as readonly string[]).includes(row.review) ? (row.review as SellerReview) : "first",
    liveAllowed: row.liveAllowed,
    mayReapply: row.mayReapply,
    changedAt: row.changedAt,
    changedBy: row.changedBy,
    ended: row.state === "declined" && ended,
  };
}

/**
 * An institute's seller state, read once per request. No row means Not selling.
 *
 * It checks no permission: it decides what to show and allow (the menu, the setup checklist,
 * the New course form, the gates). Zinny's note is for the people who see the institute's
 * marketplace area, so a page shows it only from the marketplace's sellerGate, sellerBanner or
 * sellerStatus, which check that first.
 */
export const marketplaceAccessOf = cache(async (universityId: string): Promise<MarketplaceAccess> => {
  if (!/^[0-9a-f-]{36}$/i.test(universityId)) return NOT_SELLING;
  const [row] = await systemDb().select().from(sellerAccess).where(eq(sellerAccess.universityId, universityId));
  if (row?.state !== "declined") return shape(row);
  // Not approved: by declining an application, or by ending selling. The last change in the
  // institute's own log says which (every change writes one there, about its seller_access row,
  // so the entity index finds the few of them however busy the log is).
  const [last] = await systemDb()
    .select({ move: sql<string | null>`${auditLog.data}->>'action'` })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.universityId, universityId),
        eq(auditLog.entity, "seller_access"),
        eq(auditLog.entityId, universityId),
        eq(auditLog.action, "marketplace.access"),
      ),
    )
    .orderBy(desc(auditLog.at))
    .limit(1);
  return shape(row, last?.move === "end");
});

/** Every move between seller states: who makes it, where it may start, and where it leads. */
export type SellerMove = "apply" | "withdraw" | "approve" | "decline" | "pause" | "resume" | "end" | "turn_on";

const MOVES: Record<SellerMove, { by: "institute" | "zinny"; from: readonly SellerState[]; to: SellerState }> = {
  apply: { by: "institute", from: ["off", "declined"], to: "applied" },
  withdraw: { by: "institute", from: ["applied"], to: "off" },
  approve: { by: "zinny", from: ["applied"], to: "approved" },
  decline: { by: "zinny", from: ["applied"], to: "declined" },
  pause: { by: "zinny", from: ["approved"], to: "paused" },
  resume: { by: "zinny", from: ["paused"], to: "approved" },
  end: { by: "zinny", from: ["approved", "paused"], to: "declined" },
  turn_on: { by: "zinny", from: ["off", "declined"], to: "approved" },
};

/** The move Zinny makes from one state to another, or null when there is none. */
export function zinnyMove(from: SellerState, to: SellerState): SellerMove | null {
  const found = (Object.keys(MOVES) as SellerMove[]).find((m) => MOVES[m].by === "zinny" && MOVES[m].to === to && MOVES[m].from.includes(from));
  return found ?? null;
}

/** What Zinny can do to an institute in this state, in the order the buttons show. */
export function zinnyMovesFrom(from: SellerState): SellerMove[] {
  return (Object.keys(MOVES) as SellerMove[]).filter((m) => MOVES[m].by === "zinny" && MOVES[m].from.includes(from));
}

/** Moves that need a reason the institute will read. */
export const NEEDS_REASON: ReadonlySet<SellerMove> = new Set<SellerMove>(["decline", "pause", "end"]);

/** Why the institute's own move isn't possible from here. */
function instituteRefusal(move: "apply" | "withdraw", from: SellerState, mayReapply: boolean): string | null {
  if (move === "withdraw") return from === "applied" ? null : "There's no application to withdraw.";
  if (from === "applied") return "Your application is already with Zinny. Edit your answers instead.";
  if (from === "approved") return "Your institute already sells on the marketplace.";
  if (from === "paused") return "Zinny paused your selling, so there's nothing to apply for. Contact Zinny to talk about it.";
  if (from === "declined" && !mayReapply) return "Zinny didn't allow your institute to apply again. Contact Zinny to talk about it.";
  return null;
}

/** Why Zinny can't move an institute from `from` to `to`. */
function zinnyRefusal(from: SellerState, to: SellerState): string {
  if (to === "applied" || to === "off") return "Only the institute itself can apply or withdraw an application.";
  if (from === to) return `This institute is already ${SELLER_STATE_LABEL[from]}.`;
  if (to === "paused") return "Only an institute that is selling can be paused.";
  if (to === "declined") return "This institute hasn't applied, so there's nothing to decline or end.";
  return `That change isn't possible for an institute that is ${SELLER_STATE_LABEL[from]}.`;
}

function cleanNote(note: string | null | undefined, required: boolean): string | null {
  const text = (note ?? "").trim().replace(/\s+\n/g, "\n");
  if (required && (text.length < 10 || text.length > 500)) throw new ValidationError("Give a reason of 10 to 500 characters. The institute sees it.", "reason");
  if (!required && text.length > 500) throw new ValidationError("Keep the note under 500 characters.", "note");
  return text || null;
}

/** The institute's own move, or the state Zinny moves it to (the move follows from where it stands). */
type Change =
  | { by: "institute"; move: "apply" | "withdraw" }
  | { by: "zinny"; to: SellerState; from?: SellerState; note?: string | null; review?: SellerReview; liveAllowed?: boolean; mayReapply?: boolean };

export type MarketplaceAccessChange = MarketplaceAccess & { from: SellerState; move: SellerMove };

/** Locks the row, checks the move, writes it, logs it in the institute's log and emits the event. */
async function changeAccess(actor: Actor, universityId: string, change: Change): Promise<MarketplaceAccessChange> {
  return systemDb().transaction(async (tx) => {
    const [uni] = await tx.select({ id: universities.id }).from(universities).where(eq(universities.id, universityId));
    if (!uni) throw new NotFoundError("Institute");
    // A missing row is "off". Make it, then lock it, so two changes at once can't both pass the check.
    await tx.insert(sellerAccess).values({ universityId }).onConflictDoNothing();
    const [row] = await tx.select().from(sellerAccess).where(eq(sellerAccess.universityId, universityId)).for("update");
    const from = row.state;

    let move: SellerMove;
    if (change.by === "zinny") {
      // Decided on what the page showed: if the institute moved since (it withdrew, or another
      // decision came first), this one would mean something else, so it is refused.
      if (change.from && change.from !== from) {
        throw new ConflictError(`This institute is ${SELLER_STATE_LABEL[from]} now, so that decision no longer fits. Reload the page to see where it stands.`, "seller_state_changed");
      }
      const found = zinnyMove(from, change.to);
      if (!found) throw new ConflictError(zinnyRefusal(from, change.to), "seller_state");
      move = found;
    } else {
      const refusal = instituteRefusal(change.move, from, row.mayReapply);
      if (refusal) throw new ConflictError(refusal, "seller_state");
      move = change.move;
    }
    const to = MOVES[move].to;
    const note = change.by === "institute" ? null : cleanNote(change.note, NEEDS_REASON.has(move));
    const set: Partial<typeof sellerAccess.$inferInsert> = { state: to, note, changedAt: new Date(), changedBy: actor.userId || null };
    if (change.by === "zinny" && (move === "approve" || move === "turn_on")) {
      const review = change.review ?? "first";
      if (!REVIEWS.includes(review)) throw new ValidationError("Choose which new listings Zinny reviews: the first, every one, or none.", "review");
      set.review = review;
      set.liveAllowed = change.liveAllowed ?? true;
      set.mayReapply = true;
    }
    if (change.by === "zinny" && (move === "decline" || move === "end")) set.mayReapply = change.mayReapply ?? true;

    const [after] = await tx.update(sellerAccess).set(set).where(eq(sellerAccess.universityId, universityId)).returning();
    // In the institute's own log: Zinny's decisions as the Zinny team member pointed at it.
    const pointed: Actor = MOVES[move].by === "zinny" ? { ...actor, universityId, supportSessionId: null } : { ...actor, universityId };
    await audit(tx, pointed, "marketplace.access", "seller_access", universityId, {
      from,
      to,
      action: move,
      note,
      ...(set.review !== undefined ? { review: set.review, liveAllowed: set.liveAllowed } : {}),
      ...(move === "decline" || move === "end" ? { mayReapply: set.mayReapply } : {}),
    });
    await emitFor(tx, universityId, actor.userId || null, "marketplace.access_changed", { from, to, note });
    return { ...shape(after, move === "end"), from, move };
  });
}

/**
 * Why this person can't apply to sell, change the application or withdraw it; null when they
 * can. Applying is the institute's own decision and accepts the Zinny seller terms on its
 * behalf, so only its Institute Admin (marketplace.manage across the whole institute) does it,
 * signed in as themselves. Never the website connection's keys or their dry runs, never while
 * viewing as someone, and never the Zinny team: not in support mode, not signed in as the
 * admin (final plan 7.4: platform roles never decide for an institute).
 */
export function marketplaceRequestRefusal(actor: Actor): string | null {
  const universityId = actor.universityId;
  if (!universityId) return "No institute selected.";
  if (actor.apiKey || actor.dryRun) return "Applying to sell on the marketplace is done in the admin panel, not through your website connection.";
  if (actor.viewedBy) return "You're viewing as someone else, so nothing can be changed.";
  if (actor.supportSessionId) {
    return "In support mode you can't apply to sell, change the application or withdraw it. Applying accepts the Zinny seller terms, so ask the institute's Institute Admin to do it.";
  }
  if (actor.impersonatedBy) {
    return `You're signed in as ${actor.name} from the Zinny panel. Applying accepts the Zinny seller terms, so only they can apply to sell, change the application or withdraw it.`;
  }
  if (!reach(actor, "marketplace.manage", universityId).all) return "Only an Institute Admin can apply to sell on the marketplace, change the application or withdraw it.";
  return null;
}

/**
 * The institute's side: apply to sell ("applied") or withdraw the application ("off"), for the
 * people marketplaceRequestRefusal allows: the Institute Admin, as themselves.
 */
export async function requestMarketplaceAccess(actor: Actor, input: { to: "applied" | "off" }): Promise<MarketplaceAccessChange> {
  const refusal = marketplaceRequestRefusal(actor);
  if (refusal) throw new ForbiddenError(refusal);
  if (input.to !== "applied" && input.to !== "off") throw new ValidationError("An institute can apply, or withdraw its application.");
  return changeAccess(actor, actor.universityId!, { by: "institute", move: input.to === "applied" ? "apply" : "withdraw" });
}

/**
 * Zinny's side: approve or decline an application, pause, resume or end selling, or turn it on
 * for an institute that never applied. Needs platform.marketplace. Declining, pausing and ending
 * need a reason of 10 to 500 characters, which the institute sees. Approving and turning on set
 * the review of new listings (the first by default) and whether seats in live batches may be sold.
 * `from`, when given, is the state the decision was made on: it is refused if the institute has
 * moved since, so "Decline application" can never land as "End selling".
 */
export async function setMarketplaceAccess(
  actor: Actor,
  universityId: string,
  input: { to: SellerState; from?: SellerState; note?: string | null; review?: SellerReview; liveAllowed?: boolean; mayReapply?: boolean },
): Promise<MarketplaceAccessChange> {
  assertPlatform(actor, "platform.marketplace");
  if (!/^[0-9a-f-]{36}$/i.test(universityId)) throw new NotFoundError("Institute");
  return changeAccess(actor, universityId, { by: "zinny", ...input });
}
