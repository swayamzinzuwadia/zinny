import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, SubmitButton } from "@/components/forms";
import { BulkPlaceBar, BulkTick } from "@/components/bulk-place";
import {
  ActionAnchor,
  ActionIcon,
  Avatar,
  ButtonLink,
  Card,
  Empty,
  Field,
  Input,
  cx,
} from "@/components/ui";
import { can, reach } from "@/server/authz/engine";
import { spaceContext } from "@/server/context";
import {
  STUDENT_VIEWS,
  listParents,
  listStudentRows,
  type StudentView,
} from "@/server/core";
import { quickChoices } from "@/server/services/daily";
import { listDepartments } from "@/server/services/departments";
import { waitingStudentIds } from "@/modules/connect/arrivals";
import { recentClasses } from "@/modules/live-classes/students";
import { studentFeeStates } from "@/modules/payments/fees";
import { addPersonAction, revokeRoleAction } from "../../actions";
import { addToBatchAction } from "../../daily-actions";
import { ClassDots, FeePill, Pill, SOURCE_LABEL } from "./parts";
import { ListRow, StudentMorph, Unfold } from "./student-motion";

export const metadata = { title: "Students" };

const PAGE = 100;
const VIEW_LABEL: Record<StudentView, string> = {
  everyone: "Everyone",
  website: "From your website",
  staff: "Added by staff",
  marketplace: "Marketplace",
  waiting: "Waiting for a seat",
  fees_due: "Fees due",
};

type Search = { q?: string; view?: string; page?: string };

