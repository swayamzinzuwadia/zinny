import { redirect } from "next/navigation";
import { hasRole, type Actor } from "@/server/authz/engine";
import { marketplaceVisible } from "@/server/context";
import { hrefs, siteContext } from "@/server/site/context";
import { platformOrigin } from "@/server/site/links";
import type { LearnView } from "./nav";
import { ZINNY_SHOP, type ShopLinks } from "./shop";

const isStudent = (actor: Actor) => actor.assignments.some((a) => a.role === "student" || a.role === "alumni");

/**
 * Which learner app this person gets: a student's (or alumni's), a parent's read-only home,
 * or a buyer's (someone who only bought from this institute on the marketplace).
 */
export function learnView(actor: Actor, isParent: boolean): LearnView {
  if (isStudent(actor)) return "student";
  return isParent ? "parent" : "buyer";
}

/**
 * A parent (with no student role of their own) only has the home page with their child's
 * week. Every other learner page sends them back there instead of failing.
 */
export async function sendParentsHome(actor: Actor, uni: string): Promise<void> {
  if (hasRole(actor, ["parent"]) && !hasRole(actor, ["student", "alumni"])) redirect((await hrefs(uni)).app("/learn"));
}

/**
 * Where this person finds Zinny's marketplace from this institute's learner app, or null where
 * the app hides it: a white-label institute's own people never see it (core
 * `marketplaceVisible`), and their pages send them to the learner home instead. Someone who
 * only bought from the institute (the buyer view) keeps it: they are Zinny's customers and
 * learn on Zinny's address, so on the institute's own address their links lead there.
 */
export async function marketplaceFor(university: { id: string }, view: LearnView): Promise<ShopLinks | null> {
  if (view !== "buyer" && !(await marketplaceVisible(university))) return null;
  if ((await siteContext()).kind === "platform") return ZINNY_SHOP;
  const zinny = platformOrigin();
  return { library: `${zinny}${ZINNY_SHOP.library}`, browse: `${zinny}${ZINNY_SHOP.browse}` };
}

/** marketplaceFor someone who only bought from this institute, which is never hidden. */
export async function buyerShop(university: { id: string }): Promise<ShopLinks> {
  return (await marketplaceFor(university, "buyer")) ?? ZINNY_SHOP;
}
