import { notFound } from "next/navigation";
import { ActionForm, SubmitButton } from "@/components/forms";
import { ActionAnchor, ActionLink, Card, Input, cx } from "@/components/ui";
import { searchCertificates } from "@/modules/certificates/service";
import { studentWaiting } from "@/modules/connect/arrivals";
import { recentClasses, type ClassDot } from "@/modules/live-classes/students";
import { studentFeeStates, studentInvoices } from "@/modules/payments/fees";
import { can, reach } from "@/server/authz/engine";
import { spaceContext } from "@/server/context";
import {
  getStudentPage,
  studentJourney,
  type StudentPage as PageData,
} from "@/server/core";
import { ForbiddenError, NotFoundError } from "@/server/errors";
import { addDays, formatDate, todayIn } from "@/server/lib/dates";
import { listDepartments } from "@/server/services/departments";
import {
  graduateAction,
  linkParentAction,
  studentDepartmentsAction,
} from "../../../actions";
import { ClassDots, Pill, SOURCE_LINE, rupees, showPhone } from "../parts";
import { StudentMorph, Unfold } from "../student-motion";
import { Journey, shortDay } from "./journey";

export const metadata = { title: "Student" };

const CHANNEL = {
  website: "on your website",
  portal: "in Zinny",
  desk: "at the desk",
  marketplace: "on the marketplace",
} as const;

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

