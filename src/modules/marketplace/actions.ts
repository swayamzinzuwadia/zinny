"use server";

/** Server actions for the marketplace. They only call services; the services check every permission. */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionState } from "@/components/forms";
import { attempt, rupeesToPaise, str } from "@/server/action";
import { currentUserId } from "@/server/auth/session";
import { platformContext, spaceContext } from "@/server/context";
import type { SellerReview, SellerState } from "@/server/core";
import { ValidationError } from "@/server/errors";
import { hrefs } from "@/server/site/context";
import { inr } from "@/modules/payments/money";
import { startBundle } from "@/modules/payments/bundles";
import { createBatchListing, createCode, createCombo, createListing, removeBatchListing, setCodeStatus, setListingStatus, updateListing } from "./listings";
import { addToCart, cartCount, removeFromCart } from "./cart";
import { removeStorefrontLogo, setShowRecordingsOnWebsite, setStorefrontLogo, updateStorefront } from "./storefront";
import { applyToSell, decideSeller, updateApplication, withdrawApplication, type ApplicationInput } from "./seller";
import { quoteCode, startPurchase } from "./service";

/** Everywhere a listing shows: the admin pages, the course editor, the catalogue and the institute's website. */
function refresh(uni: string) {
  revalidatePath(`/${uni}/admin/marketplace`, "layout");
  revalidatePath(`/${uni}/admin/products/courses`, "layout");
  revalidatePath("/marketplace", "layout");
  refreshSite(uni);
}

/** The institute's own website shows its shelf from the marketplace, and is cached for minutes (site/[uni]/page.tsx). */
function refreshSite(slug: string) {
  revalidatePath(`/site/${slug}`);
}

/** "Buy": holds the purchase at the price after any code and opens checkout at the selling institute. "Apply" only shows that price. */
export async function buyAction(_: ActionState, data: FormData): Promise<ActionState> {
  const listingId = str(data, "listingId");
  const code = str(data, "code");
  if (str(data, "intent") === "apply") {
    return attempt(async () => {
      if (!code) throw new ValidationError("Type a code first.");
      const q = await quoteCode(listingId, code);
      return `Code applied: ${inr(q.pricePaise)}, saving ${inr(q.savedPaise)}. If the institute charges GST, it is added at checkout.`;
    });
  }
  const userId = await currentUserId();
  if (!userId) redirect(`/login?next=${encodeURIComponent(`/marketplace/${listingId}`)}`);
  let dest: string | null = null;
  const res = await attempt(async () => {
    const { slug, orderId, live } = await startPurchase(userId, listingId, code);
    // A seat in a live batch is paid for on the marketplace's own checkout: the institute's
    // checkout page leads back to its course catalogue, which a marketplace buyer can't open.
    dest = live ? `/marketplace/checkout/${(await startBundle(userId, [orderId])).bundleId}` : `/${slug}/learn/checkout/${orderId}`;
  });
  if (dest) redirect(dest);
  return res;
}

/** An empty compare-at price means no deal. */
const fieldsOf = (data: FormData) => ({
  title: str(data, "title"),
  description: str(data, "description"),
  pricePaise: rupeesToPaise(str(data, "price")),
  compareAtPaise: str(data, "compareAt") ? rupeesToPaise(str(data, "compareAt")) : null,
});

export async function createListingAction(_: ActionState, data: FormData): Promise<ActionState> {
  const uni = str(data, "uni");
  return attempt(async () => {
    const { actor } = await spaceContext(uni);
    const [kind, sourceId] = str(data, "source").split(":");
    if ((kind !== "course" && kind !== "lecture") || !sourceId) throw new ValidationError("Choose a course or lecture to sell.");
    await createListing(actor, { kind, sourceId, ...fieldsOf(data) });
    refresh(uni);
    return "Listed. It's on the marketplace now.";
  });
}

