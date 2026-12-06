/**
 * The restyled kit (section 6.8 of docs/v2/admin-redesign.md): its components keep their
 * props, tables line their headings up with their numbers, fields let a page's own size win,
 * and the development-only kit page is never served in production or on an institute's
 * address.
 */
import { Children, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { iconFor } from "@/components/action-icons";
import { DateRangeFilter } from "@/components/date-range-filter";
import { Popover } from "@/components/popover";
import { followStart } from "@/components/popup";
import { TabStrip } from "@/components/tab-strip";
import { Badge, Card, CardTitle, Empty, Notice, PageHeader, Table, Tabs, Td, fieldClass, inputClass } from "@/components/ui";
import { RESERVED_SLUGS, mapInstituteRequest, refusedOnPlatform } from "@/server/site/paths";

// The kit page's date range filter asks for the router, which only Next mounts.
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push: () => {}, replace: () => {}, prefetch: () => {}, refresh: () => {}, back: () => {}, forward: () => {} }),
}));

const html = (node: ReactElement) => renderToStaticMarkup(node);

/** Every element of a type in a tree that hasn't been rendered (children and the `trigger` prop). */
function elements(node: ReactNode, type: unknown): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) return node.flatMap((n) => elements(n, type));
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  const inside = [node.props.children, node.props.trigger].flatMap((n) => elements(n as ReactNode, type));
  return node.type === type ? [node, ...inside] : inside;
}

/** The words of a tab link: its first child. */
const labelOf = (link: ReactNode) => (isValidElement<{ children?: ReactNode }>(link) ? Children.toArray(link.props.children)[0] : null);

/** The class list of the first tag in the markup that matches. */
const classesOf = (markup: string, tag: RegExp) => (tag.exec(markup)?.[1] ?? "").split(" ");

describe("Table", () => {
  const table = html(
    <Table head={["Course", "Students", { label: "Price", align: "right" }, "Status"]}>
      <tr>
        <Td>Data Analytics</Td>
        <Td align="right">13</Td>
        <Td>₹12,000</Td>
        <Td className="text-right">Paid</Td>
      </tr>
    </Table>,
  );
  const heads = [...table.matchAll(/<th\b[^>]*class="([^"]*)"[^>]*>(.*?)<\/th>/g)].map((m) => ({ cls: m[1], label: m[2] }));

  it("puts a heading on the right when its column's numbers are", () => {
    expect(heads.map((h) => h.label)).toEqual(["Course", "Students", "Price", "Status"]);
    expect(heads[0].cls).not.toContain("text-right");
    expect(heads[1].cls).toContain("text-right");
    expect(heads[2].cls).toContain("text-right");
    expect(heads[3].cls).toContain("text-right");
  });

  it("draws the head on the sunken band and centres 48 px rows", () => {
    expect(table).toContain('<thead class="bg-sunken');
    for (const h of heads) expect(h.cls.split(" ")).toEqual(expect.arrayContaining(["h-10", "whitespace-nowrap", "font-medium", "border-line-strong"]));
    const cells = [...table.matchAll(/<td class="([^"]*)"/g)].map((m) => m[1].split(" "));
    for (const c of cells) expect(c).toEqual(expect.arrayContaining(["h-12", "align-middle", "px-4"]));
    expect(cells[1]).toEqual(expect.arrayContaining(["text-right", "tabular-nums"]));
  });

  it("still takes plain headings, and rows with a cell across the table", () => {
    const plain = html(
      <Table head={["A", "B"]}>
        <tr>
          <td colSpan={2}>Nothing yet</td>
        </tr>
      </Table>,
    );
    expect(plain).toContain(">A</th>");
    expect(plain).not.toContain("text-right");
  });
});

