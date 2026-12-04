/**
 * Settings for selling on the marketplace (admin redesign, part 1), from the environment
 * (src/modules/marketplace/ENV.md). Read on the server only.
 */

/** Where "Contact Zinny" writes to, about selling. */
export function sellerContactEmail(): string {
  const email = process.env.MARKETPLACE_SELLERS_EMAIL?.trim();
  return email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "sellers@zinny.in";
}

/** "Contact Zinny" as a mailto link, with a subject that names the institute. */
export function contactZinnyHref(institute: string): string {
  return `mailto:${sellerContactEmail()}?subject=${encodeURIComponent(`Selling on the marketplace: ${institute}`)}`;
}

/** The Zinny seller terms an application agrees to, when they are published; null shows the words without a link. */
export function sellerTermsUrl(): string | null {
  const url = process.env.MARKETPLACE_SELLER_TERMS_URL?.trim();
  return url && /^(https:\/\/|\/)/.test(url) ? url : null;
}
