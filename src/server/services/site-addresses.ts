/**
 * An institute's mode and its web addresses (white label, stage 1C), changed only through
 * these functions. Zinny team only: they run in a transaction on the system connection
 * (`systemDb().transaction`), like the other Zinny team functions in support.ts, because the
 * app's own role can't change `universities.mode`. Each one is logged in the institute's
 * audit log and clears this server's copy of the institute's addresses (src/server/site).
 *
 * The rest of the address work (custom addresses, making one primary, redirects, removing
 * one) comes with the domains module (Part 6).
 */
import { and, eq, ne, sql } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { tenantDomains, universities, type UniversityMode } from "@/db/schema";
import { assertPlatform, type Actor } from "../authz/engine";
import { ConflictError, NotFoundError, ValidationError } from "../errors";
import { audit } from "../tenant";
import { fallbackDomain, fallbackHostFor } from "../site/hosts";
import { clearSiteCache } from "../site/resolve";

const MODES: readonly UniversityMode[] = ["shared", "direct", "white_label", "marketplace_only"];

/** The Zinny team member's actor, writing into this institute's audit log. */
const inInstitute = (actor: Actor, universityId: string): Actor => ({ ...actor, universityId, supportSessionId: null });

/** Postgres's unique-violation code, on the error or the driver error drizzle wraps. */
function isUniqueViolation(e: unknown): boolean {
  const err = e as { code?: string; cause?: { code?: string } };
  return err?.code === "23505" || err?.cause?.code === "23505";
}

/**
 * Sets how an institute runs on Zinny. A mode is fixed when the institute is made: it can be
 * set only in the transaction that created the institute (the Zinny team's "New institute"),
 * and setting the mode it already has does nothing. Existing institutes stay as they are;
 * converting one waits for a customer who asks.
 *
 * Insert the institute at the top level of that transaction, not inside a savepoint
 * (`tx.transaction(…)`): a row written in a savepoint carries the savepoint's own transaction
 * id, so it doesn't count as made here and the mode is refused.
 */
export async function setUniversityModeTx(tx: Tx, actor: Actor, universityId: string, mode: UniversityMode) {
  assertPlatform(actor, "platform.manage_universities");
  if (!MODES.includes(mode)) throw new ValidationError("The mode is shared, direct, white label or marketplace only.");
  const [u] = await tx
    .select({
      mode: universities.mode,
      // The row was written by this very transaction, and at its start: it was created here.
      createdHere: sql<boolean>`(${universities}.xmin = pg_current_xact_id()::xid and ${universities.createdAt} = now())`,
    })
    .from(universities)
    .where(eq(universities.id, universityId))
    .for("update");
  if (!u) throw new NotFoundError("Institute");
  if (u.mode === mode) return { mode, changed: false };
  if (!u.createdHere) {
    throw new ConflictError("An institute's mode is set when it is created and can't be changed afterwards.");
  }
  await tx.update(universities).set({ mode }).where(eq(universities.id, universityId));
  await audit(tx, inInstitute(actor, universityId), "university.mode", "university", universityId, { from: u.mode, to: mode });
  clearSiteCache({ universityId });
  return { mode, changed: true };
}

/**
 * Makes a white-label institute's fallback address, `<slug>.<SITE_FALLBACK_DOMAIN>`, if it
 * has none: active at once (the neutral domain is Zinny's, with a wildcard certificate), for
 * both the app and the website, and primary until the institute brings its own address. The
 * host is stored, so renaming the slug later never moves it. Returns the address.
 */
export async function ensureFallbackAddressTx(tx: Tx, actor: Actor, universityId: string) {
  assertPlatform(actor, "platform.manage_universities");
  const [u] = await tx
    .select({ slug: universities.slug, mode: universities.mode })
    .from(universities)
    .where(eq(universities.id, universityId))
    .for("update");
  if (!u) throw new NotFoundError("Institute");
  if (u.mode !== "white_label") throw new ValidationError("Only a white-label institute has its own web address. Set the institute's mode first.");

  const [existing] = await tx
    .select()
    .from(tenantDomains)
    .where(and(eq(tenantDomains.universityId, universityId), eq(tenantDomains.kind, "fallback"), ne(tenantDomains.status, "removed")));
  if (existing) return existing;

  if (!fallbackDomain()) {
    throw new ValidationError("White-label institutes can't be made yet: Zinny's neutral domain for their first web address isn't set. Set SITE_FALLBACK_DOMAIN, then try again.");
  }
  const hostname = fallbackHostFor(u.slug);
  const [primary] = await tx
    .select({ id: tenantDomains.id })
    .from(tenantDomains)
    .where(and(eq(tenantDomains.universityId, universityId), eq(tenantDomains.isPrimary, true)));
  const now = new Date();
  let row: typeof tenantDomains.$inferSelect;
  try {
    // A savepoint, so a clash leaves the caller's transaction usable for the error it reports.
    [row] = await tx.transaction((sp) =>
      sp
        .insert(tenantDomains)
        .values({
          universityId,
          hostname,
          purpose: "both",
          kind: "fallback",
          status: "active",
          isPrimary: !primary,
          verifiedAt: now,
          activatedAt: now,
          createdBy: actor.userId || null,
        })
        .returning(),
    );
  } catch (e) {
    if (isUniqueViolation(e)) throw new ConflictError(`The web address ${hostname} is already in use. Ask the Zinny team to look at it.`);
    throw e;
  }
  await audit(tx, inInstitute(actor, universityId), "site_address.create", "tenant_domain", row.id, { hostname, kind: "fallback", purpose: "both" });
  clearSiteCache({ host: hostname, universityId });
  return row;
}
