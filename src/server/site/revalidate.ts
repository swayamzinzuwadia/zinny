/**
 * What a change to an institute's slug or addresses must clear: this instance's copy of its
 * addresses (./resolve.ts), and Next's cached pages and data built from them.
 *
 * The website's pages are cached by slug under the website builder's tag
 * (src/modules/website-builder/cached.ts `siteTag`); core names the same string here rather
 * than import the module, and tests/site/chrome.test.tsx keeps the two equal.
 */
import { revalidateTag } from "next/cache";
import { workAsyncStorage } from "next/dist/server/app-render/work-async-storage.external";
import { siteAddressTag } from "./links";
import { clearSiteCache } from "./resolve";

/** The website builder's cache tag for an institute's public site (its `siteTag`). */
export const websiteTag = (slug: string) => `website-builder:site:${slug}`;

function insideRequest(): boolean {
  try {
    return workAsyncStorage.getStore() !== undefined;
  } catch {
    return false;
  }
}

/**
 * Expires these cache tags at once. Outside a request (a script, a job runner with no Next
 * cache) there is nothing cached in this process, so nothing to do; inside one an error is real.
 */
export function expireTags(tags: readonly string[]) {
  for (const tag of tags) {
    try {
      revalidateTag(tag, { expire: 0 });
    } catch (e) {
      if (insideRequest()) throw e;
    }
  }
}

/**
 * After an institute's slug changed: forget its addresses on this instance, and expire its
 * website under both slugs (the old pages must stop answering, the new ones start fresh) and
 * everything built from its addresses.
 */
export function afterSlugChange(universityId: string, oldSlug: string, newSlug: string) {
  clearSiteCache({ universityId });
  expireTags([websiteTag(oldSlug), websiteTag(newSlug), siteAddressTag(universityId)]);
}
