import { redirect } from "next/navigation";
import { spaceContext } from "@/server/context";
import { welcomeFor } from "@/modules/connect/first-visit";

export const metadata = { title: "Welcome" };

/**
 * The first visit has its own address, but the learner layout is what shows it: while a
 * student's first visit is due, every learner page is the first visit (./screen.tsx), so it
 * can't be stepped around. Once it is done, this address just leads home.
 */
export default async function WelcomePage({ params }: { params: Promise<{ uni: string }> }) {
  const { uni } = await params;
  const { actor } = await spaceContext(uni);
  if (!(await welcomeFor(actor))) redirect(`/${uni}/learn`);
  return null;
}