describe("fields", () => {
  it("give a page's own size, shape, padding and colours priority over the kit's", () => {
    const own = fieldClass("h-9 w-40 rounded-full text-[13px] px-4 bg-canvas border-danger").split(" ");
    for (const gone of ["h-10", "w-full", "rounded-control", "text-body", "px-3", "bg-surface", "border-control"]) expect(own).not.toContain(gone);
    // Focus, hover, disabled and error styles stay.
    for (const kept of ["focus:border-brand", "focus:ring-3", "hover:border-muted", "disabled:bg-sunken", "aria-invalid:border-danger", "text-ink", "border"]) expect(own).toContain(kept);
    expect(fieldClass("")).toBe(inputClass);
    // A colour of text is not a size.
    expect(fieldClass("text-muted").split(" ")).toContain("text-body");
    // Padding on one side (room for an icon) keeps the other side's.
    expect(fieldClass("pl-9").split(" ")).toContain("px-3");
    expect(fieldClass("p-2").split(" ")).not.toContain("px-3");
  });

  it("follow a new default value until someone changes them, like native fields", () => {
    // The people page's filters after "Clear filters": the page draws the form again with empty defaults.
    const applied = { value: "2026-02-01", start: "2026-02-01", changed: false };
    expect(followStart(applied, "")).toEqual({ value: "", start: "", changed: false });
    // A date someone picked and hasn't applied yet stays picked.
    const picked = { value: "2026-03-01", start: "2026-02-01", changed: true };
    expect(followStart(picked, "")).toEqual({ value: "2026-03-01", start: "", changed: true });
    // The same default again changes nothing.
    expect(followStart(applied, "2026-02-01")).toBe(applied);
  });

  it("are 40 px with a visible edge and a brand focus ring, never gold", () => {
    const c = inputClass.split(" ");
    expect(c).toEqual(expect.arrayContaining(["h-10", "rounded-control", "border-control", "bg-surface", "focus:border-brand", "focus:ring-brand/15", "placeholder:text-muted"]));
    expect(inputClass).not.toContain("gold");
  });
});

