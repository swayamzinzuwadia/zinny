/**
 * The institute admin panel's search (admin redesign 4.2), behind the command palette (Ctrl K
 * or `/`) and `src/app/[uni]/admin/search/route.ts`. Pages and the Create actions are filtered
 * in the browser from the person's own areas; this finds records: students (by name, mobile,
 * student ID or email), staff, courses, batches, invoices by number, orders by ID or website
 * reference, and whatever modules add through `adminSearch` (listings, tests, enquiries).
 *
 * Every group is looked up only when the person may open that kind of record, and only within
 * their reach (a HOD finds their own department's students, never another's). Each read runs
 * under the institute's row-level security. At most 5 hits a group, best first. Read only.
 */
import { and, asc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { batches, courses, departments, invoices, orders, students } from "@/db/schema";
import { adminSearches } from "../registry";
import { reach, type Actor } from "../authz/engine";
import { withTenant } from "../tenant";
import { studentsInReach } from "./student-records";
import { listPeople } from "./users";

export type AdminSearchHit = {
  id: string;
  title: string;
  detail?: string;
  /** A page inside the institute's app: "/admin/users/students/<id>". The route makes it a link for the address asked. */
  path: string;
  tag?: string;
};
export type AdminSearchGroup = { id: string; label: string; hits: AdminSearchHit[] };

export const GROUP_CAP = 5;
const MAX_TERM = 80;

const likeOf = (term: string) => `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function uni(actor: Actor): string {
  if (!actor.universityId) throw new Error("Search needs an institute.");
  return actor.universityId;
}

/** Best first: the text starts with the term, then a word of it does, then it only contains it. */
function rank<T>(rows: T[], term: string, text: (r: T) => string): T[] {
  const needle = term.toLowerCase();
  const score = (r: T) => {
    const t = text(r).toLowerCase();
    return t.startsWith(needle) ? 0 : t.split(/[\s\-_.,@/()]+/).some((w) => w.startsWith(needle)) ? 1 : 2;
  };
  return rows
    .map((r, i) => ({ r, s: score(r), i }))
    .sort((a, b) => a.s - b.s || a.i - b.i)
    .slice(0, GROUP_CAP)
    .map((x) => x.r);
}

const anyReach = (r: ReturnType<typeof reach>) => r.all || r.departmentIds.size > 0 || r.batchIds.size > 0;

/** Students in reach, matched on name, email, mobile (by its digits too), student ID or website ID. */
async function findStudents(actor: Actor, term: string): Promise<AdminSearchHit[]> {
  const universityId = uni(actor);
  const r = reach(actor, "user.view", universityId);
  // The Students page opens for a department's reach or more; faculty find students on their batch pages.
  if (!r.all && r.departmentIds.size === 0) return [];
  const like = likeOf(term);
  const digits = term.replace(/\D/g, "");
  return withTenant(actor, async (tx) => {
    const visible = r.all ? null : [...(await studentsInReach(tx, universityId, r))];
    if (visible && visible.length === 0) return [];
    const match: SQL[] = [ilike(students.displayName, like), ilike(students.contactEmail, like), ilike(students.studentNo, like), ilike(students.sourceRef, like), ilike(students.contactPhone, like)];
    // "98765 43210" finds "+91 98765-43210".
    if (digits.length >= 4) match.push(sql`regexp_replace(coalesce(${students.contactPhone}, ''), '\\D', '', 'g') like ${`%${digits}%`}`);
    const rows = await tx
      .select({ id: students.id, name: students.displayName, no: students.studentNo, email: students.contactEmail, phone: students.contactPhone, status: students.status })
      .from(students)
      .where(and(eq(students.universityId, universityId), visible ? inArray(students.userId, visible) : undefined, or(...match)))
      .orderBy(asc(students.displayName))
      .limit(40);
    return rank(rows, term, (s) => s.name).map((s) => ({
      id: s.id,
      title: s.name,
      detail: [s.no, s.phone ?? s.email].filter(Boolean).join(" · "),
      path: `/admin/users/students/${s.id}`,
      tag: s.status === "active" ? undefined : s.status === "alumni" ? "Alumni" : "Left",
    }));
  });
}

/** Staff the person may list: everyone on the Administration and Teaching lists they can open. */
async function findStaff(actor: Actor, term: string): Promise<AdminSearchHit[]> {
  const r = reach(actor, "user.view", uni(actor));
  if (!r.all && r.departmentIds.size === 0) return [];
  const needle = term.toLowerCase();
  const digits = term.replace(/\D/g, "");
  const groups = (r.all ? (["administration", "teaching"] as const) : (["teaching"] as const)) as readonly ("administration" | "teaching")[];
  const found: AdminSearchHit[] = [];
  const seen = new Set<string>();
  for (const group of groups) {
    for (const p of await listPeople(actor, group)) {
      if (seen.has(p.id)) continue;
      const phone = (p.phone ?? "").replace(/\D/g, "");
      if (!(p.name.toLowerCase().includes(needle) || p.email.toLowerCase().includes(needle) || (digits.length >= 4 && phone.includes(digits)))) continue;
      seen.add(p.id);
      found.push({ id: p.id, title: p.name, detail: [p.roles.map((x) => x.label).join(", "), p.email].filter(Boolean).join(" · "), path: `/admin/users/${group}?q=${encodeURIComponent(p.name)}` });
    }
  }
  return rank(found, term, (h) => h.title);
}

/** Courses in reach of course.view, by title. */
async function findCourses(actor: Actor, term: string): Promise<AdminSearchHit[]> {
  const universityId = uni(actor);
  const r = reach(actor, "course.view", universityId);
  if (!anyReach(r)) return [];
  return withTenant(actor, async (tx) => {
    const scope: SQL[] = [];
    if (r.departmentIds.size) scope.push(inArray(courses.departmentId, [...r.departmentIds]));
    if (r.batchIds.size) scope.push(sql`${courses.id} in (select course_id from batches where id in (${sql.join([...r.batchIds].map((b) => sql`${b}::uuid`), sql`, `)}))`);
    const rows = await tx
      .select({ id: courses.id, title: courses.title, status: courses.status, dept: departments.name })
      .from(courses)
      .innerJoin(departments, eq(departments.id, courses.departmentId))
      .where(and(eq(courses.universityId, universityId), r.all ? undefined : or(...scope), ilike(courses.title, likeOf(term))))
      .orderBy(asc(courses.title))
      .limit(40);
    return rank(rows, term, (c) => c.title).map((c) => ({ id: c.id, title: c.title, detail: c.dept, path: `/admin/products/courses/${c.id}`, tag: c.status === "draft" ? "Draft" : c.status === "archived" ? "Archived" : undefined }));
  });
}

/** Live batches in reach of batch.view, by their own name or their course's. */
async function findBatches(actor: Actor, term: string): Promise<AdminSearchHit[]> {
  const universityId = uni(actor);
  const r = reach(actor, "batch.view", universityId);
  if (!anyReach(r)) return [];
  const like = likeOf(term);
  return withTenant(actor, async (tx) => {
    const scope: SQL[] = [];
    if (r.departmentIds.size) scope.push(inArray(batches.departmentId, [...r.departmentIds]));
    if (r.batchIds.size) scope.push(inArray(batches.id, [...r.batchIds]));
    const rows = await tx
      .select({ id: batches.id, name: batches.name, course: courses.title })
      .from(batches)
      .innerJoin(courses, eq(courses.id, batches.courseId))
      .where(and(eq(batches.universityId, universityId), eq(batches.recorded, false), r.all ? undefined : or(...scope), or(ilike(batches.name, like), ilike(courses.title, like))))
      .orderBy(asc(courses.title), asc(batches.name))
      .limit(40);
    return rank(rows, term, (b) => `${b.name} ${b.course}`).map((b) => ({ id: b.id, title: b.name, detail: b.course, path: `/admin/products/batches/${b.id}` }));
  });
}

/** Course and marketplace invoices, by number: for whoever sees the institute's money. */
async function findInvoices(actor: Actor, term: string): Promise<AdminSearchHit[]> {
  const universityId = uni(actor);
  if (!reach(actor, "finance.view", universityId).all) return [];
  return withTenant(actor, async (tx) => {
    const rows = await tx
      .select({ id: invoices.id, number: invoices.number, buyer: invoices.buyerName })
      .from(invoices)
      .where(and(eq(invoices.universityId, universityId), ilike(invoices.number, likeOf(term))))
      .orderBy(asc(invoices.number))
      .limit(40);
    return rank(rows, term, (i) => i.number).map((i) => ({ id: i.id, title: i.number, detail: i.buyer, path: `/admin/finance/invoices/${i.id}` }));
  });
}

/** Orders by their ID, the website's reference or the gateway's payment ID: for whoever sees the institute's money. */
async function findOrders(actor: Actor, term: string): Promise<AdminSearchHit[]> {
  const universityId = uni(actor);
  if (!reach(actor, "finance.view", universityId).all || term.length < 4) return [];
  return withTenant(actor, async (tx) => {
    const match: SQL[] = [ilike(orders.externalRef, likeOf(term)), eq(orders.gatewayPaymentId, term)];
    if (UUID.test(term)) match.push(eq(orders.id, term));
    const rows = await tx
      .select({ id: orders.id, ref: orders.externalRef, payment: orders.gatewayPaymentId, course: courses.title, channel: orders.channel, status: orders.status })
      .from(orders)
      .innerJoin(courses, eq(courses.id, orders.courseId))
      .where(and(eq(orders.universityId, universityId), or(...match)))
      .limit(GROUP_CAP);
    return rows.map((o) => ({ id: o.id, title: o.ref ?? o.payment ?? `Order ${o.id.slice(0, 8)}`, detail: o.course, path: `/admin/finance/sales?sheet=order&order=${o.id}`, tag: o.status === "paid" ? "Paid" : undefined }));
  });
}

/**
 * Records matching `query` that this person may open, in groups of at most 5. Modules' own
 * results (`adminSearch`) follow core's, grouped by the group they name; one module failing
 * never breaks the rest.
 */
export async function adminSearch(actor: Actor, query: string): Promise<AdminSearchGroup[]> {
  uni(actor);
  const term = query.trim().slice(0, MAX_TERM);
  if (term.length < 2) return [];
  const core: [string, string, Promise<AdminSearchHit[]>][] = [
    ["students", "Students", findStudents(actor, term)],
    ["staff", "Staff", findStaff(actor, term)],
    ["courses", "Courses", findCourses(actor, term)],
    ["batches", "Batches", findBatches(actor, term)],
    ["invoices", "Invoices", findInvoices(actor, term)],
    ["orders", "Orders", findOrders(actor, term)],
  ];
  const fromModules = adminSearches().map(({ id, search }) =>
    search(actor, term).then(
      (hits) => hits.slice(0, GROUP_CAP).map((h) => ({ ...h, module: id })),
      () => [],
    ),
  );
  const [coreHits, moduleHits] = await Promise.all([Promise.all(core.map(([, , p]) => p)), Promise.all(fromModules)]);
  const groups: AdminSearchGroup[] = core.map(([id, label], i) => ({ id, label, hits: coreHits[i] })).filter((g) => g.hits.length > 0);
  const byGroup = new Map<string, AdminSearchHit[]>();
  for (const h of moduleHits.flat()) {
    const list = byGroup.get(h.group) ?? [];
    if (list.length < GROUP_CAP) list.push({ id: h.id, title: h.title, detail: h.detail, path: h.path, tag: h.tag });
    byGroup.set(h.group, list);
  }
  for (const [label, hits] of byGroup) groups.push({ id: `module-${label.toLowerCase().replace(/\W+/g, "-")}`, label, hits });
  return groups;
}
