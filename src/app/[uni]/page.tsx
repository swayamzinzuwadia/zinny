import { redirect } from "next/navigation";
import { spaceContext } from "@/server/context";
import { siteContext, spaceHomeTarget } from "@/server/site/context";
import { NoAccessHere } from "@/modules/identity/components/no-access";
import { signOutHereAction } from "../login/actions";

/**
 * A university's bare address (/<slug>, or "/" on an app-only address of its own). Signed-out
 * people are sent to sign in by spaceContext, and come back here to land in their own app.
 * Someone with no role here goes to the space picker on Zinny's address; on the institute's
 * own address that would be this page again, so they are told this account has no access.
 */
export default async function SpaceHome({ params }: { params: Promise<{ uni: string }> }) {
  const { uni } = await params;
  const { actor, university, isAdminUser, isLearner } = await spaceContext(uni);
  const to = spaceHomeTarget(await siteContext(), uni, { isAdminUser, isLearner, actor });
  if (to) redirect(to);
  return <NoAccessHere institute={university.name} email={actor.email} signOut={signOutHereAction} />;
}