describe("the other restyled components", () => {
  it("keep their props and gain only optional ones", () => {
    const header = html(<PageHeader title="Weekday morning" subtitle="Mon to Fri" actions={<button>Edit batch</button>} />);
    expect(header).toContain("<h1");
    expect(header).toContain("Mon to Fri");
    expect(header).toContain("Edit batch");
    const full = html(
      <PageHeader
        title="Weekday morning"
        crumbs={[{ label: "Live classes", href: "/x" }, { label: "Batches" }]}
        status={<Badge tone="brand">Running</Badge>}
        facts={["Mon to Fri", null, "Farah Faculty"]}
        about="Seats count active enrolments."
        width="standard"
      />,
    );
    expect(full).toContain('aria-label="Breadcrumb"');
    expect(full).toContain("Mon to Fri · Farah Faculty");
    expect(full).toContain("About these numbers");
    expect(full).toContain("max-w-standard");
  });

  it("PageHeader opens About in a popover that stays on the screen, not a panel hung off the button", () => {
    const header = html(<PageHeader title="Kit" facts={["Every component", "every state"]} about={{ label: "About this page", content: "Development only." }} />);
    // A button that opens the Popup (kept inside the viewport, closed by Escape and a click outside); the words aren't drawn until it opens.
    expect(header).toMatch(/<button type="button" aria-expanded="false" class="group [^"]*">.*About this page<\/button>/);
    expect(header).not.toContain("<details");
    expect(header).not.toContain("Development only.");
    expect(header).not.toMatch(/absolute[^"]*w-80/);
  });

  it("PageHeader centres its actions on the title row, and keeps 24 px under its tabs", () => {
    const header = html(
      <PageHeader title="Data Analytics" actions={<button>Edit course</button>} tabs={<Tabs tabs={[{ key: "a", label: "Batches", href: "/a" }]} active="a" />} />,
    );
    // The title row: the h1 and the actions, centred against each other (not pushed down to the subtitle).
    const titleRow = /<header[^>]*><div class="([^"]*)"><div[^>]*><h1/.exec(header)?.[1].split(" ") ?? [];
    expect(titleRow).toEqual(expect.arrayContaining(["flex", "items-center", "justify-between"]));
    expect(titleRow).not.toContain("items-end");
    // Tabs bring their own bottom margin; inside the header it goes, so the gap stays the header's 24 px.
    expect(header).toContain('<header class="mb-6');
    expect(header).toContain("[&amp;&gt;*:last-child]:mb-0");
  });

  it("CardTitle lets a long hint wrap or drop under the title, never squeezing it", () => {
    const card = html(<CardTitle hint="One line for each thing you're charging for, with its own GST rate">Lines</CardTitle>);
    const row = classesOf(card, /^<div class="([^"]*)"/);
    expect(row).toEqual(expect.arrayContaining(["flex", "flex-wrap", "justify-between"]));
    const title = classesOf(card, /<h2 class="([^"]*)"/);
    expect(title).toContain("wrap-break-word");
    // The hint and its wrapper may shrink and wrap; neither keeps its one-line width.
    const wrapper = classesOf(card, /<\/h2><div class="([^"]*)"/);
    expect(wrapper).toContain("min-w-0");
    expect(wrapper).not.toContain("shrink-0");
    expect(classesOf(card, /<span class="([^"]*)">One line/)).toContain("min-w-0");
    // Only the action keeps its size.
    const withAction = html(
      <CardTitle hint="Weekday morning batch, Data Analytics" action={{ href: "/x", label: "See all" }}>
        Next live class
      </CardTitle>,
    );
    expect(classesOf(withAction, /<span class="([^"]*)"><a /)).toContain("shrink-0");
  });

  it("CardTitle renders an action as a quiet button link", () => {
    const card = html(
      <Card>
        <CardTitle action={{ href: "/demo/admin/products/courses", label: "See all" }}>Batches filling up</CardTitle>
      </Card>,
    );
    expect(card).toContain('data-card=""');
    expect(card).toContain('href="/demo/admin/products/courses"');
    expect(card).toContain("See all");
    expect(card).toContain("<svg");
  });

  it("Badge has the six tones, info and warn among them, and marks gold for counting", () => {
    for (const tone of ["neutral", "brand", "gold", "info", "warn", "danger"] as const) expect(html(<Badge tone={tone}>x</Badge>)).toContain(`data-tone="${tone}"`);
    expect(html(<Badge tone="info">Applied</Badge>)).toContain("bg-info-soft text-info");
    expect(html(<Badge tone="warn">Not approved</Badge>)).toContain("bg-warn-soft text-warn");
    expect(html(<Badge tone="gold" dot="pulse">Live now</Badge>)).toContain("now-dot");
  });

  it("Notice shows an icon with its text, Empty an icon and no dashed border", () => {
    expect(html(<Notice tone="warn">Renew soon</Notice>)).toMatch(/<svg[\s\S]*Renew soon/);
    const empty = html(<Empty title="No batches yet">A batch is a group of students.</Empty>);
    expect(empty).toContain("empty-state");
    expect(empty).not.toContain("border-dashed");
  });

  it("Tabs keep up to seven and put the rest under More, always showing the open one", () => {
    const tabs = Array.from({ length: 10 }, (_, i) => ({ key: `t${i}`, label: `Tab ${i}`, href: `/t/${i}`, count: i === 1 ? 1200 : undefined }));
    const shown = (active: string) => {
      const tree = Tabs({ tabs, active });
      const [strip] = elements(tree, TabStrip);
      const [more] = elements(tree, Popover);
      return {
        visible: Children.toArray(strip.props.children as ReactNode).map(labelOf),
        more: more ? Children.toArray(more.props.children as ReactNode).map(labelOf) : [],
        // Keyed by the open tab: after a pick the menu starts closed on the new page.
        moreKey: more?.key,
        out: html(<Tabs tabs={tabs} active={active} />),
      };
    };
    const first = shown("t1");
    expect(first.visible).toEqual(["Tab 0", "Tab 1", "Tab 2", "Tab 3", "Tab 4", "Tab 5", "Tab 6"]);
    expect(first.more).toEqual(["Tab 7", "Tab 8", "Tab 9"]);
    expect(first.moreKey).toBe("t1");
    expect(first.out).toContain('aria-current="page"');
    expect(first.out).toContain("1,200");
    const late = shown("t8");
    expect(late.visible).toEqual(["Tab 0", "Tab 1", "Tab 2", "Tab 3", "Tab 4", "Tab 5", "Tab 8"]);
    expect(late.more).toEqual(["Tab 6", "Tab 7", "Tab 9"]);
    expect(late.moreKey).toBe("t8");
    expect(shown("t0").moreKey).not.toBe(late.moreKey);
    expect(elements(Tabs({ tabs: tabs.slice(0, 3), active: "t0" }), Popover)).toEqual([]);
  });

  it("Tabs open More from a button, through the kit's Popup (Escape and a click outside close it), with a chevron that respects reduced motion", () => {
    const tabs = Array.from({ length: 9 }, (_, i) => ({ key: `t${i}`, label: `Tab ${i}`, href: `/t/${i}` }));
    const out = html(<Tabs tabs={tabs} active="t0" />);
    expect(out).not.toContain("<details");
    expect(out).toMatch(/<button type="button" aria-expanded="false" class="group [^"]*">More<svg/);
    expect(classesOf(out, /More<svg[^>]*class="([^"]*)"/)).toEqual(expect.arrayContaining(["group-aria-expanded:rotate-180", "motion-reduce:transition-none"]));
    // The hidden tabs are drawn only once it opens.
    expect(out).not.toContain("Tab 8");
  });

  it("Tabs keep the focus ring whole: room round the scrolling row, the ring inside a filter pill", () => {
    const tabs = [
      { key: "a", label: "Lessons", href: "/a" },
      { key: "b", label: "Live classes", href: "/b", count: 2 },
    ];
    const underline = html(<Tabs tabs={tabs} active="b" />);
    // The row scrolls sideways, so it would clip a ring drawn 2 px outside a 40 px tab: 4 px of room all round, given back by the margin.
    const row = classesOf(underline, /<nav class="([^"]*)"/);
    expect(row).toEqual(expect.arrayContaining(["tab-strip", "overflow-x-auto", "p-1", "-m-1"]));
    const pills = html(<Tabs variant="pills" label="Filter reviews by status" tabs={tabs} active="b" />);
    expect(pills).toContain('aria-label="Filter reviews by status"');
    const links = [...pills.matchAll(/<a [^>]*class="([^"]*)"/g)].map((m) => m[1].split(" "));
    expect(links).toHaveLength(2);
    for (const l of links) expect(l).toContain("focus-visible:-outline-offset-2");
  });

  it("Tabs scroll sideways on a phone with the open tab brought into view", () => {
    const tree = Tabs({ tabs: [{ key: "a", label: "Lessons", href: "/a" }, { key: "leaderboard", label: "Leaderboard", href: "/b" }], active: "leaderboard" });
    const [strip] = elements(tree, TabStrip);
    expect(strip.props.active).toBe("leaderboard");
  });

  it("Tabs as filters are pills on a sunken track, not a second row of page tabs", () => {
    const tabs = [
      { key: "pending", label: "Waiting", href: "/w", count: 4 },
      { key: "approved", label: "Approved", href: "/a", count: 18 },
    ];
    const pills = html(<Tabs variant="pills" label="Filter reviews by status" tabs={tabs} active="pending" />);
    expect(classesOf(pills, /<nav [^>]*class="([^"]*)"/)).toEqual(expect.arrayContaining(["bg-sunken", "rounded-full", "h-8"]));
    expect(classesOf(pills, /<a [^>]*aria-current="page"[^>]*class="([^"]*)"/)).toEqual(expect.arrayContaining(["bg-surface", "shadow-card"]));
    expect(pills).not.toContain("shadow-[inset_0_-1px_0_var(--color-line)]");
    // The default stays the underline.
    expect(html(<Tabs tabs={tabs} active="pending" />)).toContain("shadow-[inset_0_-1px_0_var(--color-line)]");
  });
});

