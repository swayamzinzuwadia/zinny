import { notFound, permanentRedirect } from "next/navigation";
import { hrefs } from "@/server/site/context";

const GROUP = { administration: "admin", teaching: "teaching" } as const;

/**
 * Administration and Teaching are one list now, People › Staff, with chips (admin redesign 4.15).
 * The old addresses land on the matching chip. Kept for at least two releases.
 */
export default async function OldPeopleList({ params }: { params: Promise<{ uni: string; group: string }> }) {
  const { uni, group } = await params;
  if (!(group in GROUP)) notFound();
  permanentRedirect((await hrefs(uni)).app(`/admin/users/staff?group=${GROUP[group as keyof typeof GROUP]}`));
}