/** Every student in the viewer's reach: find one, see how they stand, open their page. */
export default async function StudentsPage({
  params,
  searchParams,
}: {
  params: Promise<{ uni: string }>;
  searchParams: Promise<Search>;
}) {
  const { uni } = await params;
  const sp = await searchParams;
  const { actor, university } = await spaceContext(uni);
  const sees = reach(actor, "user.view", university.id);
  if (!sees.all && sees.departmentIds.size === 0 && sees.batchIds.size === 0)
    notFound();

  const q = (sp.q ?? "").trim();
  const view: StudentView = STUDENT_VIEWS.includes(sp.view as StudentView)
    ? (sp.view as StudentView)
    : "everyone";
  const asked = Number(sp.page);
  const page = Number.isFinite(asked) ? Math.min(Math.max(1, Math.trunc(asked)), 100_000) : 1;
  const seesMoney = can(actor, "finance.view", { universityId: university.id });
  const base = `/${uni}/admin/users/students`;

  const [waitingIds, due] = await Promise.all([
    waitingStudentIds(actor),
    studentFeeStates(actor),
  ]);
  const list = await listStudentRows(actor, {
    view,
    search: q,
    waitingStudentIds: waitingIds,
    feesDueUserIds: [...due.keys()],
    limit: PAGE,
    offset: (page - 1) * PAGE,
  });
  const userIds = list.rows.map((r) => r.record.userId);
  const [fees, dots] = await Promise.all([
    studentFeeStates(actor, userIds),
    recentClasses(actor, userIds, 8),
  ]);

  // What the page could already do: add a student, import a list, put several in a batch, and see parents.
  const admits = reach(actor, "user.admit", university.id);
  const isAdmin = can(actor, "user.manage_roles", {
    universityId: university.id,
  });
  const [depts, placeBatches, parents] = await Promise.all([
    listDepartments(actor),
    quickChoices(actor).then((c) => c.place),
    listParents(actor),
  ]);
  const admitDepts = depts.filter(
    (d) => admits.all || admits.departmentIds.has(d.id),
  );
  // A teacher sees their batch's students here; the file of everyone's contacts is for admins and HODs.
  const canExport = sees.all || sees.departmentIds.size > 0;
  const bulk = placeBatches.length > 0;

  const href = (over: Partial<Search>) => {
    const next = { q, view, page: "1", ...over };
    const qs = new URLSearchParams();
    if (next.q) qs.set("q", next.q);
    if (next.view && next.view !== "everyone") qs.set("view", next.view);
    if (next.page && next.page !== "1") qs.set("page", next.page);
    const s = qs.toString();
    return s ? `${base}?${s}` : base;
  };
  const views = STUDENT_VIEWS.filter((v) => v !== "fees_due" || seesMoney);
  const pages = Math.max(1, Math.ceil(list.total / PAGE));
  const cols = cx(
    "grid items-center gap-x-5",
    seesMoney
      ? "lg:grid-cols-[minmax(0,2.2fr)_minmax(0,2fr)_minmax(0,1.1fr)_minmax(0,1.2fr)_150px_20px]"
      : "lg:grid-cols-[minmax(0,2.2fr)_minmax(0,2fr)_minmax(0,1.1fr)_150px_20px]",
    "grid-cols-1 gap-y-1.5",
  );

  return (
    <>
      {/* The buttons sit beside the title; the form "Add a student" opens takes the full row under them. */}
      <div className="mb-6 flex flex-wrap items-center gap-x-2 gap-y-3">
        <h1 className="mr-auto text-[28px] font-semibold leading-tight">
          Students
        </h1>
        {can(actor, "user.import", { universityId: university.id }) && (
          <ButtonLink href={`/${uni}/admin/users/import`} variant="secondary">
            Import a list
          </ButtonLink>
        )}
        {isAdmin && (
          <Unfold
            label="Add a student"
            closeLabel="Close"
            icon="add"
            variant="primary"
            panelClassName="w-full"
          >
            <Card className="mt-3 text-left">
              <ActionForm
                action={addPersonAction}
                className="grid gap-4 sm:grid-cols-3"
              >
                <input type="hidden" name="uni" value={uni} />
                <input type="hidden" name="role" value="student" />
                <Field label="Name">
                  <Input name="name" required />
                </Field>
                <Field label="Email">
                  <Input name="email" type="email" required />
                </Field>
                <Field label="Phone">
                  <Input name="phone" inputMode="tel" />
                </Field>
                {admitDepts.length > 0 && (
                  <fieldset className="sm:col-span-3">
                    <legend className="mb-1.5 text-[13px] font-medium">
                      Departments
                    </legend>
                    <div className="flex flex-wrap gap-2">
                      {admitDepts.map((d) => (
                        <label key={d.id} className="cursor-pointer">
                          <input
                            type="checkbox"
                            name="studentDepartmentId"
                            value={d.id}
                            className="peer sr-only"
                          />
                          <span className="inline-flex h-9 items-center rounded-full border border-line px-3.5 text-[13px] peer-checked:border-brand peer-checked:bg-brand-soft peer-checked:font-medium peer-checked:text-brand-strong peer-focus-visible:ring-2 peer-focus-visible:ring-gold">
                            {d.name}
                          </span>
                        </label>
                      ))}
                    </div>
                    <p className="mt-1.5 text-[13px] text-muted">
                      The student sees only these departments&apos; courses.
                    </p>
                  </fieldset>
                )}
                <div className="sm:col-span-3">
                  <SubmitButton>Add student</SubmitButton>
                </div>
              </ActionForm>
            </Card>
          </Unfold>
        )}
      </div>

      <form method="get" action={base} role="search" className="relative mb-4">
        {view !== "everyone" && (
          <input type="hidden" name="view" value={view} />
        )}
        <svg
          aria-hidden
          viewBox="0 0 20 20"
          className="pointer-events-none absolute top-1/2 left-4 size-[18px] -translate-y-1/2 text-muted"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        >
          <circle cx="9" cy="9" r="5.5" />
          <path d="m13.2 13.2 3.3 3.3" />
        </svg>
        <Input
          type="search"
          name="q"
          defaultValue={q}
          placeholder="Search by name, mobile or student ID"
          aria-label="Search by name, mobile or student ID"
          className="h-12 rounded-2xl pl-11 text-[15px]"
        />
      </form>

      <nav
        aria-label="Filter students"
        className="mb-5 flex flex-wrap items-center gap-2"
      >
        {views.map((v) => {
          const active = v === view;
          const needs =
            (v === "waiting" || v === "fees_due") && list.counts[v] > 0;
          return (
            <Link
              key={v}
              href={href({ view: v })}
              aria-current={active ? "page" : undefined}
              className={cx(
                "inline-flex h-10 items-center gap-2 rounded-full px-4 text-[14px] font-medium transition-colors",
                v === "waiting" && "lg:ml-auto",
                active
                  ? "bg-brand text-canvas"
                  : needs && v === "waiting"
                    ? "border border-gold/50 bg-gold-soft text-gold-strong hover:border-gold"
                    : "border border-line bg-surface text-ink hover:border-brand/40",
              )}
            >
              {VIEW_LABEL[v]}
              <span
                className={cx(
                  "tabular text-[13px] font-normal",
                  active
                    ? "text-canvas/75"
                    : needs && v === "waiting"
                      ? "text-gold-strong"
                      : "text-muted",
                )}
              >
                {list.counts[v]}
              </span>
            </Link>
          );
        })}
      </nav>

      {bulk && list.rows.length > 0 && (
        <BulkPlaceBar
          uni={uni}
          batches={placeBatches.map((b) => ({
            id: b.id,
            label: b.label,
            seatsLeft: b.seatsLeft,
          }))}
          action={addToBatchAction}
        />
      )}

      {list.rows.length === 0 ? (
        <Empty
          title={
            list.total > 0
              ? "There is no such page"
              : q
              ? `Nobody matches “${q}”`
              : view === "waiting"
                ? "Nobody is waiting for a seat"
                : view === "fees_due"
                  ? "Nobody has fees due"
                  : "No students here yet"
          }
        >
          {list.total > 0
            ? "Go back to an earlier page with the button below."
            : q
            ? "Check the spelling, or search by mobile number or student ID instead."
            : view === "everyone"
              ? "Add a student above, import a list, or connect your website under Settings."
              : undefined}
        </Empty>
      ) : (
        <Card className="p-0!">
          <div
            className={cx(
              cols,
              "hidden border-b border-line px-5 py-3 text-[13px] text-muted lg:grid",
              bulk && "pl-12",
            )}
          >
            <span>Student</span>
            <span>Batch</span>
            <span>Came from</span>
            {seesMoney && <span>Fees</span>}
            <span>Last 8 classes</span>
            <span />
          </div>
          <ul className="divide-y divide-line">
            {list.rows.map(({ record: s, seats, waiting }) => (
              <ListRow key={s.id}>
                <li className="flex items-center">
                  {bulk && (
                    <span className="pl-5">
                      {s.status === "active" ? (
                        <BulkTick userId={s.userId} name={s.displayName} />
                      ) : (
                        <span className="block w-4" />
                      )}
                    </span>
                  )}
                  <StudentMorph studentId={s.id}>
                    <Link
                      href={`${base}/${s.id}`}
                      className={cx(
                        cols,
                        "min-w-0 flex-1 px-5 py-3.5 transition-colors hover:bg-brand-soft/40",
                        bulk && "pl-3",
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-3.5">
                        <Avatar name={s.displayName} size={42} />
                        <span className="min-w-0">
                          <span className="block truncate text-[15px] font-medium">
                            {s.displayName}
                          </span>
                          <span className="tabular block text-[13px] text-muted">
                            {s.studentNo}
                          </span>
                        </span>
                      </span>
                      <span className="min-w-0 pl-[56px] text-[14.5px] lg:pl-0">
                        {s.status === "left" ? (
                          <Pill tone="muted">Has left</Pill>
                        ) : seats.length > 0 || waiting ? (
                          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                            {seats.length > 0 && (
                              <span className="min-w-0 truncate">
                                {seats
                                  .map((b) => `${b.courseTitle}, ${b.batchName}`)
                                  .join(" · ")}
                              </span>
                            )}
                            {waiting && <Pill tone="gold">Waiting for a seat</Pill>}
                          </span>
                        ) : (
                          <span className="text-muted">
                            {s.status === "alumni" ? "Alumni" : "No batch yet"}
                          </span>
                        )}
                      </span>
                      <span className="hidden lg:block">
                        <Pill>{SOURCE_LABEL[s.source]}</Pill>
                      </span>
                      {seesMoney && (
                        <span className="hidden lg:block">
                          <FeePill fee={fees.get(s.userId)} />
                        </span>
                      )}
                      <span className="hidden lg:block">
                        <ClassDots dots={dots.get(s.userId) ?? []} />
                      </span>
                      <ActionIcon
                        name="forward"
                        className="hidden size-4 text-muted lg:block"
                      />
                    </Link>
                  </StudentMorph>
                </li>
              </ListRow>
            ))}
          </ul>
        </Card>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-[13px] text-muted">
        <span>
          {list.total === 0
            ? ""
            : pages > 1
              ? page > pages
                ? `${list.total} students, on ${pages} pages`
                : `${(page - 1) * PAGE + 1} to ${Math.min(page * PAGE, list.total)} of ${list.total} students`
              : `${list.total} ${list.total === 1 ? "student" : "students"}`}
        </span>
        <span className="flex flex-wrap items-center gap-2">
          {page > 1 && (
            <ButtonLink
              href={href({ page: String(Math.min(page - 1, pages)) })}
              variant="secondary"
              size="sm"
            >
              Previous page
            </ButtonLink>
          )}
          {page < pages && (
            <ButtonLink
              href={href({ page: String(page + 1) })}
              variant="secondary"
              size="sm"
            >
              Next page
            </ButtonLink>
          )}
          {list.total > 0 && canExport && (
            <ActionAnchor
              href={`${base}/export?${new URLSearchParams({ ...(q ? { q } : {}), ...(view !== "everyone" ? { view } : {}) })}`}
            >
              Download this list as CSV
            </ActionAnchor>
          )}
        </span>
      </div>

      {parents.length > 0 && (
        <Card className="mt-8">
          <h2 className="mb-1 text-[16px] font-medium">Parents</h2>
          <p className="mb-3 text-[13px] text-muted">
            People who follow a student&apos;s progress. Link a parent from the
            student&apos;s page.
          </p>
          <ul className="divide-y divide-line">
            {parents.map((p) => (
              <li
                key={p.assignmentId}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5 text-[14px]"
              >
                <span className="min-w-0">
                  <span className="font-medium">{p.name}</span>{" "}
                  <span className="text-muted">{p.email}</span>
                </span>
                {isAdmin && (
                  <ActionForm
                    action={revokeRoleAction}
                    confirm={`Remove ${p.name} as a parent?`}
                  >
                    <input type="hidden" name="uni" value={uni} />
                    <input
                      type="hidden"
                      name="assignmentId"
                      value={p.assignmentId}
                    />
                    <SubmitButton
                      variant="quiet"
                      size="sm"
                      pendingText="Removing…"
                    >
                      Remove parent
                    </SubmitButton>
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
