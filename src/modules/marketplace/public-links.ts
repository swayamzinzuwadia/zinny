import "server-only";
/**
 * Links from an institute's admin pages to the public marketplace. On Zinny's own address they
 * are short paths; on an institute's own address the marketplace isn't served
 * (`mapInstituteRequest` sends /marketplace/... nowhere), so they lead to Zinny's address,
 * as the learner app's `marketplaceFor` does.
 */
import { siteContext } from "@/server/site/context";
import { platformOrigin } from "@/server/site/links";

/** Builds public marketplace addresses for this request: `href("/marketplace/<id>")`. */
export async function marketplaceLinks(): Promise<(path: `/marketplace${string}`) => string> {
  if ((await siteContext()).kind === "platform") return (path) => path;
  const zinny = platformOrigin();
  return (path) => `${zinny}${path}`;
}
