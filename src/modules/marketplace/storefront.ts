/**
 * The institute's storefront on the marketplace (admin redesign, part 7): its name, the words
 * about it and its logo, with a preview, and "Show my recordings on my website". Seeing it
 * needs the marketplace area (marketplace.view or marketplace.manage); changing it needs
 * marketplace.manage across the whole institute, as applying to sell does. Buyer pages read it
 * first and the website profile after (service.ts).
 */
import { randomBytes } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { universities } from "@/db/schema";
import { assertCan, audit, storage, withTenant, type Actor } from "@/server/core";
import { ConflictError, ForbiddenError, ValidationError } from "@/server/errors";
import { characters, seesMarketplace } from "./seller";
import { mktSellerApplications, mktStorefronts } from "./schema";

export type Storefront = {
  /** False until the institute saves one, or Zinny first approves it (made from the application). */
  saved: boolean;
  name: string;
  about: string;
  logoKey: string | null;
  logoUrl: string | null;
  showRecordingsOnWebsite: boolean;
  updatedAt: Date | null;
  /** The institute's own name and web address, for the preview and "Open storefront". */
  institute: { name: string; slug: string };
};

/** A logo is a small PNG or JPEG: told apart by its first bytes, never by its name. */
export const MAX_LOGO_BYTES = 512 * 1024;

export function logoType(bytes: Uint8Array): "image/png" | "image/jpeg" | null {
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  return null;
}

function assertSees(actor: Actor) {
  if (!actor.universityId || !seesMarketplace(actor, actor.universityId)) throw new ForbiddenError("Only people who sell or see sales on the marketplace can see the storefront.");
}

/** Changing the storefront speaks for the whole institute: marketplace.manage across it. */
function assertEdits(actor: Actor) {
  assertCan(actor, "marketplace.manage", { universityId: actor.universityId! });
}

async function readTx(tx: Tx, universityId: string): Promise<Omit<Storefront, "logoUrl">> {
  const [[row], [u], [app]] = await Promise.all([
    tx.select().from(mktStorefronts),
    tx.select({ name: universities.name, slug: universities.slug }).from(universities).where(eq(universities.id, universityId)),
    tx.select({ name: mktSellerApplications.storefrontName, about: mktSellerApplications.about }).from(mktSellerApplications).orderBy(desc(mktSellerApplications.submittedAt)).limit(1),
  ]);
  const institute = { name: u?.name ?? "", slug: u?.slug ?? "" };
  if (row) return { saved: true, name: row.name, about: row.about, logoKey: row.logoKey, showRecordingsOnWebsite: row.showRecordingsOnWebsite, updatedAt: row.updatedAt, institute };
  return { saved: false, name: app?.name ?? institute.name, about: app?.about ?? "", logoKey: null, showRecordingsOnWebsite: true, updatedAt: null, institute };
}

/** The storefront as the institute's Storefront page shows it. */
export async function getStorefront(actor: Actor): Promise<Storefront> {
  assertSees(actor);
  const s = await withTenant(actor, (tx) => readTx(tx, actor.universityId!));
  return { ...s, logoUrl: s.logoKey ? await storage().signedUrl(s.logoKey, 3600) : null };
}

/** The name and about, checked as the application checks them (the table holds the same limits). */
export function cleanStorefront(input: { name: string; about: string }) {
  const name = input.name.trim().replace(/\s+/g, " ");
  const about = input.about.trim();
  if (characters(name) < 3 || characters(name) > 60) throw new ValidationError("Give your storefront a name of 3 to 60 characters.", "invalid", { field: "name" });
  const n = characters(about);
  if (n < 120 || n > 600) throw new ValidationError(`Tell learners about your institute in 120 to 600 characters. This has ${n}.`, "invalid", { field: "about" });
  if (/(?![\t\n\r])\p{Cc}/u.test(name + about)) throw new ValidationError("The text has a hidden character that can't be saved. Type it again rather than pasting it.");
  return { name, about };
}

