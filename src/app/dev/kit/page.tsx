import { notFound } from "next/navigation";
import type { CSSProperties, ReactNode } from "react";
import { ActionIcon, type ActionIconName } from "@/components/action-icons";
import { resolveRange } from "@/components/date-range";
import { formatCount, formatDate, formatDateTime, formatMoney, formatPercent, formatRange, formatRelative, formatTime, todayIn } from "@/components/format";
import { TONES, allStatuses, statusTone, type StatusKind } from "@/components/status";
import {
  ActionAnchor,
  ActionLink,
  Avatar,
  Badge,
  ButtonLabel,
  ButtonLink,
  Card,
  CardHeader,
  CardTitle,
  Empty,
  Notice,
  PageHeader,
  SeatMap,
  Spinner,
  Stat,
  Table,
  Tabs,
  Td,
  buttonClass,
  cx,
  iconButtonClass,
  type ButtonVariant,
} from "@/components/ui";
import { AttentionList, AttentionRow } from "@/components/attention-row";
import { Banner } from "@/components/banner";
import { KeyValue } from "@/components/key-value";
import { Meter } from "@/components/meter";
import { Section } from "@/components/section";
import { StatStrip } from "@/components/stat-strip";
import { Timeline } from "@/components/timeline";
import { ToastProvider } from "@/components/toast";
import { FormResults, Fields, Range, Search, SubmitButtons } from "./kit-client";
import { HISTORY, NOW } from "./kit-data";
import { KitCharts, KitCompactTable, KitDialogs, KitList, KitMenus, KitMoveList, KitPalette, KitSegmented, KitSheetButtons, KitSheets, KitTableStates, KitToasts } from "./kit-new";

/*
 * The kit page: every component of src/components in every state and tone, on one page, so a
 * change to the kit can be looked at before it reaches a screen. Development only.
 */

export const metadata = { title: "Kit" };

const COLOURS: { group: string; names: string[] }[] = [
  { group: "Text", names: ["ink", "muted", "faint"] },
  { group: "Surfaces and lines", names: ["canvas", "surface", "sunken", "line", "line-strong", "control"] },
  { group: "Brand", names: ["brand", "brand-strong", "brand-deep", "brand-soft", "brand-tint"] },
  { group: "Gold: now, and waiting for you", names: ["gold", "gold-strong", "gold-soft", "gold-hover"] },
  { group: "Status", names: ["info", "info-soft", "warn", "warn-soft", "danger", "danger-soft"] },
  { group: "Series and avatars", names: ["cat-1", "cat-2", "cat-3", "cat-4", "cat-5", "cat-6"] },
];

const TYPE: { token: string; cls: string; use: string }[] = [
  { token: "display 32/40", cls: "text-display font-semibold tracking-display", use: "The board's title; the one hero figure" },
  { token: "title 24/32", cls: "text-title font-semibold tracking-title", use: "Page and record titles" },
  { token: "heading 18/26", cls: "text-heading font-semibold", use: "Sections; sheet and dialog titles" },
  { token: "lead 16/24", cls: "text-lead font-medium", use: "Card titles" },
  { token: "body 14/20", cls: "text-body", use: "Body, inputs, buttons, tabs" },
  { token: "meta 13/18", cls: "text-meta text-muted", use: "Secondary text, table heads, labels" },
  { token: "caption 12/16", cls: "text-caption font-medium text-muted", use: "Badges, captions, chart axes" },
  { token: "stat 24/28", cls: "text-stat font-medium tracking-stat tabular-nums", use: "Figures: ₹12,34,567" },
];

const VARIANTS: ButtonVariant[] = ["primary", "secondary", "quiet", "ghost", "quietDanger", "danger", "dangerSolid", "gold"];

/** The red variants, shown with Delete and Remove. */
const RED = new Set<ButtonVariant>(["quietDanger", "danger", "dangerSolid"]);

const ICONS: ActionIconName[] = [
  "edit", "archive", "restore", "delete", "download", "upload", "open", "view", "hide", "add", "close", "send", "resend", "print", "settings", "key",
  "play", "copy", "check", "back", "forward", "move", "money", "support", "signOut", "inspect", "extend", "lock", "unlock", "skip", "replay", "takeDown", "place",
];

const VERBS = ["Look inside", "Leave", "Extend", "Add 60 minutes", "Lock register", "Unlock register", "Run now", "Retry", "Skip", "Replay", "Approve", "Send back", "Take down", "Put back", "Archive", "Place students", "Share"];