/** "List a live batch": a seat in a real batch, at the marketplace price. The title is the course's own. */
export async function createBatchListingAction(_: ActionState, data: FormData): Promise<ActionState> {
  const uni = str(data, "uni");
  return attempt(async () => {
    const { actor } = await spaceContext(uni);
    const batchId = str(data, "batchId");
    if (!batchId) throw new ValidationError("Choose the batch to list.");
    await createBatchListing(actor, {
      batchId,
      description: str(data, "description"),
      pricePaise: rupeesToPaise(str(data, "price")),
      compareAtPaise: str(data, "compareAt") ? rupeesToPaise(str(data, "compareAt")) : null,
      lateJoin: data.get("lateJoin") === "on",
    });
    refresh(uni);
    return "Listed. Seats in this batch are on the marketplace now.";
  });
}

/**
 * "Put on sale", the last step of the New listing sheet (admin redesign, part 7): one action for
 * every kind. A recorded course or a lecture names its source (`source`), a combo its courses
 * (`courseIds`), and a seat in a live batch its batch (`batchId`).
 */
export async function newListingAction(_: ActionState, data: FormData): Promise<ActionState> {
  const uni = str(data, "uni");
  return attempt(async () => {
    const { actor } = await spaceContext(uni);
    const kind = str(data, "kind");
    if (kind === "course" || kind === "lecture") {
      const sourceId = str(data, "source");
      if (!sourceId) throw new ValidationError(kind === "course" ? "Choose the course to sell." : "Choose the lecture to sell.");
      await createListing(actor, { kind, sourceId, ...fieldsOf(data) });
    } else if (kind === "combo") {
      const courseIds = data.getAll("courseIds").map(String).filter(Boolean);
      await createCombo(actor, { courseIds, ...fieldsOf(data) });
    } else if (kind === "batch") {
      const batchId = str(data, "batchId");
      if (!batchId) throw new ValidationError("Choose the batch to sell seats in.");
      await createBatchListing(actor, { batchId, ...fieldsOf(data), lateJoin: data.get("lateJoin") === "on" });
    } else {
      throw new ValidationError("Choose what to sell.");
    }
    refresh(uni);
    return kind === "batch" ? "On sale. Seats in this batch are on the marketplace now." : "On sale. It's on the marketplace now.";
  });
}

/** "Remove", for a live batch. Goes back to the listings once it is gone. */
export async function removeListingAction(_: ActionState, data: FormData): Promise<ActionState> {
  const uni = str(data, "uni");
  let done = false;
  const res = await attempt(async () => {
    const { actor } = await spaceContext(uni);
    await removeBatchListing(actor, str(data, "listingId"));
    refresh(uni);
    done = true;
  });
  if (done && data.get("stay") === "1") return { ok: "Removed. People who bought a seat keep it.", at: Date.now() };
  if (done) redirect((await hrefs(uni)).app("/admin/marketplace/listings?tab=removed"));
  return res;
}

export async function updateListingAction(_: ActionState, data: FormData): Promise<ActionState> {
  const uni = str(data, "uni");
  return attempt(async () => {
    const { actor } = await spaceContext(uni);
    // The late-joining tick is only on a live batch's form; a marker field tells an unticked box from no box.
    const lateJoin = data.has("hasLateJoin") ? { lateJoin: data.get("lateJoin") === "on" } : {};
    await updateListing(actor, str(data, "listingId"), { ...fieldsOf(data), ...lateJoin });
    refresh(uni);
    return "Listing saved. New buyers see these details and this price.";
  });
}

export async function setListingStatusAction(_: ActionState, data: FormData): Promise<ActionState> {
  const uni = str(data, "uni");
  const status = str(data, "status") === "live" ? "live" : "paused";
  return attempt(async () => {
    const { actor } = await spaceContext(uni);
    await setListingStatus(actor, str(data, "listingId"), status);
    refresh(uni);
    return status === "live" ? "Back on the marketplace." : "Taken off the marketplace. People who bought it keep their access.";
  });
}

export async function createComboAction(_: ActionState, data: FormData): Promise<ActionState> {
  const uni = str(data, "uni");
  return attempt(async () => {
    const { actor } = await spaceContext(uni);
    const courseIds = data.getAll("courseIds").map(String).filter(Boolean);
    await createCombo(actor, { courseIds, ...fieldsOf(data) });
    refresh(uni);
    return "Combo listed. It's on the marketplace now.";
  });
}

