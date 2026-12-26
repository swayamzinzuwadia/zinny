/**
 * The course page as rendered (admin redesign 4.6, part 12d): Overview is the default tab and
 * carries the modules' `adminCourseSummary` lines; the header's More menu offers each person only
 * what they may do (Duplicate, Change department, Sell on the marketplace, Archive or Restore,
 * Delete); the Change department sheet says why a course stays; and the Courses list keeps
 * archived courses under Archived.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { prerenderToNodeStream } from "react-dom/static.node";
import type { ZinnyModule } from "@/contracts/module";

const session = vi.hoisted(() => ({ current: null as null | { actor: unknown; university: unknown } }));
vi.mock("@/server/context", async (original) => ({
  ...(await original<typeof import("@/server/context")>()),
  spaceContext: async () => {
    if (!session.current) throw new Error("no session");
    return { ...session.current, isAdminUser: true, isLearner: false, isParent: false };
  },
}));
vi.mock("@/server/site/context", async (original) => {
  const o = await original<typeof import("@/server/site/context")>();
  return { ...o, siteContext: async () => ({ kind: "platform" }), hrefs: async (slug: string) => o.hrefsFor({ kind: "platform" }, slug) };
});
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push() {}, replace() {}, refresh() {}, back() {}, forward() {}, prefetch() {} }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));
// A server render has no view transitions: show each morph's name so the test can read it.
vi.mock("@/components/motion-client", async (original) => ({
  ...(await original<typeof import("@/components/motion-client")>()),
  Morph: ({ name, children }: { name: string; children: ReactNode }) => <span data-morph={name}>{children}</span>,
}));
// A closed More menu renders nothing: list its items so the test can read them.
vi.mock("@/components/menu", async (original) => ({
  ...(await original<typeof import("@/components/menu")>()),
  Menu: ({ items }: { items: { label: string; href?: string; confirm?: { title: string; body?: string; destructive?: boolean } }[] }) => (
    <ul data-menu="">
      {items.map((i) => (
        <li key={i.label} data-item={i.label} data-destructive={i.confirm?.destructive ? "" : undefined}>
          {i.href ? <a href={i.href}>{i.label}</a> : i.label}
          {i.confirm && <span data-confirm="">{`${i.confirm.title} ${i.confirm.body ?? ""}`}</span>}
        </li>
      ))}
    </ul>
  ),
}));
// A sheet opens on the client from the address; render its contents in place.
vi.mock("@/components/sheet", async (original) => ({
  ...(await original<typeof import("@/components/sheet")>()),
  Sheet: ({ title, children }: { title: string; children: ReactNode }) => (
    <div data-sheet={title}>{children}</div>
  ),
  SheetBody: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  SheetFooter: () => null,
  SheetClose: () => null,
  SheetForm: ({ children, submitLabel }: { children: ReactNode; submitLabel: string }) => <form data-submit={submitLabel}>{children}</form>,
}));

const { closeDb } = await import("@/db/client");
const { universityBySlug } = await import("@/server/context");
const { loadActor } = await import("@/server/actor");
const { setTestModules } = await import("@/server/registry");
const { createCourse, updateCourse } = await import("@/server/services/courses");
const { holdSeat } = await import("@/server/services/enrolment");
const { morphName } = await import("@/components/motion");
const { grant, makeDepartment, makeUser, person, setupCourse } = await import("../fixtures");
const { default: CoursePage } = await import("@/app/[uni]/admin/products/courses/[id]/page");
const { default: CoursesPage } = await import("@/app/[uni]/admin/products/courses/page");

type Actor = Awaited<ReturnType<typeof loadActor>>;
type World = Awaited<ReturnType<typeof setupCourse>>;

afterAll(closeDb);
afterEach(() => setTestModules([]));

let w: World;
let university: unknown;
let board: Actor;
let faculty: Actor;
let bothHod: Actor;
let bare: Awaited<ReturnType<typeof createCourse>>;

async function html(node: ReactNode) {
  const { prelude } = await prerenderToNodeStream(<>{node}</>);
  let out = "";
  for await (const chunk of prelude) out += chunk.toString();
  return out.replaceAll("<!-- -->", "").replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replaceAll("&quot;", '"');
}

/** The course page as this person sees it. */
async function page(actor: Actor, courseId: string, search: Record<string, string> = {}) {
  session.current = { actor, university };
  return html(await CoursePage({ params: Promise.resolve({ uni: w.uni.slug, id: courseId }), searchParams: Promise.resolve(search) }));
}
async function list(actor: Actor, search: Record<string, string> = {}) {
  session.current = { actor, university };
  return html(await CoursesPage({ params: Promise.resolve({ uni: w.uni.slug }), searchParams: Promise.resolve(search) }));
}
/** The labels in the page's More menu, in order. */
const menu = (out: string) => [...out.matchAll(/data-item="([^"]+)"/g)].map((m) => m[1]);
const openTab = (out: string) => out.match(/aria-current="page"[^>]*>([^<]+)</)?.[1];