/** The page's sections, in order, for the index at the top. */
const SECTIONS: { id: string; label: string }[] = [
  { id: "tokens", label: "Colours" },
  { id: "type", label: "Type" },
  { id: "buttons", label: "Buttons" },
  { id: "badges", label: "Badges" },
  { id: "status", label: "Status words" },
  { id: "notices", label: "Notices" },
  { id: "cards", label: "Cards" },
  { id: "tabs", label: "Tabs" },
  { id: "tables", label: "Tables" },
  { id: "empty", label: "Empty states" },
  { id: "fields", label: "Fields" },
  { id: "formats", label: "Formats" },
  { id: "icons", label: "Icons" },
  { id: "header", label: "Page header" },
  { id: "sections", label: "Sections and facts" },
  { id: "stat-strip", label: "Stat strip" },
  { id: "timeline", label: "Timeline" },
  { id: "meters", label: "Meters" },
  { id: "segmented", label: "Segmented" },
  { id: "banners", label: "Banners" },
  { id: "attention", label: "Attention rows" },
  { id: "data-table", label: "Data table" },
  { id: "sheets", label: "Sheets" },
  { id: "dialogs", label: "Dialogs" },
  { id: "menus", label: "Menus" },
  { id: "toasts", label: "Toasts" },
  { id: "palette", label: "Command palette" },
  { id: "charts", label: "Charts" },
  { id: "motion", label: "Motion" },
];

/** A detail for the states that read with one ("Trial, ends 7 Dec"), as a screen would give it. */
const DETAILS: Record<string, string> = {
  "institute.trial": "ends 7 Dec",
  "licence.ends": "24 Dec",
  "licence.ending": "24 Dec, in 19 days",
  "listing.off_sale": "no seats left",
  "support.open": "1 h 20 min left",
};

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 border-b border-line py-3 last:border-b-0 sm:flex-row sm:items-center">
      <span className="w-32 shrink-0 text-meta text-muted">{label}</span>
      <div className="flex min-w-0 flex-wrap items-center gap-3">{children}</div>
    </div>
  );
}

// Render per request, so the build never prerenders it (a prerendered page can't carry the CSP nonce).
export const dynamic = "force-dynamic";