/** One or two lines about lates and absences: "One late on 14 Nov. One absent on 24 Nov." */
function attendanceLine(dots: ClassDot[], today: string) {
  if (dots.length === 0) return "No classes yet.";
  const about = (status: "late" | "absent") => {
    const hits = dots.filter((d) => d.status === status);
    if (hits.length === 0) return "";
    const last = shortDay(hits[hits.length - 1].date, today);
    return hits.length === 1
      ? `One ${status} on ${last}.`
      : `${hits.length} ${status}, the last on ${last}.`;
  };
  return (
    [about("late"), about("absent")].filter(Boolean).join(" ") ||
    "Present at every class."
  );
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

/** One student: their card, where they are on the way, their details, classes, fees and what has happened. */
export default async function StudentPage({
  params,
}: {
  params: Promise<{ uni: string; id: string }>;
}) {
  const { uni, id } = await params;
  const { actor, university } = await spaceContext(uni);
  const base = `/${uni}/admin`;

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
  const { record: s, timezone, seesMoney } = page;

  const seesAttendance = reach(actor, "attendance.view", university.id);
  const showAttendance =
    seesAttendance.all ||
    seesAttendance.departmentIds.size > 0 ||
    seesAttendance.batchIds.size > 0;
  const [dotsOf, fee, raised, depts] = await Promise.all([
    recentClasses(actor, [userId], 24),
    studentFeeStates(actor, [userId]),
    studentInvoices(actor, userId),
    listDepartments(actor),
  ]);
  const dots = dotsOf.get(userId) ?? [];
  const due = fee.get(userId)?.duePaise ?? 0;
  const paidAnything = (fee.get(userId)?.paidPaise ?? 0) > 0;

  const today = todayIn(timezone);
  const nowTime = new Date()
    .toLocaleTimeString("en-GB", { timeZone: timezone, hour12: false })
    .slice(0, 5);
  const valid = certificates
    .filter((c) => c.status !== "revoked")
    .sort((a, b) => a.issuedOn.localeCompare(b.issuedOn));
  // Paid on the website for a course that matches nothing yet: no order in Sales, but a payment all the same.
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

  return (
    <>
      <StudentMorph studentId={s.id}>
        <section className="student-card rounded-[28px] bg-brand-deep px-6 py-8 text-canvas sm:px-10 sm:py-9">
          <div className="flex flex-col gap-x-6 gap-y-4 sm:flex-row sm:items-center">
            <span
              aria-hidden
              className="flex size-[104px] shrink-0 items-center justify-center rounded-full bg-brand text-[30px] font-semibold ring-2 ring-gold"
            >
              {initials}
            </span>
            <div className="min-w-0">
              <p className="tabular text-[14px] tracking-[0.18em] text-canvas/70">
                {s.studentNo.split("/").join(" / ")}
              </p>
              <h1 className="mt-1 text-[34px] font-semibold leading-tight">
                {s.displayName}
              </h1>
              <div className="mt-3 flex flex-wrap gap-2 text-[14px]">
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
                  <span className="rounded-full bg-gold px-3.5 py-1 font-medium text-ink">
                    Waiting for a seat
                  </span>
                )}
              </div>
            </div>
          </div>
          <Journey steps={steps} source={s.source} today={today} />
        </section>
      </StudentMorph>

      <div className="mt-5 flex flex-wrap items-center gap-x-2 gap-y-2">
        {waiting && places && (
          <ActionLink href={`${base}/arrivals`}>Open Arrivals</ActionLink>
        )}
        {admitDepts.length > 0 && (
          <Unfold
            label="Change departments"
            icon="edit"
            panelClassName="order-last"
          >
            <Card className="mt-2 max-w-md">
              <ActionForm
                action={studentDepartmentsAction}
                className="space-y-2.5"
              >
                <input type="hidden" name="uni" value={uni} />
                <input type="hidden" name="userId" value={userId} />
                <p className="text-[13.5px] text-muted">
                  A student sees the courses of their departments.
                </p>
                {admitDepts.map((d) => (
                  <label
                    key={d.id}
                    className="flex items-center gap-2 text-[14.5px]"
                  >
                    <input
                      type="checkbox"
                      name="studentDepartmentId"
                      value={d.id}
                      defaultChecked={page.departments.some(
                        (x) => x.id === d.id,
                      )}
                      className="h-4 w-4 accent-brand"
                    />
                    {d.name}
                  </label>
                ))}
                {/* Departments this viewer can't change stay as they are. */}
                {page.departments
                  .filter((x) => !admitDepts.some((d) => d.id === x.id))
                  .map((x) => (
                    <input
                      key={x.id}
                      type="hidden"
                      name="studentDepartmentId"
                      value={x.id}
                    />
                  ))}
                <SubmitButton size="sm" variant="secondary">
                  Save departments
                </SubmitButton>
              </ActionForm>
            </Card>
          </Unfold>
        )}
        {canLinkParent && (
          <Unfold label="Link a parent" icon="add" panelClassName="order-last">
            <Card className="mt-2 max-w-md">
              <ActionForm action={linkParentAction} className="space-y-2.5">
                <input type="hidden" name="uni" value={uni} />
                <input type="hidden" name="userId" value={userId} />
                <p className="text-[13.5px] text-muted">
                  A parent gets a read-only view of this student.
                </p>
                <Input
                  name="parentName"
                  placeholder="Parent's name"
                  aria-label="Parent's name"
                  required
                />
                <Input
                  name="parentEmail"
                  type="email"
                  placeholder="Parent's email"
                  aria-label="Parent's email"
                  required
                />
                <SubmitButton size="sm" variant="secondary">
                  Link parent
                </SubmitButton>
              </ActionForm>
            </Card>
          </Unfold>
        )}
        {canGraduate && (
          <ActionForm
            action={graduateAction}
            confirm={`Move ${s.displayName} to alumni? Program courses will be removed; certificates stay.`}
          >
            <input type="hidden" name="uni" value={uni} />
            <input type="hidden" name="userId" value={userId} />
            <SubmitButton size="sm" variant="quiet" icon="forward">
              Graduate to alumni
            </SubmitButton>
          </ActionForm>
        )}
      </div>

      <div className="mt-5 grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card>
          <h2 className="text-[19px] font-semibold">Details</h2>
          <dl className="mt-4 grid grid-cols-[110px_minmax(0,1fr)] gap-x-4 gap-y-3 text-[15px]">
            {detail.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-muted">{label}</dt>
                <dd
                  className={cx("min-w-0 break-words", !value && "text-muted")}
                >
                  {value ?? "Not given"}
                </dd>
              </div>
            ))}
          </dl>
          {extra && (
            <p className="mt-5 border-t border-line pt-4 text-[14.5px] text-muted">
              {s.source === "website" ? "Your website also sent" : "Also noted"}
              : {extra}.
            </p>
          )}
        </Card>

        <div className="grid gap-5">
          {showAttendance && (
            <Card>
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="text-[19px] font-semibold">Attendance</h2>
                {dots.length > 0 && (
                  <span className="tabular text-[15px] font-medium">
                    {dots.filter((d) => d.status !== "absent").length} of{" "}
                    {dots.length}
                  </span>
                )}
              </div>
              {dots.length > 0 && (
                <div className="mt-4">
                  <ClassDots dots={dots} size="md" />
                </div>
              )}
              <p className="mt-3 text-[14.5px] text-muted">
                {attendanceLine(dots, today)}
              </p>
            </Card>
          )}

          {seesMoney && (
            <Card>
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="text-[19px] font-semibold">Fees</h2>
                {due > 0 ? (
                  <Pill tone="gold">{`${rupees(due)} due`}</Pill>
                ) : paidAnything || heldPayments.length > 0 ? (
                  <Pill tone="brand">Paid in full</Pill>
                ) : null}
              </div>
              {page.orders.length === 0 &&
                raised.length === 0 &&
                heldPayments.length === 0 && (
                  <p className="mt-3 text-[14.5px] text-muted">
                    Nothing paid and nothing due.
                  </p>
                )}
              <ul className="mt-3 space-y-3 text-[15px]">
                {page.orders.map((o) => (
                  <li key={o.id}>
                    <p>
                      <span className="font-medium">
                        {rupees(o.totalPaise ?? 0)}
                      </span>{" "}
                      {CHANNEL[o.channel]}
                      {o.paidAt
                        ? `, ${dayWord(o.paidAt, timezone, today).replace(/^[TY]/, (c) => c.toLowerCase())}`
                        : ""}
                      {o.status !== "paid" && (
                        <span className="text-muted">
                          {" "}
                          ·{" "}
                          {o.status === "refunded" ? "refunded" : "refund due"}
                        </span>
                      )}
                    </p>
                    <p className="text-[14px] text-muted">
                      {o.courseTitle}
                      {o.batchName ? `, ${o.batchName}` : " · No batch yet"}
                    </p>
                    {o.invoiceId && o.invoiceNumber && (
                      <p className="mt-1">
                        <ActionAnchor
                          href={`${base}/finance/sales/invoices/${o.invoiceId}`}
                        >{`Download invoice ${o.invoiceNumber}`}</ActionAnchor>
                      </p>
                    )}
                  </li>
                ))}
                {heldPayments.map((w, i) => (
                  <li key={`held-${i}`}>
                    <p>
                      <span className="font-medium">
                        {rupees(w.totalPaise ?? 0)}
                      </span>{" "}
                      on your website,{" "}
                      {dayWord(w.paidAt, timezone, today).replace(
                        /^[TY]/,
                        (c) => c.toLowerCase(),
                      )}
                    </p>
                    <p className="text-[14px] text-muted">
                      {w.courseName} · Not matched to a course in Zinny yet
                    </p>
                  </li>
                ))}
                {raised.map((i) => (
                  <li key={i.id}>
                    <p>
                      <span className="font-medium">
                        {rupees(i.totalPaise)}
                      </span>{" "}
                      {i.status === "paid"
                        ? `paid${i.paidOn ? ` ${shortDay(i.paidOn, today)}` : ""}`
                        : `due${i.dueDate ? ` ${shortDay(i.dueDate, today)}` : ""}`}
                    </p>
                    <p className="mt-1">
                      <ActionLink
                        href={`${base}/finance/invoices/${i.id}`}
                      >{`Open invoice ${i.number}`}</ActionLink>
                    </p>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {valid.length > 0 && (
            <Card>
              <h2 className="text-[19px] font-semibold">Certificates</h2>
              <ul className="mt-3 space-y-2 text-[15px]">
                {valid.map((c) => (
                  <li
                    key={c.id}
                    className="flex flex-wrap items-center justify-between gap-2"
                  >
                    <span>
                      {c.courseTitle}{" "}
                      <span className="text-muted">
                        · {formatDate(c.issuedOn)}
                      </span>
                    </span>
                    <ActionLink
                      href={`${base}/products/certificates/issued/${c.id}`}
                    >
                      Open certificate
                    </ActionLink>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>

      <Card className="mt-5">
        <h2 className="text-[19px] font-semibold">What has happened</h2>
        {page.happened.length === 0 ? (
          <p className="mt-3 text-[14.5px] text-muted">
            Nothing has been recorded yet.
          </p>
        ) : (
          <ol className="mt-3 divide-y divide-line">
            {page.happened.map((h) => (
              <li
                key={h.id}
                className="grid grid-cols-[84px_minmax(0,1fr)] gap-x-4 py-3.5 text-[15px]"
              >
                <time
                  dateTime={h.at.toISOString()}
                  className="text-[14px] text-muted"
                >
                  {dayWord(h.at, timezone, today)}
                </time>
                <span>{h.text}</span>
              </li>
            ))}
          </ol>
        )}
        {page.moreHappened && (
          <p className="mt-3 text-[13.5px] text-muted">
            These are the latest entries. Earlier ones are kept in the audit
            log.
          </p>
        )}
      </Card>

      {page.seats.some((x) => x.status !== "active") && (
        <Card className="mt-5">
          <h2 className="text-[19px] font-semibold">Earlier batches</h2>
          <ul className="mt-3 space-y-2 text-[15px]">
            {page.seats
              .filter((x) => x.status !== "active")
              .map((x) => (
                <li
                  key={x.enrolmentId}
                  className="flex flex-wrap items-center justify-between gap-2"
                >
                  <span>
                    {x.courseTitle}, {x.batchName}{" "}
                    <span className="text-muted">
                      · {x.status === "completed" ? "finished" : "ended"}
                      {x.note ? `: ${x.note}` : ""}
                    </span>
                  </span>
                  <ActionLink href={`${base}/products/batches/${x.batchId}`}>
                    Open batch
                  </ActionLink>
                </li>
              ))}
          </ul>
        </Card>
      )}
    </>
  );
}