describe("the date range filter", () => {
  const range = (key: "custom" | "this-month") => html(<DateRangeFilter basePath="/x" active={{ key, from: "2026-11-01", to: "2026-11-30" }} today="2026-12-05" />);

  it("draws a preset's focus ring inside the pill, where the scrolling track can't clip it", () => {
    const out = range("this-month");
    const presets = [...out.matchAll(/<a [^>]*class="([^"]*)"/g)].map((m) => m[1].split(" "));
    expect(presets.length).toBeGreaterThanOrEqual(5);
    for (const p of presets) expect(p).toContain("focus-visible:-outline-offset-2");
    expect(classesOf(out, /<nav [^>]*class="([^"]*)"/)).toContain("tab-strip");
  });

  it("shows when a custom range is the one applied", () => {
    const group = (out: string) => /<div role="group" aria-label="Custom date range"([^>]*)>/.exec(out)?.[1] ?? "";
    const custom = group(range("custom"));
    expect(custom).toContain('aria-current="true"');
    expect(custom).toMatch(/class="[^"]*\bring-brand\b/);
    const preset = group(range("this-month"));
    expect(preset).not.toContain("aria-current");
    expect(preset).not.toMatch(/\bring-brand\b/);
  });
});

describe("the new action verbs", () => {
  it.each([
    ["Look inside", "inspect"],
    ["Leave support mode", "signOut"],
    ["Extend by 30 days", "extend"],
    ["Add 60 minutes", "add"],
    ["Lock register", "lock"],
    ["Unlock register", "unlock"],
    ["Run now", "play"],
    ["Retry", "resend"],
    ["Skip this run", "skip"],
    ["Replay event", "replay"],
    ["Approve seller", "check"],
    ["Send back with a note", "resend"],
    ["Take down listing", "takeDown"],
    ["Put back", "restore"],
    ["Archive plan", "archive"],
    ["Place students", "place"],
    ["Share link", "send"],
  ])("%s gets the %s icon", (label, icon) => {
    expect(iconFor(label)).toBe(icon);
  });
});

