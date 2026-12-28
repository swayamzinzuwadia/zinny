/**
 * Courses › Polls as rendered (admin redesign 4.6, part 12d): polls across courses with their
 * course, who they reach, votes and state; pills filter by state; each row opens the course's
 * Polls tab; and someone who runs no polls is told where polls are added.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { prerenderToNodeStream } from "react-dom/static.node";

const session = vi.hoisted(() => ({ current: null as null | { actor: unknown; university: unknown } }));
vi.mock("@/server/context", async (original) => ({
  ...(await original<typeof import("@/server/context")>()),
  spaceContext: async () => {
    if (!session.current) throw new Error("no session");
    return { ...session.current, isAdminUser: true, isLearner: false, isParent: false };
  },
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push() {}, replace() {}, refresh() {}, back() {}, forward() {}, prefetch() {} }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

const { closeDb } = await import("@/db/client");
const { universityBySlug } = await import("@/server/context");
const { closePoll, createPoll, listStaffPolls, vote } = await import("@/modules/assignments-polls/service/polls");
const { person } = await import("../fixtures");
const { twoBatches } = await import("./setup");
const { default: PollsPage } = await import("@/app/[uni]/admin/products/polls/page");

type Two = Awaited<ReturnType<typeof twoBatches>>;
type Actor = Two["admin"];

afterAll(closeDb);

let c: Two;
let university: unknown;
let board: Actor;

async function page(actor: Actor, search: Record<string, string> = {}) {
  session.current = { actor, university };
  const { prelude } = await prerenderToNodeStream(<>{(await PollsPage({ params: Promise.resolve({ uni: c.uni.slug }), searchParams: Promise.resolve(search) })) as ReactNode}</>);
  let out = "";
  for await (const chunk of prelude) out += chunk.toString();
  return out.replaceAll("<!-- -->", "").replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replaceAll("&quot;", '"');
}

/** The table's rows, as plain text. */
const rows = (html: string) => [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((m) => m[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()).filter((r) => !r.startsWith("Poll "));

beforeAll(async () => {
  c = await twoBatches("Polls Page U");
  university = await universityBySlug(c.uni.slug);
  board = await (await person("Bo Board", "board_owner", { universityId: c.uni.id })).actor();
  const base = { courseId: c.course.id, batchId: null, options: ["Saturday", "Sunday"], anonymous: false, resultsToStudents: true, opensTime: "09:00", closesTime: "18:00" };
  const open = await createPoll(c.hod, { ...base, question: "Which day suits the extra class?", opensDate: "2020-01-01", closesDate: "2099-01-01" });
  await createPoll(c.omar, { ...base, batchId: c.batchB.id, question: "Quiz on Friday?", anonymous: true, opensDate: "2098-01-01", closesDate: "2098-01-05" });
  const done = await createPoll(c.farah, { ...base, batchId: c.batch.id, question: "Revise SQL or Excel?", options: ["SQL", "Excel"], opensDate: "2020-01-01", closesDate: "2099-01-01" });
  const options = (await listStaffPolls(c.admin)).find((p) => p.id === open.id)!.options;
  await vote(c.riya, open.id, options[1].id);
  await closePoll(c.farah, done.id);
});

describe("Courses › Polls", () => {
  it("lists polls across courses: open first, with the course, who it reaches, votes and the leading answer", async () => {
    const html = await page(c.admin);
    const list = rows(html);
    expect(list).toHaveLength(3);
    expect(list[0]).toMatch(/^Which day suits the extra class\? Every batch Data Analytics .*1 of 3.*Sunday, 100%.*Closes .*2099.* Voting open$/);
    expect(list[1]).toMatch(/^Quiz on Friday\? Weekday evening only · Anonymous Data Analytics .*0 of 1.*No votes yet.*Opens .*2098.* Opens later$/);
    expect(list[2]).toMatch(/^Revise SQL or Excel\? Weekday morning only Data Analytics .*0 of 2.*No votes yet.*Closed .* Closed$/);
    // Each row opens the course's Polls tab, where a poll is closed, deleted or added.
    expect(html).toContain(`href="/${c.uni.slug}/admin/products/courses/${c.course.id}?tab=polls"`);
    // The pills count each state.
    for (const [label, n] of [["All", 3], ["Voting open", 1], ["Opens later", 1], ["Closed", 1]] as const) expect(html).toMatch(new RegExp(`>${label}</?[^>]*>\\s*(<[^>]+>)*${n}<`));
  });

  it("filters by state from the address, and ignores a state it doesn't know", async () => {
    expect(rows(await page(c.admin, { state: "open" })).map((r) => r.split("?")[0])).toEqual(["Which day suits the extra class"]);
    expect(rows(await page(c.admin, { state: "upcoming" })).map((r) => r.split("?")[0])).toEqual(["Quiz on Friday"]);
    expect(rows(await page(c.admin, { state: "closed" })).map((r) => r.split("?")[0])).toEqual(["Revise SQL or Excel"]);
    expect(rows(await page(c.admin, { state: "nonsense" }))).toHaveLength(3);
  });

  it("shows a teacher only the polls that reach their batches", async () => {
    // Omar teaches the evening batch: its own poll and the course-wide one, never the morning batch's.
    expect(rows(await page(c.omar)).map((r) => r.split("?")[0])).toEqual(["Which day suits the extra class", "Quiz on Friday"]);
  });

  it("tells someone with no polls where polls are added, and shows them no table", async () => {
    const html = await page(board);
    expect(rows(html)).toEqual([]);
    expect(html).toContain("No polls yet");
    expect(html).toContain("Polls tab");
  });
});
