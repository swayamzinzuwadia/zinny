import Link from "next/link";
import { EditRow, StillRow } from "@/components/fees/fold";
import { Empty, Field, PageHeader, Select, Stat, buttonClass, cx } from "@/components/ui";
import { spaceContext } from "@/server/context";
import { can, reach } from "@/server/core";
import { DueActions, DueBadge, DueLine, FeeNotice, PaidDueActions } from "@/modules/payments/components/due-parts";
import { FeesTabs } from "@/modules/payments/components/fees-tabs";
import { feePlanChoices } from "@/modules/payments/fee-plans";
import { listDues, type DueStatus, type DuesFilter } from "@/modules/payments/fee-dues";
import { inr } from "@/modules/payments/money";
import { payDueAction, remindDueAction, undoDuePaymentAction, waiveDueAction, waiveLateFeeAction } from "./actions";

export const metadata = { title: "Dues" };
export const dynamic = "force-dynamic";

type Search = { status?: string; course?: string; batch?: string; when?: string; fee?: string; receipt?: string; no?: string };

const STATUS: { value: DueStatus | "all"; label: string }[] = [
  { value: "open", label: "Still owed" },
  { value: "paid", label: "Paid" },
  { value: "waived", label: "Waived" },
  { value: "all", label: "All" },
];

export default async function DuesPage({ params, searchParams }: { params: Promise<{ uni: string }>; searchParams: Promise<Search> }) {
  const { uni } = await params;
  const sp = await searchParams;
  const { actor, university } = await spaceContext(uni);
  if (!can(actor, "finance.view", { universityId: university.id })) {
    return (
      <>
        <PageHeader title="Fees" />
        <Empty title="You don't have access to Fees">Your role doesn&apos;t include Finance. Ask an Institute Admin if you need it.</Empty>
      </>
    );
  }
  const status = (STATUS.some((s) => s.value === sp.status) ? sp.status : "open") as DuesFilter["status"];
  const when = sp.when === "overdue" || sp.when === "week" ? sp.when : "";
  const filter: DuesFilter = { status, courseId: sp.course || undefined, batchId: sp.batch || undefined, when };
  const [list, choices] = await Promise.all([listDues(actor, filter), feePlanChoices(actor)]);
  // Accounts staff see money, not student records: their names stay plain text.
  const seesStudents = reach(actor, "user.view", university.id).all;
  const manages = can(actor, "finance.manage", { universityId: university.id });
  const base = `/${uni}/admin/finance/fees/dues`;
  const link = (extra: Partial<Search>) => {
    const q = new URLSearchParams(Object.entries({ status: status === "open" ? "" : status, course: sp.course, batch: sp.batch, when, ...extra }).filter(([, v]) => v) as [string, string][]);
    const s = q.toString();
    return s ? `${base}?${s}` : base;
  };
  const course = choices.courses.find((c) => c.id === sp.course);
  const [pay, waive, remind, waiveLate, undo] = [payDueAction, waiveDueAction, remindDueAction, waiveLateFeeAction, undoDuePaymentAction].map((a) => a.bind(null, uni));
  // Back here after an action, with the same filters.
  const back = link({});

  return (
    <>
      <PageHeader title="Fees" subtitle="Who owes what, and when. Overdue instalments come first. Record a payment at the desk and the student gets a receipt." />
      <FeesTabs uni={uni} active="dues" />
      {sp.fee && (
        <div className="mb-5">
          <FeeNotice uni={uni} fee={sp.fee} receipt={sp.receipt} no={sp.no} />
        </div>
      )}
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Link href={link({ when: "overdue", status: "" })} className={cx("rounded-2xl transition-shadow hover:shadow-sm", list.totals.overdueCount > 0 && "ring-2 ring-gold/60")}>
          <Stat label="Overdue" value={inr(list.totals.overduePaise)} hint={`${list.totals.overdueCount} ${list.totals.overdueCount === 1 ? "instalment" : "instalments"}`} />
        </Link>
        <Link href={link({ when: "week", status: "" })} className="rounded-2xl transition-shadow hover:shadow-sm">
          <Stat label="Falls due this week" value={inr(list.totals.weekPaise)} hint={`${list.totals.weekCount} ${list.totals.weekCount === 1 ? "instalment" : "instalments"}`} />
        </Link>
        <Link href={link({ when: "", status: "" })} className="rounded-2xl transition-shadow hover:shadow-sm">
          <Stat label="Still owed in all" value={inr(list.totals.openPaise)} hint="With GST, as receipts will show it" />
        </Link>
      </div>

      <form action={base} className="mb-5 flex flex-wrap items-end gap-3">
        <div className="w-44">
          <Field label="Show">
            <Select name="status" defaultValue={status}>
              {STATUS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="w-56">
          <Field label="Course">
            <Select name="course" defaultValue={sp.course ?? ""}>
              <option value="">Every course</option>
              {choices.courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {course && (
          <div className="w-48">
            <Field label="Batch">
              <Select name="batch" defaultValue={sp.batch ?? ""}>
                <option value="">Every batch</option>
                {course.batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        )}
        <div className="w-44">
          <Field label="When">
            <Select name="when" defaultValue={when}>
              <option value="">Any time</option>
              <option value="overdue">Overdue</option>
              <option value="week">Due this week</option>
            </Select>
          </Field>
        </div>
        <button type="submit" className={buttonClass("secondary")}>
          Show dues
        </button>
      </form>

      {list.rows.length === 0 ? (
        <Empty title="No dues here">{when || sp.course ? "Nothing matches these filters." : "Students who get a seat in a course with a fee plan owe its instalments; they show here."}</Empty>
      ) : (
        <ol className="divide-y divide-line rounded-2xl border border-line bg-surface">
          {list.rows.map((d) => {
            const summary = (
              <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                <div className="min-w-0">
                  {d.studentId && seesStudents ? (
                    <Link href={`/${uni}/admin/users/students/${d.studentId}`} className="font-medium text-ink hover:text-brand">
                      {d.studentName}
                    </Link>
                  ) : (
                    <span className="font-medium">{d.studentName}</span>
                  )}
                  {d.studentNo && <span className="ml-2 text-[13px] text-muted">{d.studentNo}</span>}
                  <div className="text-[13px] text-muted">
                    {d.courseTitle} · {d.batchName}
                  </div>
                  <DueLine due={d} />
                </div>
                <DueBadge due={d} />
              </div>
            );
            if (manages && d.status === "open") {
              return (
                <EditRow key={d.id} itemId={`due-${d.id}`} editLabel="Manage" editIcon="settings" form={<DueActions due={d} today={list.today} pay={pay} waive={waive} remind={remind} waiveLate={waiveLate} back={back} />}>
                  {summary}
                </EditRow>
              );
            }
            if (manages && d.status === "paid") {
              return (
                <EditRow key={d.id} itemId={`due-${d.id}`} editLabel="Manage" editIcon="settings" form={<PaidDueActions uni={uni} due={d} undo={undo} back={back} />}>
                  {summary}
                </EditRow>
              );
            }
            return (
              <StillRow key={d.id} itemId={`due-${d.id}`}>
                {summary}
              </StillRow>
            );
          })}
        </ol>
      )}
      {list.more && <p className="mt-3 text-[13px] text-muted">Showing the first 200. Narrow it down with the filters.</p>}
    </>
  );
}
