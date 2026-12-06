import { notFound } from "next/navigation";
import { ActionLink, Card, Notice, Tabs, cx } from "@/components/ui";
import type { StudentTabProps } from "@/contracts/module";
import { searchCertificates } from "@/modules/certificates/service";
import { studentWaiting } from "@/modules/connect/arrivals";
import { recentClasses } from "@/modules/live-classes/students";
import { studentInvoices } from "@/modules/payments/fees";
import { can, reach } from "@/server/authz/engine";
import { adminStudentTabs } from "@/server/registry";
import { hrefs } from "@/server/site/context";
import { spaceContext } from "@/server/context";
import {
  getStudentPage,
  studentJourney,
  type StudentPage as PageData,
} from "@/server/core";
import { ForbiddenError, NotFoundError } from "@/server/errors";
import { addDays, todayIn } from "@/server/lib/dates";
import { listDepartments } from "@/server/services/departments";
import { batchMoveChoices } from "@/server/services/enrolment";
import { SOURCE_LINE, rupees, showPhone } from "../parts";
import { StudentMorph } from "../student-motion";
import { ActionsRow } from "./actions-row";
import { Journey, shortDay } from "./journey";

export const metadata = { title: "Student" };


async function load(
  actor: Parameters<typeof getStudentPage>[0],
  id: string,
  also: { entity: string; ids: string[] }[],
): Promise<PageData | null> {
  try {
    return await getStudentPage(actor, id, { also });
  } catch (e) {
    if (e instanceof NotFoundError) return null;
    throw e;
  }
}

/** "Today", "Yesterday", or the day. */
function dayWord(at: Date, timezone: string, today: string) {
  const day = todayIn(timezone, at);
  return day === today
    ? "Today"
    : day === addDays(today, -1)
      ? "Yesterday"
      : shortDay(day, today);
}

/** What a website sent beside the fields Zinny knows: "heard from: Instagram; board: CBSE". */
function extraLine(extra: Record<string, unknown>) {
  return Object.entries(extra)
    .filter(([, v]) => v !== null && v !== "" && typeof v !== "object")
    .map(([k, v]) => `${k.replace(/[_-]+/g, " ").trim()}: ${String(v)}`)
    .join("; ");
}

/** What the page says after an action that takes its own form away. */
const DONE: Record<string, string> = {
  removed: "Removed from the batch. The seat is free, and the reason is kept under What has happened.",
  back: "They are back, and can open the portal again.",
};