/** "Save storefront": the name and the words about the institute. */
export async function updateStorefront(actor: Actor, input: { name: string; about: string }) {
  assertEdits(actor);
  const fields = cleanStorefront(input);
  return withTenant(actor, async (tx) => {
    const [before] = await tx.select().from(mktStorefronts);
    const values = { ...fields, updatedAt: new Date(), updatedBy: actor.userId || null };
    await tx
      .insert(mktStorefronts)
      .values({ universityId: actor.universityId!, ...values })
      .onConflictDoUpdate({ target: mktStorefronts.universityId, set: values });
    await audit(tx, actor, "marketplace.storefront_update", "mkt_storefront", actor.universityId!, {
      before: before ? { name: before.name, about: before.about } : null,
      after: fields,
    });
  });
}

/** A row to change one setting on: the one there, else one made from the application. Refused with no name and about yet. */
async function ensureRow(tx: Tx, actor: Actor) {
  const [row] = await tx.select().from(mktStorefronts);
  if (row) return row;
  const s = await readTx(tx, actor.universityId!);
  if (characters(s.about) < 120 || characters(s.name) < 3)
    throw new ConflictError("Give your storefront a name and a few words about your institute first, with Edit storefront.", "storefront_missing");
  const [made] = await tx.insert(mktStorefronts).values({ universityId: actor.universityId!, name: s.name.slice(0, 60), about: s.about }).returning();
  return made;
}

/** "Show my recordings on my website": on, the institute's own website shows its recordings from the marketplace. */
export async function setShowRecordingsOnWebsite(actor: Actor, on: boolean) {
  assertEdits(actor);
  return withTenant(actor, async (tx) => {
    const row = await ensureRow(tx, actor);
    if (row.showRecordingsOnWebsite === on) return;
    await tx.update(mktStorefronts).set({ showRecordingsOnWebsite: on, updatedAt: new Date(), updatedBy: actor.userId || null }).where(eq(mktStorefronts.universityId, row.universityId));
    await audit(tx, actor, "marketplace.storefront_website", "mkt_storefront", row.universityId, { before: row.showRecordingsOnWebsite, after: on });
  });
}

/** A new logo for the storefront (PNG or JPEG, up to 512 KB). Earlier ones stay in storage. */
export async function setStorefrontLogo(actor: Actor, file: { bytes: Uint8Array; size: number }) {
  assertEdits(actor);
  if (!file.size) throw new ValidationError("Choose a PNG or JPEG image for the logo.");
  if (file.size > MAX_LOGO_BYTES) throw new ValidationError("That image is larger than 512 KB. Make it smaller and upload it again.");
  const type = logoType(file.bytes);
  if (!type) throw new ValidationError("Upload the logo as a PNG or JPEG image.");
  return withTenant(actor, async (tx) => {
    const row = await ensureRow(tx, actor);
    const key = `${row.universityId}/marketplace/storefront/logo-${randomBytes(6).toString("hex")}.${type === "image/png" ? "png" : "jpg"}`;
    await storage().put({ key, body: file.bytes, contentType: type });
    await tx.update(mktStorefronts).set({ logoKey: key, updatedAt: new Date(), updatedBy: actor.userId || null }).where(eq(mktStorefronts.universityId, row.universityId));
    await audit(tx, actor, "marketplace.storefront_logo", "mkt_storefront", row.universityId, { bytes: file.size });
    return key;
  });
}

/** Back to the website's logo. */
export async function removeStorefrontLogo(actor: Actor) {
  assertEdits(actor);
  return withTenant(actor, async (tx) => {
    const [row] = await tx.select().from(mktStorefronts);
    if (!row?.logoKey) return;
    await tx.update(mktStorefronts).set({ logoKey: null, updatedAt: new Date(), updatedBy: actor.userId || null }).where(eq(mktStorefronts.universityId, row.universityId));
    await audit(tx, actor, "marketplace.storefront_logo_remove", "mkt_storefront", row.universityId);
  });
}