describe("the kit page", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("is not found in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const { default: KitPage } = await import("@/app/dev/kit/page");
    await expect(KitPage({ searchParams: Promise.resolve({}) })).rejects.toThrow();
  });

  it("renders every section in development", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const { default: KitPage } = await import("@/app/dev/kit/page");
    const out = renderToStaticMarkup(await KitPage({ searchParams: Promise.resolve({}) }));
    for (const id of [
      "tokens",
      "type",
      "buttons",
      "badges",
      "status",
      "notices",
      "cards",
      "tabs",
      "tables",
      "empty",
      "fields",
      "formats",
      "icons",
      "header",
      // The new kit (admin redesign, part 4).
      "sections",
      "stat-strip",
      "timeline",
      "meters",
      "segmented",
      "banners",
      "attention",
      "data-table",
      "sheets",
      "dialogs",
      "menus",
      "toasts",
      "palette",
      "charts",
      "motion",
    ]) {
      expect(out).toContain(`id="${id}"`);
      // The index at the top links to it.
      expect(out).toContain(`href="#${id}"`);
    }
    expect(out).toContain("₹12,34,567");
    expect(out).toContain("Saturday, 5 December");
    // States that read with a detail show one.
    expect(out).toContain("Trial, ends 7 Dec");
    expect(out).toContain("Ends 24 Dec, in 19 days");
    // The new kit renders on the server too: the list's first page, the charts' frames.
    expect(out).toContain('aria-label="Batches"');
    expect(out).toContain("1–25 of 42");
    expect(out).toContain("Show as a table");
    expect(out).toContain("Open the command palette");
  });

  it("is served on Zinny's own address only, and no institute can take /dev", () => {
    expect(refusedOnPlatform("/dev/kit")).toBe(false);
    expect(RESERVED_SLUGS.has("dev")).toBe(true);
    for (const purpose of ["both", "app", "site"] as const) {
      expect(mapInstituteRequest({ slug: "demo", purpose }, "GET", "/dev/kit")).toEqual({ kind: "notFound", pathname: "/site/demo/missing" });
    }
  });
});