/** One student: their card, where they are on the way, their details, classes, fees and what has happened. */
export default async function StudentPage({
  params,
  searchParams,
}: {
  params: Promise<{ uni: string; id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { uni, id } = await params;
  const sp = await searchParams;
  const done = DONE[typeof sp.done === "string" ? sp.done : ""];
  const { actor, university } = await spaceContext(uni);
  const links = await hrefs(uni);
  const base = links.app("/admin");

  const first = await load(actor, id, []);
  if (!first) notFound();
  const userId = first.record.userId;
  const waits = await studentWaiting(actor, first.record.id);
  const seesCertificates = reach(actor, "cert.view", university.id);
  const certificates =
    seesCertificates.all ||
    seesCertificates.departmentIds.size > 0 ||
    seesCertificates.batchIds.size > 0
      ? (
          await searchCertificates(actor, { userId, limit: 20 }).catch((e) => {
            // Not allowed is simply "none to show"; anything else is a real fault.
            if (e instanceof ForbiddenError) return { rows: [] };
            throw e;
          })
        ).rows
      : [];
  // A certificate's and a held payment's own entries are told with the rest: the page knows their ids, core doesn't.
  const also = [
    { entity: "certificate", ids: certificates.map((c) => c.id) },
    {
      entity: "conn_order",
      ids: waits.flatMap((w) => (w.heldId ? [w.heldId] : [])),
    },
  ].filter((a) => a.ids.length > 0);
  const page = also.length ? ((await load(actor, id, also)) ?? first) : first;
  const { record: s, timezone } = page;

  const [dotsOf, raised, depts] = await Promise.all([
    recentClasses(actor, [userId], 24),
    studentInvoices(actor, userId),
    listDepartments(actor),
  ]);
  const dots = dotsOf.get(userId) ?? [];

  const today = todayIn(timezone);
  const nowTime = new Date()
    .toLocaleTimeString("en-GB", { timeZone: timezone, hour12: false })
    .slice(0, 5);
  const valid = certificates
    .filter((c) => c.status !== "revoked")
    .sort((a, b) => a.issuedOn.localeCompare(b.issuedOn));
  // Paid on the website for a course that matches nothing yet: no order in Orders, but a payment all the same.
  const heldPayments = waits.filter((w) => !w.recorded);
  // A raised invoice marked paid is a payment too. Its day is known, not its hour: noon in India stands for it.
  const otherPayments = [
    ...heldPayments.map((w) => ({ at: w.paidAt, paise: w.totalPaise })),
    ...raised
      .filter((i) => i.status === "paid" && i.paidOn)
      .map((i) => ({
        at: new Date(`${i.paidOn}T06:30:00Z`),
        paise: i.totalPaise,
      })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());
  const steps = studentJourney(page, {
    date: today,
    time: nowTime,
    certificateOn: valid[0]?.issuedOn ?? null,
    attendedOn: dots.find((d) => d.status !== "absent")?.date ?? null,
    alsoPaid: otherPayments[0] ?? null,
  });
  const current = page.seats.filter(
    (x) => x.status === "active" && !x.recorded,
  );
  const waiting = waits.length > 0;

  // What the people page could already do for a student stays here: departments, a parent, alumni.
  const admits = reach(actor, "user.admit", university.id);
  const admitDepts = depts.filter(
    (d) => admits.all || admits.departmentIds.has(d.id),
  );
  const canGraduate =
    can(actor, "user.graduate", { universityId: university.id }) &&
    s.status === "active";
  const canLinkParent =
    can(actor, "user.link_parent", { universityId: university.id }) &&
    s.status !== "left";
  // The people who admit students of one of this student's departments may edit, send a link, sign out, mark as left.
  const manages = can(actor, "user.admit", { universityId: university.id, departmentIds: page.departments.map((d) => d.id) });
  const moves = await batchMoveChoices(actor, userId);
  // Arrivals is for the people who place students.
  const places = admits.all || admits.departmentIds.size > 0;
  const initials = s.displayName
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  const extra = extraLine(s.extra ?? {});
  const detail: [string, string | null][] = [
    ["Mobile", s.contactPhone ? showPhone(s.contactPhone) : null],
    ["Email", s.contactEmail],
    [
      "Guardian",
      [s.guardianName, s.guardianPhone ? showPhone(s.guardianPhone) : null]
        .filter(Boolean)
        .join(" · ") || null,
    ],
    ["School", s.school],
    ["City", s.city],
    ...(s.sourceRef
      ? ([["Website ID", s.sourceRef]] as [string, string][])
      : []),
  ];

  // Tabs (admin redesign 4.5): Overview first and Activity last (core), the modules' between them
  // through adminStudentTabs, each shown when the viewer may see it for this student.
  const target = {
    universityId: university.id,
    departmentIds: [...new Set([...page.departments.map((d) => d.id), ...page.seats.map((x) => x.departmentId)])],
    batchIds: [...new Set(page.seats.map((x) => x.batchId))],
  };
  const moduleTabs = adminStudentTabs(actor, target);
  const tabs = [{ key: "overview", label: "Overview" }, ...moduleTabs.map((t) => ({ key: t.key, label: t.label })), { key: "activity", label: "Activity" }];
  const asked = typeof sp.tab === "string" ? sp.tab : "";
  const active = tabs.some((t) => t.key === asked) ? asked : "overview";
  const moduleTab = moduleTabs.find((t) => t.key === active);
  const here = `${base}/users/students/${id}`;
  const tabProps: StudentTabProps = { uni, href: links.app, actor, university, student: s, target, searchParams: sp };

  return (
    <>
      <StudentMorph studentId={s.id}>
        <section className="student-card rounded-board bg-brand-deep px-6 py-8 text-canvas sm:px-10 sm:py-9">
          <div className="flex flex-col gap-x-6 gap-y-4 sm:flex-row sm:items-center">
            <span
              aria-hidden
              className="flex size-[104px] shrink-0 items-center justify-center rounded-full bg-brand text-display font-semibold ring-2 ring-canvas/25"
            >
              {initials}
            </span>
            <div className="min-w-0">
              <p className="tabular text-body tracking-[0.18em] text-canvas/70">
                {s.studentNo.split("/").join(" / ")}
              </p>
              <h1 className="mt-1 text-display font-semibold leading-tight">
                {s.displayName}
              </h1>
              <div className="mt-3 flex flex-wrap gap-2 text-body">
                {[
                  ...(s.status === "left"
                    ? ["Has left"]
                    : s.status === "alumni"
                      ? ["Alumni"]
                      : []),
                  SOURCE_LINE[s.source],
                  ...current.map((b) => `${b.courseTitle}, ${b.batchName}`),
                  ...page.departments.map((d) => d.name),
                ].map((text) => (
                  <span
                    key={text}
                    className="rounded-full bg-canvas/12 px-3.5 py-1"
                  >
                    {text}
                  </span>
                ))}
                {waiting && (
                  <span className="rounded-full bg-warn-soft px-3.5 py-1 font-medium text-warn">
                    Waiting for a seat
                  </span>
                )}
              </div>
            </div>
          </div>
          <Journey steps={steps} source={s.source} today={today} />
        </section>
      </StudentMorph>

      {done && (
        <div className="mt-5">
          <Notice>{done}</Notice>
        </div>
      )}
      {s.status === "left" && (
        <p className="mt-5 rounded-2xl bg-canvas px-4 py-3 text-body text-muted ring-1 ring-line">
          {page.erased
            ? `This person's details were erased at their request. The record and its student ID are kept because invoices point to them. They can't be brought back; add them as a new student if they join again.`
            : `${s.displayName} has left. They can't open ${university.name}'s portal; every record is kept. Bring them back to let them in again.`}
        </p>
      )}
      <ActionsRow
        uni={uni}
        base={base}
        institute={university.name}
        student={s}
        departments={page.departments}
        admitDepts={admitDepts}
        moves={moves}
        manages={manages}
        canGraduate={canGraduate}
        canLinkParent={canLinkParent}
        showArrivals={waiting && places}
        erased={page.erased}
      />

      <div className="mt-6">
        <Tabs label="About this student" active={active} tabs={tabs.map((t) => ({ key: t.key, label: t.label, href: `${here}?tab=${t.key}` }))} />
      </div>

      {active === "overview" && (
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <Card>
            <h2 className="text-heading font-semibold">Details</h2>
            <dl className="mt-4 grid grid-cols-[110px_minmax(0,1fr)] gap-x-4 gap-y-3 text-body">
              {detail.map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-muted">{label}</dt>
                  <dd className={cx("min-w-0 break-words", !value && "text-muted")}>{value ?? "Not given"}</dd>
                </div>
              ))}
            </dl>
            {extra && (
              <p className="mt-5 border-t border-line pt-4 text-body text-muted">
                {s.source === "website" ? "Your website also sent" : "Also noted"}: {extra}.
              </p>
            )}
          </Card>
          <div className="grid gap-5">
            <Card>
              <h2 className="text-heading font-semibold">Now</h2>
              <ul className="mt-3 space-y-2 text-body">
                {current.length === 0 ? <li className="text-muted">Not in a batch right now.</li> : current.map((b) => <li key={b.enrolmentId}>{`${b.courseTitle}, ${b.batchName}`}</li>)}
                {dots.length > 0 && <li className="text-muted">{`${dots.filter((d) => d.status !== "absent").length} of the last ${dots.length} classes attended`}</li>}
                {valid.length > 0 && <li className="text-muted">{`${valid.length} ${valid.length === 1 ? "certificate" : "certificates"}`}</li>}
                {heldPayments.map((w, i) => (
                  <li key={`held-${i}`} className="text-muted">
                    {`${rupees(w.totalPaise ?? 0)} paid on your website ${dayWord(w.paidAt, timezone, today).toLowerCase()} for ${w.courseName}, not matched to a course in Zinny yet`}
                  </li>
                ))}
              </ul>
            </Card>
            {page.seats.some((x) => x.status !== "active") && (
              <Card>
                <h2 className="text-heading font-semibold">Earlier batches</h2>
                <ul className="mt-3 space-y-2 text-body">
                  {page.seats
                    .filter((x) => x.status !== "active")
                    .map((x) => (
                      <li key={x.enrolmentId} className="flex flex-wrap items-center justify-between gap-2">
                        <span>
                          {x.courseTitle}, {x.batchName}{" "}
                          <span className="text-muted">
                            · {x.status === "completed" ? "finished" : "ended"}
                            {x.note ? `: ${x.note}` : ""}
                          </span>
                        </span>
                        <ActionLink href={`${base}/products/batches/${x.batchId}`}>Open batch</ActionLink>
                      </li>
                    ))}
                </ul>
              </Card>
            )}
          </div>
        </div>
      )}

      {moduleTab && <section aria-label={moduleTab.label}>{await moduleTab.component(tabProps)}</section>}

      {active === "activity" && (
        <Card>
          <h2 className="text-heading font-semibold">What has happened</h2>
          {page.happened.length === 0 ? (
            <p className="mt-3 text-body text-muted">Nothing has been recorded yet.</p>
          ) : (
            <ol className="mt-3 divide-y divide-line">
              {page.happened.map((h) => (
                <li key={h.id} className="grid grid-cols-[84px_minmax(0,1fr)] gap-x-4 py-3.5 text-body">
                  <time dateTime={h.at.toISOString()} className="text-body text-muted">
                    {dayWord(h.at, timezone, today)}
                  </time>
                  <span>{h.text}</span>
                </li>
              ))}
            </ol>
          )}
          {page.moreHappened && <p className="mt-3 text-meta text-muted">These are the latest entries. Earlier ones are kept in the audit log.</p>}
        </Card>
      )}
    </>
  );
}
