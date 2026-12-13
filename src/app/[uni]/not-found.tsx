import { AddressNotFound, PlatformNotFound } from "@/components/not-found-page";
import { siteContext } from "@/server/site/context";

/**
 * Not found inside an institute's app (/learn/…, /profile/…, and any address the app doesn't
 * have: src/app/[uni]/[...rest]). Every page below [uni] is rendered per request, so this one
 * may read the address: on the institute's own, nothing of Zinny's shows; on Zinny's it is
 * Zinny's page, as it was before this file existed. No database read: Next renders this into
 * every page below [uni].
 */
export default async function AppNotFound() {
  return (await siteContext()).kind === "institute" ? <AddressNotFound /> : <PlatformNotFound />;
}