export default async function KitPage({ searchParams }: { searchParams: Promise<{ range?: string; from?: string; to?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const sp = await searchParams;
  // Fixed moments, so the examples read the same on every visit.
  const now = new Date("2026-12-05T10:30:00+05:30");
  const today = todayIn("Asia/Kolkata", now);
  const range = resolveRange(sp, today);
  const statuses = allStatuses();
  const kinds = [...new Set(statuses.map((s) => s.kind))] as StatusKind[];

  return (
    <div className="mx-auto max-w-wide px-4 py-8 md:px-6 xl:px-8" style={{ "--dt-sticky-top": "0px" } as CSSProperties}>
      <ToastProvider />
      <KitSheets />
      <PageHeader
        crumbs={[{ label: "Development", href: "/dev/kit" }, { label: "Kit" }]}
        title="Zinny kit"
        status={<Badge tone="info">Development only</Badge>}
        facts={["Every component of src/components", "every state and tone", "tokens from globals.css"]}
        actions={
          <>
            <ButtonLink href="/dev/kit#buttons" variant="secondary" icon="view">
              See buttons
            </ButtonLink>
            <ButtonLink href="/dev/kit#fields" icon="edit">
              Try the fields
            </ButtonLink>
          </>
        }
        about={{ label: "About this page", content: "It renders in development only: in production it is not found. Interactive parts submit to functions in the browser, never to the server." }}
      />

      <nav aria-label="Sections" className="mb-8 flex flex-wrap gap-2">
        {SECTIONS.map((s) => (
          <a key={s.id} href={`#${s.id}`} className={buttonClass("secondary", "sm")}>
            {s.label}
          </a>
        ))}
      </nav>

      <div className="space-y-8">
        <Section id="tokens" title="Colours" description="Every colour on a screen is one of these. Gold only marks now and waiting for you; faint is never for words people must read.">
          <div className="grid gap-6 lg:grid-cols-2">
            {COLOURS.map((c) => (
              <div key={c.group}>
                <h3 className="mb-2 text-meta font-medium text-muted">{c.group}</h3>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                  {c.names.map((n) => (
                    <div key={n} className="min-w-0">
                      <div className="h-12 rounded-chip border border-line" style={{ background: `var(--color-${n})` }} />
                      <div className="mt-1 truncate text-caption text-muted">{n}</div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            <div>
              <h3 className="mb-2 text-meta font-medium text-muted">Radius</h3>
              <div className="flex flex-wrap items-end gap-3">
                {(["chip", "control", "card", "board"] as const).map((r) => (
                  <div key={r} className="text-center">
                    <div className="size-14 border border-line-strong bg-surface" style={{ borderRadius: `var(--radius-${r})` }} />
                    <div className="mt-1 text-caption text-muted">{r}</div>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <h3 className="mb-2 text-meta font-medium text-muted">Elevation</h3>
              <div className="flex flex-wrap gap-3">
                {(["card", "raised", "pop"] as const).map((e) => (
                  <div key={e} className="flex size-16 items-end rounded-card border border-line bg-surface p-2 text-caption text-muted" style={{ boxShadow: `var(--shadow-${e})` }}>
                    {e}
                  </div>
                ))}
              </div>
            </div>
            <div>
              <h3 className="mb-2 text-meta font-medium text-muted">Focus ring</h3>
              <div className="flex flex-wrap items-center gap-4">
                <span className="rounded-full bg-surface px-3 py-1 text-meta outline-2 outline-offset-2 outline-brand">On paper</span>
                <span className="rounded-full bg-canvas px-3 py-1 text-meta outline-2 outline-offset-2 outline-brand">On canvas</span>
                <span className="on-dark rounded-control bg-brand-deep p-2">
                  <span className="block rounded-full px-3 py-1 text-meta text-canvas outline-2 outline-offset-2 outline-canvas">On the board</span>
                </span>
                <span className="on-dark rounded-control bg-brand-deep p-2">
                  <span className="block rounded-chip bg-surface p-1.5">
                    <span className="block rounded-full px-3 py-1 text-meta outline-2 outline-offset-2 outline-brand">Paper on the board</span>
                  </span>
                </span>
              </div>
            </div>
          </div>
        </Section>

        <Section id="type" title="Type" description="Seven sizes and figures. Weights 400, 500 and 600 only; 600 is for titles. 12 px is the smallest text anywhere.">
          <Card className="p-0!">
            {TYPE.map((t) => (
              <div key={t.token} className="flex flex-col gap-1 border-b border-line px-5 py-3 last:border-b-0 md:flex-row md:items-baseline md:gap-6">
                <span className="w-32 shrink-0 text-meta text-muted">{t.token}</span>
                <span className={cx("min-w-0 flex-1 truncate", t.cls)}>Batches for every schedule</span>
                <span className="text-meta text-muted md:w-64">{t.use}</span>
              </div>
            ))}
          </Card>
        </Section>

        <Section id="buttons" title="Buttons" description="md is 40 px, sm is 32 px (40 on touch screens). At most one primary button on a view. Danger is outlined, for a red button on a page; dangerSolid is only the confirming button of a destructive dialog, and what a solid button becomes for Delete.">
          <Card>
            {VARIANTS.map((v) => (
              <Row key={v} label={v}>
                <button type="button" className={buttonClass(v)}>
                  <ButtonLabel>{RED.has(v) ? "Delete batch" : v === "gold" ? "Join class" : "Add a student"}</ButtonLabel>
                </button>
                <button type="button" className={buttonClass(v, "sm")}>
                  <ButtonLabel icon={v === "gold" ? "play" : undefined}>{RED.has(v) ? "Remove" : v === "gold" ? "Start class" : "Edit plan"}</ButtonLabel>
                </button>
                <button type="button" disabled className={buttonClass(v, "sm")}>
                  <ButtonLabel icon="lock">Disabled</ButtonLabel>
                </button>
                <button type="button" disabled data-pending="" aria-busy className={buttonClass(v, "sm")}>
                  <Spinner className="size-3.5" />
                  Saving…
                </button>
                <button type="button" aria-label={RED.has(v) ? "Delete" : "Edit"} title={RED.has(v) ? "Delete" : "Edit"} className={iconButtonClass(RED.has(v) ? v : "quiet", "md")}>
                  <ActionIcon name={RED.has(v) ? "delete" : "edit"} />
                </button>
                <button type="button" aria-label="Copy" title="Copy" className={iconButtonClass(v === "secondary" ? "secondary" : "quiet", "sm")}>
                  <ActionIcon name="copy" />
                </button>
              </Row>
            ))}
            <Row label="onDark">
              <span className="on-dark flex flex-wrap items-center gap-3 rounded-control bg-brand-deep p-3">
                <button type="button" className={buttonClass("onDark")}>
                  <ButtonLabel>Add an extra class</ButtonLabel>
                </button>
                <button type="button" className={buttonClass("onDark", "sm")}>
                  <ButtonLabel>Send an announcement</ButtonLabel>
                </button>
                <button type="button" className={buttonClass("gold", "sm")}>
                  <ButtonLabel>Join class</ButtonLabel>
                </button>
              </span>
            </Row>
            <Row label="Links">
              <ButtonLink href="/dev/kit#buttons">Open batch</ButtonLink>
              <ActionLink href="/dev/kit#buttons">Edit plan</ActionLink>
              <ActionLink href="/dev/kit#buttons">Delete plan</ActionLink>
              <ActionLink href="/dev/kit#buttons">See all courses</ActionLink>
              <ActionAnchor href="/dev/kit" target="_blank" rel="noreferrer">
                Preview website
              </ActionAnchor>
              <ActionAnchor href="/dev/kit" icon="download">
                Download PDF
              </ActionAnchor>
            </Row>
          </Card>
          <h3 className="mt-6 mb-3 text-lead font-medium">Submit buttons</h3>
          <p className="mb-3 max-w-[72ch] text-body text-muted">Delete and Remove are red in every variant. Click one to see its pending state.</p>
          <Card>
            <SubmitButtons />
          </Card>
        </Section>

        <Section id="badges" title="Badges" description="20 px pills, with an optional dot. Words and tones come from statusTone().">
          <Card>
            {TONES.map((t) => (
              <Row key={t} label={t}>
                <Badge tone={t}>{t === "gold" ? "To review" : t[0].toUpperCase() + t.slice(1)}</Badge>
                <Badge tone={t} dot>
                  With a dot
                </Badge>
                {t === "gold" && (
                  <Badge tone="gold" dot="pulse">
                    Live now
                  </Badge>
                )}
              </Row>
            ))}
          </Card>
        </Section>

        <Section id="status" title="Status words" description="One word and one tone per state, from src/components/status.ts. Gold only for Live now, To review on Zinny's side and an open support session.">
          <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
            {kinds.map((k) => (
              <Card key={k}>
                <CardTitle hint={`${statuses.filter((s) => s.kind === k).length} states`}>{k[0].toUpperCase() + k.slice(1)}</CardTitle>
                <div className="flex flex-wrap gap-2">
                  {statuses
                    .filter((s) => s.kind === k)
                    .map((s) => {
                      const shown = statusTone(s.kind, s.state, { side: s.side, detail: DETAILS[`${s.kind}.${s.state}`] });
                      return (
                        <Badge key={`${s.state}-${s.side}`} tone={shown.tone} dot={shown.pulse ? "pulse" : undefined}>
                          {s.side === "zinny" ? `${shown.label} (Zinny)` : shown.label}
                        </Badge>
                      );
                    })}
                </div>
              </Card>
            ))}
          </div>
        </Section>

        <Section id="notices" title="Notices" description="Inside a page: a tinted band with an icon, body text and small actions.">
          <div className="grid gap-3 lg:grid-cols-2">
            {TONES.map((t) => (
              <Notice key={t} tone={t}>
                {t === "neutral"
                  ? "Only Accounts and fees and Institute Admins can send refunds."
                  : t === "brand"
                    ? "Payment recorded. Receipt R-0042 is ready."
                    : t === "gold"
                      ? "Data Analytics, Weekend is live now: 3 students have joined."
                      : t === "info"
                        ? "Zinny is reviewing your application. It usually takes a day."
                        : t === "warn"
                          ? "Your licence ends on 25 Dec 2026, 20 days from now. Renew it so students keep their access."
                          : "This part of the page couldn't load. Refresh to try again."}
              </Notice>
            ))}
            <Notice tone="warn">
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span>2 students are waiting for a seat.</span>
                <ActionLink href="/dev/kit#notices" icon="place">
                  Place students
                </ActionLink>
              </span>
            </Notice>
          </div>
        </Section>

        <Section id="cards" title="Cards and figures" description="White paper on cream: a hairline, a soft shadow, 20 px inside. A box never sits inside another box.">
          <div className="grid gap-4 lg:grid-cols-3">
            <Card>
              <CardTitle hint="1 class">Today&apos;s classes</CardTitle>
              <p className="text-body text-muted">A card title with a short hint on the right.</p>
            </Card>
            <Card>
              <CardTitle action={{ href: "/dev/kit#cards", label: "See all" }}>Batches filling up</CardTitle>
              <p className="text-body text-muted">A card title with its action: a quiet button on the right.</p>
            </Card>
            <Card>
              <CardHeader hint="6 of 8" action={{ href: "/dev/kit#cards", label: "Edit plan" }}>
                Both
              </CardHeader>
              <p className="text-body text-muted">CardHeader is the same component as CardTitle.</p>
            </Card>
          </div>
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <Card>
              <CardTitle hint="One line for each thing you're charging for, with its own GST rate and quantity">Lines</CardTitle>
              <p className="text-body text-muted">A hint too long to sit beside the title drops under it and wraps; the title is never squeezed.</p>
            </Card>
            <Card>
              <CardTitle hint="Weekday morning batch, Data Analytics" action={{ href: "/dev/kit#cards", label: "See all" }}>
                Next live class
              </CardTitle>
              <p className="text-body text-muted">The same with an action: it stays whole at the end of the hint.</p>
            </Card>
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="Enrolled students" value={formatCount(13)} hint="13 joined this week" />
            <Stat label="Collected this month" value={formatMoney(48_621_64)} hint="Including GST, 6 paid orders" />
            <Stat label="Seats filled" value={formatPercent(0.23)} hint="Across your open batches" />
            <Stat label="Refunds" value={formatMoney(-1_200_00)} />
          </div>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <Card>
              <CardTitle hint="12 of 15 left">Seat map</CardTitle>
              <SeatMap limit={15} taken={3} held={1} />
              <div className="mt-4">
                <SeatMap limit={120} taken={70} held={6} />
              </div>
            </Card>
            <Card>
              <CardTitle>Avatars</CardTitle>
              <div className="flex flex-wrap items-center gap-3">
                {["Asha Admin", "Farah Faculty", "Hema Head", "Kabir Mehta", "Riya Sharma", "Vikram Visiting", "Zara Zinny"].map((n) => (
                  <span key={n} className="flex items-center gap-2 text-body">
                    <Avatar name={n} size={32} />
                    <span className="hidden sm:inline">{n}</span>
                  </span>
                ))}
              </div>
            </Card>
          </div>
        </Section>

        <Section id="tabs" title="Tabs" description="Underlined, with counts in a small pill. Up to seven; the rest go under More. On a phone they scroll sideways, with the open tab in view and a fade where more are hidden. Pills are for filters on a list.">
          <Card>
            <Tabs
              active="batches"
              tabs={[
                { key: "curriculum", label: "Curriculum", href: "/dev/kit#tabs" },
                { key: "batches", label: "Batches", href: "/dev/kit#tabs", count: 3 },
                { key: "live", label: "Live classes", href: "/dev/kit#tabs" },
                { key: "tests", label: "Tests", href: "/dev/kit#tabs", count: 12 },
              ]}
            />
            <Tabs
              active="settings"
              tabs={["Curriculum", "Batches", "Marketplace", "Live classes", "Assignments", "Polls", "Tests", "Certificates", "Fees", "Settings"].map((l) => ({
                key: l.toLowerCase(),
                label: l,
                href: "/dev/kit#tabs",
                count: l === "Batches" ? 3 : undefined,
              }))}
            />
            <h3 className="mb-3 text-meta font-medium text-muted">Pills, for filters</h3>
            <Tabs
              variant="pills"
              label="Filter reviews by status"
              active="pending"
              tabs={[
                { key: "pending", label: "Waiting", href: "/dev/kit#tabs", count: 4 },
                { key: "approved", label: "Approved", href: "/dev/kit#tabs", count: 18 },
                { key: "hidden", label: "Hidden", href: "/dev/kit#tabs", count: 0 },
              ]}
            />
          </Card>
        </Section>

        <Section id="tables" title="Tables" description="A 40 px head on the sunken band, then 48 px rows with their content centred. Numbers on the right, in tabular figures.">
          <Table head={["Course", "Department", "Students", { label: "Price", align: "right" }, "Status", <span key="a" className="sr-only">Actions</span>]}>
            {[
              { name: "Data Analytics", dept: "Computer Science", students: 13, price: 12_000_00, status: "live" as const, batches: "3 batches" },
              { name: "Machine Learning Foundations", dept: "Computer Science", students: 8, price: 18_500_00, status: "in_review" as const, batches: "1 batch" },
              { name: "Python Basics", dept: "Computer Science", students: 1_204, price: 0, status: "paused" as const, batches: "2 batches" },
              { name: "Digital Marketing", dept: "Commerce", students: 4, price: 9_999_50, status: "taken_down" as const, batches: "1 batch" },
            ].map((r) => {
              const s = statusTone("listing", r.status);
              return (
                <tr key={r.name} className="transition-colors duration-150 hover:bg-canvas">
                  <Td>
                    <span className="block font-medium text-ink">{r.name}</span>
                    <span className="block text-meta text-muted">{r.batches}</span>
                  </Td>
                  <Td className="text-muted">{r.dept}</Td>
                  <Td align="right">{formatCount(r.students)}</Td>
                  <Td align="right">{r.price ? formatMoney(r.price) : "Free"}</Td>
                  <Td>
                    <Badge tone={s.tone}>{s.word}</Badge>
                  </Td>
                  <Td align="right">
                    <ActionLink href="/dev/kit#tables">Edit</ActionLink>
                  </Td>
                </tr>
              );
            })}
          </Table>
        </Section>

        <Section id="empty" title="Empty states" description="A 24 px icon in a sunken circle, the title, at most two lines and one button. A card of its own on the canvas; plain inside a card.">
          <div className="grid gap-4 lg:grid-cols-2">
            <Empty title="No batches yet">
              A batch is a group of students with class days and times.
              <div className="mt-4">
                <ButtonLink href="/dev/kit#empty" size="sm">
                  New batch
                </ButtonLink>
              </div>
            </Empty>
            <Card>
              <CardTitle>Needs you</CardTitle>
              <Empty title="Nothing needs you right now" />
            </Card>
          </div>
        </Section>

        <Section id="fields" title="Fields" description="40 px, a border you can see, white. Focus: a brand border and a soft brand ring. Errors say what went wrong and how to fix it.">
          <Card>
            <Fields />
          </Card>
          <h3 className="mt-6 mb-3 text-lead font-medium">Messages after a form</h3>
          <Card>
            <FormResults />
          </Card>
          <h3 className="mt-6 mb-3 text-lead font-medium">Search and date range</h3>
          <Card className="space-y-6">
            <Search />
            <Range active={{ key: range.key, from: range.from, to: range.to }} today={today} />
          </Card>
        </Section>

        <Section id="formats" title="Numbers, dates and times" description="From src/components/format.ts, in the institute's time zone. Examples are worked out for 5 Dec 2026, 10:30 am in India.">
          <Table head={["Function", "Value", { label: "Shows", align: "right" }]}>
            {(
              [
                ["formatMoney", "123456700 paise", formatMoney(1_234_567_00)],
                ["formatMoney, paise", "4862164 paise", formatMoney(48_621_64, { paise: true })],
                ["formatMoney, negative", "-120000 paise", formatMoney(-1_200_00)],
                ["formatCount", "1234567", formatCount(1_234_567)],
                ["formatPercent", "0.82 and 0.082", `${formatPercent(0.82)} and ${formatPercent(0.082)}`],
                ["formatDate", "2026-12-07", formatDate("2026-12-07")],
                ["formatDate, this year", "2026-12-07", formatDate("2026-12-07", { year: "auto", now })],
                ["formatDate, long", "2026-12-05", formatDate("2026-12-05", { style: "long" })],
                ["formatTime", "09:00 and 09:30", `${formatTime("09:00")} and ${formatTime("09:30")}`],
                ["formatRange", "09:00 to 11:00", formatRange("09:00", "11:00")],
                ["formatRange, across noon", "11:00 to 13:00", formatRange("11:00", "13:00")],
                ["formatRelative", "2 hours earlier", formatRelative(new Date(now.getTime() - 2 * 3_600_000), { now })],
                ["formatRelative, older", "3 days earlier", formatRelative(new Date(now.getTime() - 3 * 86_400_000), { now })],
                ["formatDateTime", "the same moment", formatDateTime(now)],
              ] as const
            ).map(([fn, input, shown]) => (
              <tr key={fn}>
                <Td>
                  <code className="font-mono text-meta">{fn}</code>
                </Td>
                <Td className="text-muted">{input}</Td>
                <Td align="right" className="font-medium">
                  {shown}
                </Td>
              </tr>
            ))}
          </Table>
        </Section>

        <Section id="icons" title="Action icons" description="One stroke style, 16 px. Buttons pick their icon from the label's first word.">
          <Card>
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-6 lg:grid-cols-11">
              {ICONS.map((n) => (
                <div key={n} className="flex flex-col items-center gap-1.5 rounded-chip py-2 text-ink">
                  <ActionIcon name={n} className="size-5" />
                  <span className="text-caption text-muted">{n}</span>
                </div>
              ))}
            </div>
            <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
              {VERBS.map((v) => (
                <span key={v} className={buttonClass("secondary", "sm")}>
                  <ButtonLabel>{v}</ButtonLabel>
                </span>
              ))}
            </div>
          </Card>
        </Section>

        <Section id="header" title="Page header" description="The title row centres its actions. Crumbs above, facts below, tabs last.">
          <Card>
            <PageHeader
              crumbs={[{ label: "Live classes", href: "/dev/kit#header" }, { label: "Batches", href: "/dev/kit#header" }, { label: "Data Analytics" }]}
              title="Weekday morning"
              status={<Badge tone="brand">Running</Badge>}
              facts={["Mon to Fri, 9–11 am", "Farah Faculty", "12 of 15 seats", `Ends ${formatDate("2027-02-28")}`]}
              actions={
                <>
                  <ButtonLink href="/dev/kit#header" variant="secondary" icon="edit">
                    Edit batch
                  </ButtonLink>
                  <ButtonLink href="/dev/kit#header" icon="add">
                    Add a student
                  </ButtonLink>
                </>
              }
              about="Seats count active enrolments; a seat held while someone pays shows in gold on the seat map."
              tabs={
                <Tabs
                  active="students"
                  tabs={[
                    { key: "students", label: "Students", href: "/dev/kit#header", count: 12 },
                    { key: "timetable", label: "Timetable", href: "/dev/kit#header" },
                    { key: "attendance", label: "Attendance", href: "/dev/kit#header" },
                  ]}
                />
              }
            />
            <p className="text-body text-muted">The page header with every optional part.</p>
          </Card>
        </Section>

        <Section id="sections" title="Sections and facts" description="A section is a borderless heading with an optional description and an action on the right. KeyValue shows facts: stacked for read views, inline for side panels." action={{ href: "/dev/kit#sections", label: "Edit batch" }}>
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
            <Card>
              <CardTitle>Batch details</CardTitle>
              <KeyValue
                columns={3}
                items={[
                  { label: "Course", value: "Data Analytics" },
                  { label: "Teacher", value: "Farah Faculty", hint: "Permanent faculty" },
                  { label: "Days", value: "Mon to Fri, 9–11 am" },
                  { label: "Fee", value: formatMoney(12_000_00) },
                  { label: "Starts", value: formatDate("2026-12-07") },
                  { label: "Room", value: "" },
                ]}
              />
            </Card>
            <Card>
              <CardTitle>Facts and actions</CardTitle>
              <KeyValue
                layout="inline"
                items={[
                  { label: "Status", value: <Badge tone="brand">Running</Badge> },
                  { label: "Seats", value: "12 of 15" },
                  { label: "Collected", value: formatMoney(1_44_000_00) },
                  { label: "Certificate", value: null },
                ]}
              />
            </Card>
          </div>
        </Section>

        <Section id="stat-strip" title="Stat strip" description="One card, 2 to 5 figures divided by hairlines, each at least 160 px. The change is brand when better, danger when worse, muted where direction doesn't matter. Hover or focus a label for its definition.">
          <div className="grid gap-4">
            <StatStrip
              label="This month"
              items={[
                { label: "Students enrolled", value: formatCount(1_284), change: { text: "12% on last month", direction: "up", better: "up" }, definition: "People with at least one active enrolment." },
                { label: "Collected", value: formatMoney(48_621_64), change: { text: "₹3,200 less than last month", direction: "down", better: "up" }, definition: "Money received, including GST, before refunds." },
                { label: "Refunds", value: formatMoney(1_200_00), change: { text: "2 fewer than last month", direction: "down", better: "down" }, definition: "Money sent back." },
                { label: "Classes held", value: formatCount(312), change: { text: "Same as last month", direction: "flat" }, href: "/dev/kit#stat-strip" },
              ]}
            />
            <div className="max-w-xl">
              <StatStrip
                items={[
                  { label: "Seats filled", value: formatPercent(0.82) },
                  { label: "Asked for a seat", value: formatCount(4), href: "/dev/kit#stat-strip" },
                ]}
              />
            </div>
          </div>
        </Section>

        <Section id="timeline" title="Timeline" description="Who did what and when, newest first; relative times within a day, with the full date in a tooltip; before and after where something changed.">
          <Card>
            <Timeline entries={HISTORY} now={NOW} />
          </Card>
        </Section>

        <Section id="meters" title="Meters" description="Use against a cap: 6 px in brand, warn from 90%, danger above 100%. Figures in tabular numbers.">
          <Card>
            <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
              <Meter label="Students" value={64} max={120} />
              <Meter label="Staff" value={23} max={25} />
              <Meter label="Seats" value={18} max={13} />
              <Meter label="Storage" value={0} max={50} unit="GB" />
            </div>
            <div className="mt-4 border-t border-line pt-4 text-body">
              No cap: <Meter label="Students" value={412} max={null} unit="students" />
            </div>
          </Card>
        </Section>

        <Section id="segmented" title="Segmented" description="A 32 px track on sunken; the chosen item raised on surface. In place, or through the address.">
          <Card>
            <KitSegmented />
          </Card>
        </Section>

        <Section id="banners" title="Banners" description="A note inside a page: an icon, body text, small actions on the right, and optionally a close button.">
          <div className="grid gap-3">
            <Banner tone="info" title="In review.">
              Zinny is reviewing your application. It usually takes a day.
            </Banner>
            <Banner tone="brand" dismissible>
              Payment recorded. Receipt R-0042 is ready.
            </Banner>
            <Banner tone="warn" title="Your licence ends on 25 Dec 2026." actions={<ActionLink href="/dev/kit#banners">Renew licence</ActionLink>}>
              Renew it so students keep their access.
            </Banner>
            <Banner tone="danger" actions={<ActionLink href="/dev/kit#banners">Retry</ActionLink>}>
              This part couldn&apos;t load. Error code ZN-5021.
            </Banner>
            <Banner tone="gold" title="Live now.">
              Data Analytics, Weekend: 3 students have joined.
            </Banner>
            <Banner tone="neutral" dismissible>
              Only Accounts and fees and Institute Admins can send refunds.
            </Banner>
          </div>
        </Section>

        <Section id="attention" title="Attention rows" description="A Needs you list: 56 px rows starting with the count, a dot in the row's tone, one action. Gold only for the single most urgent row.">
          <Card>
            <CardTitle hint="5 items">Needs you</CardTitle>
            <AttentionList label="Needs you">
              <AttentionRow tone="gold" icon={<ActionIcon name="play" />} title="1 class is live without a teacher" detail="Data Analytics, Weekend · started 6 min ago" action={{ href: "/dev/kit#attention", label: "Join class" }} />
              <AttentionRow tone="danger" icon={<ActionIcon name="money" />} title="2 refunds failed" detail="Razorpay said the card was closed" action={{ href: "/dev/kit#attention", label: "Retry" }} />
              <AttentionRow tone="warn" icon={<ActionIcon name="place" />} title="4 students paid and have no seat" detail="Python Basics and Spoken English" action={{ href: "/dev/kit#attention", label: "Place students" }} />
              <AttentionRow tone="info" icon={<Avatar name="Sunrise Academy" size={32} />} title="1 seller waits for a decision" detail="Sunrise Academy applied 2 days ago" href="/dev/kit#attention" action={{ href: "/dev/kit#attention", label: "Review" }} />
              <AttentionRow tone="brand" icon={<ActionIcon name="check" />} title="12 registers taken today" detail="All classes that ended" />
            </AttentionList>
          </Card>
        </Section>

        <Section
          id="data-table"
          title="Data table"
          description="Filters, search, sort and pages live in the address and apply at once; rows glide to their places. Tick rows for the bulk bar; open a row and it grows into its page. Narrow the window: priority 3 columns go below 840 px of table, priority 2 below 640, and rows stack below 768 px of screen."
        >
          <KitList />
          <h3 className="mt-8 mb-3 text-lead font-medium">Compact, for monitors</h3>
          <KitCompactTable />
          <h3 className="mt-8 mb-3 text-lead font-medium">Loading and empty</h3>
          <KitTableStates />
        </Section>

        <Section id="sheets" title="Sheets" description="From the right: 440, 560 or 720 px, 8 px from the edges, full screen on phones. In the address: Back closes it, a refresh keeps it, a link shares it. It grows from its button; Escape closes it, asking first if a field changed.">
          <Card>
            <KitSheetButtons />
          </Card>
        </Section>

        <Section id="dialogs" title="Dialogs" description="For confirmations only: 440 px. A destructive one names the thing and what happens; the most severe ask for the web address, or delete and the name. Solid red only here.">
          <Card>
            <KitDialogs />
          </Card>
        </Section>

        <Section id="menus" title="Menus" description="220 to 320 px, 36 px items with 16 px icons, destructive items last after a divider. Arrow keys, Home, End, type a letter to jump, Escape to close.">
          <Card>
            <KitMenus />
          </Card>
        </Section>

        <Section id="toasts" title="Toasts" description="Successes only: 360 px at the bottom right for 5 s, paused while the pointer or focus is on it, with Undo where it can be undone.">
          <Card>
            <KitToasts />
          </Card>
        </Section>

        <Section id="palette" title="Command palette" description="640 px, 15% from the top. Ctrl K or Cmd K anywhere on this page; type to filter; arrow keys and Enter; the last things opened come first.">
          <Card>
            <KitPalette />
          </Card>
        </Section>

        <Section id="charts" title="Charts" description="240 px (160 small). Bars in brand at 85% with a 4 px top, now in gold, the previous period dashed. Hover, or focus and use the arrow keys; every chart can show its table.">
          <KitCharts />
        </Section>

        <Section id="motion" title="Motion" description="Filtered or reordered lists move their items to their new places; arriving and leaving items scale from 0.98 and fade, in 200 ms. With reduced motion, only opacity changes.">
          <KitMoveList />
        </Section>
      </div>
    </div>
  );
}