export async function createCodeAction(_: ActionState, data: FormData): Promise<ActionState> {
  const uni = str(data, "uni");
  return attempt(async () => {
    const { actor } = await spaceContext(uni);
    const kind = str(data, "kind") === "amount" ? "amount" : "percent";
    const raw = str(data, "value");
    const code = await createCode(actor, {
      code: str(data, "code"),
      kind,
      value: kind === "amount" ? rupeesToPaise(raw) : Math.round(Number(raw)),
      listingId: str(data, "listingId") || null,
      startsOn: str(data, "startsOn") || null,
      endsOn: str(data, "endsOn") || null,
      maxUses: str(data, "maxUses") ? Math.round(Number(str(data, "maxUses"))) : null,
    });
    refresh(uni);
    return `Code ${code.code} is ready. Buyers type it on the course page before they pay.`;
  });
}

export async function setCodeStatusAction(_: ActionState, data: FormData): Promise<ActionState> {
  const uni = str(data, "uni");
  const status = str(data, "status") === "active" ? "active" : "paused";
  return attempt(async () => {
    const { actor } = await spaceContext(uni);
    await setCodeStatus(actor, str(data, "codeId"), status);
    refresh(uni);
    return status === "active" ? "Code switched back on." : "Code paused. Nobody can use it until you switch it back on.";
  });
}

/* ───────────────────────────── Storefront (admin redesign, part 7) ───────────────────────────── */

export async function updateStorefrontAction(_: ActionState, data: FormData): Promise<ActionState> {
  const uni = str(data, "uni");
  return attempt(async () => {
    const { actor } = await spaceContext(uni);
    await updateStorefront(actor, { name: str(data, "name"), about: str(data, "about") });
    refresh(uni);
    return "Storefront saved. Buyers see it on the marketplace now.";
  });
}

/** "Show my recordings on my website", switched on or off. */
export async function storefrontWebsiteAction(_: ActionState, data: FormData): Promise<ActionState> {
  const uni = str(data, "uni");
  const on = str(data, "show") === "on";
  return attempt(async () => {
    const { actor } = await spaceContext(uni);
    await setShowRecordingsOnWebsite(actor, on);
    refresh(uni);
    return on ? "Your website shows your recordings again." : "Your website no longer shows your recordings. They stay on the marketplace.";
  });
}

export async function storefrontLogoAction(_: ActionState, data: FormData): Promise<ActionState> {
  const uni = str(data, "uni");
  return attempt(async () => {
    const { actor } = await spaceContext(uni);
    const file = data.get("logo");
    if (!(file instanceof File) || file.size === 0) throw new ValidationError("Choose a PNG or JPEG image for the logo.");
    await setStorefrontLogo(actor, { bytes: new Uint8Array(await file.arrayBuffer()), size: file.size });
    refresh(uni);
    return "Logo uploaded. Buyers see it on your storefront.";
  });
}

export async function removeStorefrontLogoAction(_: ActionState, data: FormData): Promise<ActionState> {
  const uni = str(data, "uni");
  return attempt(async () => {
    const { actor } = await spaceContext(uni);
    await removeStorefrontLogo(actor);
    refresh(uni);
    return "Logo removed. Your website's logo shows instead.";
  });
}

/* ───────────────────────────── Cart ───────────────────────────── */

export type CartResult = { ok: true; count: number } | { ok: false; error: string; signIn?: boolean };

/** "Add to cart", called from the listing page so its animation can start straight away. */
export async function addToCartAction(listingId: string): Promise<CartResult> {
  const userId = await currentUserId();
  if (!userId) return { ok: false, error: "Sign in to add this to your cart.", signIn: true };
  const res = await attempt(async () => {
    await addToCart(userId, String(listingId));
  });
  if (res && "error" in res && res.error) return { ok: false, error: res.error };
  // No revalidation here: the header badge takes the new count when the basket lands in it.
  return { ok: true, count: await cartCount(userId) };
}

export async function removeFromCartAction(_: ActionState, data: FormData): Promise<ActionState> {
  const userId = await currentUserId();
  if (!userId) redirect("/login?next=/marketplace/cart");
  return attempt(async () => {
    await removeFromCart(userId, str(data, "listingId"));
    revalidatePath("/marketplace", "layout");
    return "Taken out of your cart.";
  });
}