beforeAll(async () => {
  w = await setupCourse({ name: "Course Page U", pricePaise: 120_000 });
  university = await universityBySlug(w.uni.slug);
  const mkt = await makeDepartment(w.uni.id, "MKT", "Marketing");
  board = await (await person("Bo Board", "board_owner", { universityId: w.uni.id })).actor();
  faculty = await loadActor(w.facultyUserId, w.uni.id);
  const both = await makeUser("Bina Both");
  await grant(both.id, "hod", { universityId: w.uni.id, departmentId: w.dept.id });
  await grant(both.id, "hod", { universityId: w.uni.id, departmentId: mkt.id });
  bothHod = await loadActor(both.id, w.uni.id);
  const riya = await w.student("Riya Seated");
  expect((await holdSeat(riya, { batchId: w.batch.id })).status).toBe("enrolled");
  bare = await createCourse(w.hod, { departmentId: w.dept.id, title: "Never run yet", pricePaise: 0 });
});

describe("the course page", () => {
  it("opens on Overview, with the course's facts in the header and its row's morph name", async () => {
    const out = await page(w.hod, w.course.id);
    expect(openTab(out)).toBe("Overview");
    expect(out).toContain(`data-morph="${morphName("course", w.course.id)}"`);
    for (const fact of ["Computer Science", "₹1,200 + 18% GST", "1 batch", "1 student"]) expect(out).toContain(fact);
    expect(out).toContain("Published");
    expect(out).toContain("Across this course");
    // The tabs it had before still open by their address; one it doesn't have falls back to Overview.
    expect(openTab(await page(w.hod, w.course.id, { tab: "batches" }))).toBe("Batches");
    expect(openTab(await page(w.hod, w.course.id, { tab: "settings" }))).toBe("Settings");
    expect(openTab(await page(w.hod, w.course.id, { tab: "no-such-tab" }))).toBe("Overview");
  });

  it("shows each module's summary line the viewer may see, and survives a module that fails", async () => {
    const fake: ZinnyModule = {
      id: "live-classes",
      adminCourseSummary: [
        { key: "live", order: 100, action: "course.view", lines: async ({ course, href }) => [{ key: "live", label: "Live classes", value: "6 classes this week", hint: `In ${course.title}`, href: href("/admin/live"), link: "Open Live classes" }] },
        { key: "broken", order: 150, action: "course.view", lines: async () => Promise.reject(new Error("module down")) },
        { key: "money", order: 400, action: "finance.view", lines: async () => [{ key: "fees", label: "Fees", value: "₹48,000 collected" }] },
        { key: "sell", order: 200, action: "course.update", lines: async ({ course, href }) => [{ key: "marketplace", label: "Marketplace", value: "Not on the marketplace", href: href(`/admin/marketplace/listings?sheet=new-listing&course=${course.id}`), link: "Sell on the marketplace" }] },
      ],
    };
    setTestModules([fake], { only: true });
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const hod = await page(w.hod, w.course.id);
    expect(errors).toHaveBeenCalledWith("adminCourseSummary.broken failed", expect.any(Error));
    errors.mockRestore();
    expect(hod).toContain("6 classes this week");
    expect(hod).toContain("In Data Analytics");
    expect(hod).toContain(`href="/${w.uni.slug}/admin/live"`);
    // A Head of Department holds no finance.view, so the fees line isn't theirs to see.
    expect(hod).not.toContain("₹48,000 collected");
    expect(await page(w.admin, w.course.id)).toContain("₹48,000 collected");
    // The marketplace's way in sits under More too, for people the line offers it to.
    expect(menu(hod)).toContain("Sell on the marketplace");
    expect(hod).toContain(`href="/${w.uni.slug}/admin/marketplace/listings?sheet=new-listing&course=${w.course.id}"`);
    const teacher = await page(faculty, w.course.id);
    expect(teacher).toContain("6 classes this week");
    expect(menu(teacher)).toEqual([]);
  });

  it("offers each person only the More actions they may take", async () => {
    setTestModules([], { only: true });
    // A course with a student: no Delete for anyone. The Head of its department alone can't move it.
    expect(menu(await page(w.hod, w.course.id))).toEqual(["Duplicate course", "Archive course"]);
    expect(menu(await page(w.admin, w.course.id))).toEqual(["Duplicate course", "Change department", "Archive course"]);
    expect(menu(await page(bothHod, w.course.id))).toEqual(["Duplicate course", "Change department", "Archive course"]);
    // A course nobody enrolled in or ordered can be deleted, after a confirmation in solid red.
    const fresh = await page(w.hod, bare.id);
    expect(menu(fresh)).toEqual(["Duplicate course", "Archive course", "Delete course"]);
    expect(fresh).toMatch(/data-item="Delete course" data-destructive=""/);
    expect(fresh).toContain("Delete Never run yet? Nobody has enrolled in it or ordered it.");
    expect(fresh).toContain("This can't be undone.");
    expect(fresh).not.toMatch(/data-item="Archive course" data-destructive/);
    // Read-only people get no menu, no Edit and no Publish.
    for (const who of [board, faculty]) {
      const out = await page(who, w.course.id);
      expect(out).not.toContain("data-menu");
      expect(out).not.toContain("Edit course");
      expect(out).not.toContain("Publish course");
    }
    // Publish course is the one primary while a draft, and gone once published.
    expect(fresh).toContain("Publish course");
    expect(await page(w.hod, w.course.id)).not.toContain("Publish course");
  });

  it("says in the Change department sheet why a course with batches stays, and offers a copy", async () => {
    setTestModules([], { only: true });
    const stays = await page(w.admin, w.course.id, { sheet: "change-department" });
    expect(stays).toContain('data-sheet="Change department"');
    expect(stays).toContain("This course has a batch. Their teachers teach in Computer Science");
    expect(stays).toContain("duplicate the course and move the copy");
    expect(stays).not.toContain('data-submit="Change department"');
    // A course that hasn't been run: pick one of the other departments the person may put it in.
    const moves = await page(w.admin, bare.id, { sheet: "change-department" });
    expect(moves).toContain('data-submit="Change department"');
    expect(moves).toMatch(/<option value="[0-9a-f-]{36}">Marketing<\/option>/);
    expect(moves).not.toMatch(/<option value="[0-9a-f-]{36}">Computer Science<\/option>/);
    // Without the right in another department there is no sheet at all.
    expect(await page(w.hod, bare.id, { sheet: "change-department" })).not.toContain("data-sheet");
  });

  it("says a course is archived, offers Restore, and keeps it out of the Courses list", async () => {
    setTestModules([], { only: true });
    expect(await list(w.hod)).toContain("Never run yet");
    expect(await list(w.hod)).not.toContain("Filter courses");
    await updateCourse(w.hod, bare.id, { status: "archived" });
    const out = await page(w.hod, bare.id);
    expect(out).toContain("This course is archived.");
    expect(out).toContain("Archived");
    expect(menu(out)).toEqual(["Duplicate course", "Restore course", "Delete course"]);
    expect(out).not.toContain("Publish course");
    const current = await list(w.hod);
    expect(current).toContain("Data Analytics");
    expect(current).not.toContain("Never run yet");
    expect(current).toContain(`href="/${w.uni.slug}/admin/products/courses?show=archived"`);
    const old = await list(w.hod, { show: "archived" });
    expect(old).toContain("Never run yet");
    expect(old).not.toContain("Data Analytics");
    expect(old).toContain(`data-morph="${morphName("course", bare.id)}"`);
  });

  it("is a 404 for an address that isn't a course", async () => {
    await expect(page(w.hod, "not-a-course")).rejects.toThrow(/NEXT_HTTP_ERROR_FALLBACK;404|NEXT_NOT_FOUND/);
    await expect(page(w.hod, "00000000-0000-4000-8000-000000000000")).rejects.toThrow(/NEXT_HTTP_ERROR_FALLBACK;404|NEXT_NOT_FOUND/);
  });
});