/* ───────────────────────────── Selling: the institute applies, Zinny decides (admin redesign, part 1) ───────────────────────────── */

const applicationOf = (data: FormData): ApplicationInput => ({
  storefrontName: str(data, "storefrontName"),
  about: str(data, "about"),
  sells: str(data, "sells"),
  subjects: str(data, "subjects"),
  contactName: str(data, "contactName"),
  contactPhone: str(data, "contactPhone"),
  contactEmail: str(data, "contactEmail"),
  agreed: data.get("agreed") === "on",
});

/** Everywhere a seller state shows: the institute's marketplace area, its dashboard and Zinny's panel. */
function refreshSeller(uni: string) {
  refresh(uni);
  revalidatePath("/[uni]/admin", "layout");
  revalidatePath("/platform", "layout");
}

/** After a change, back to Seller status, which says what happened. */
async function toSellerStatus(uni: string, done: string): Promise<never> {
  redirect((await hrefs(uni)).app(`/admin/marketplace/seller?done=${done}`));
}

/** "Send application" (and "Apply again"). */
export async function applyToSellAction(_: ActionState, data: FormData): Promise<ActionState> {
  const uni = str(data, "uni");
  let sent = false;
  const res = await attempt(async () => {
    const { actor } = await spaceContext(uni);
    await applyToSell(actor, applicationOf(data));
    refreshSeller(uni);
    sent = true;
  });
  if (sent) await toSellerStatus(uni, "sent");
  return res;
}

/** "Save changes" on the application while Zinny is reviewing it. */
export async function updateApplicationAction(_: ActionState, data: FormData): Promise<ActionState> {
  const uni = str(data, "uni");
  let saved = false;
  const res = await attempt(async () => {
    const { actor } = await spaceContext(uni);
    await updateApplication(actor, applicationOf(data));
    refreshSeller(uni);
    saved = true;
  });
  if (saved) await toSellerStatus(uni, "saved");
  return res;
}

/** "Withdraw application". */
export async function withdrawApplicationAction(_: ActionState, data: FormData): Promise<ActionState> {
  const uni = str(data, "uni");
  let gone = false;
  const res = await attempt(async () => {
    const { actor } = await spaceContext(uni);
    await withdrawApplication(actor);
    refreshSeller(uni);
    gone = true;
  });
  if (gone) await toSellerStatus(uni, "withdrawn");
  return res;
}

/**
 * Zinny's decision on one institute: Approve seller, Decline application, Pause selling, Resume
 * selling, End selling or Turn on selling. Each form says where it moves the institute (`to`);
 * the service works out the move from where the institute stands. Tick boxes carry a marker
 * field, so an unticked box is told apart from one the form doesn't have. Approve and Decline
 * also send back the application the page showed, so the decision is made on those answers.
 */
export async function decideSellerAction(_: ActionState, data: FormData): Promise<ActionState> {
  const universityId = str(data, "universityId");
  let move: string | null = null;
  const res = await attempt(async () => {
    const actor = await platformContext();
    const review = str(data, "review");
    const change = await decideSeller(actor, universityId, {
      to: str(data, "to") as SellerState,
      from: (str(data, "from") || undefined) as SellerState | undefined,
      note: str(data, "note") || null,
      review: review ? (review as SellerReview) : undefined,
      liveAllowed: data.has("hasLiveAllowed") ? data.get("liveAllowed") === "on" : undefined,
      mayReapply: data.has("hasMayReapply") ? data.get("mayReapply") === "on" : undefined,
      confirm: str(data, "confirm") || null,
      seen: data.has("applicationId") ? { applicationId: str(data, "applicationId") || null, updatedAt: str(data, "applicationAt") || null } : undefined,
    });
    revalidatePath("/platform", "layout");
    revalidatePath("/marketplace", "layout");
    refreshSite(change.slug);
    move = change.move;
  });
  if (move) redirect(`/platform/marketplace/sellers/${universityId}?done=${move}`);
  return res;
}
