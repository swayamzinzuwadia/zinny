/**
 * Typed access to everything modules register (contracts.md sections 1 to 7).
 * The module list comes from `src/generated/registry.ts`, written by `npm run gen`.
 * Everything is sorted: slots by `order` (then key), reports by label, the rest by id.
 */
import type {
  AdminArea,
  AdminBanner,
  AdmissionsQueue,
  ApiRoute,
  BannerPlace,
  BatchDeleteBlocker,
  CourseMoveBlocker,
  CourseSummary,
  InstituteSlotName,
  Job,
  ModuleId,
  PlatformAttention,
  PlatformPanel,
  PlatformPanelPlace,
  PlatformSlotName,
  ReportDefinition,
  SeedContext,
  SlotMap,
  SlotName,
  StudentTab,
  ZinnyModule,
} from "@/contracts/module";
import type { EventHandler } from "@/contracts/events";
import type { MailTransport } from "@/contracts/mail";
import type { PaymentGateway } from "@/contracts/payments";
import type { SmsTransport } from "@/contracts/sms";
import { generatedModules } from "@/generated/registry";
import { CORE_API_ROUTES } from "./api/routes";
import { can, canPlatform, reach, type Actor, type Target } from "./authz/engine";

let testModules: ZinnyModule[] = [];
let replaceGenerated = false;

/**
 * Tests only: register extra modules (e.g. a fake module that fills every slot).
 * With `{ only: true }` they replace the generated modules entirely, so a test doesn't
 * depend on what other modules register. Call `setTestModules([])` to go back to normal.
 * Refused in production.
 */
export function setTestModules(mods: ZinnyModule[], opts: { only?: boolean } = {}) {
  if (process.env.NODE_ENV === "production") throw new Error("setTestModules is for tests only.");
  testModules = mods;
  replaceGenerated = !!opts.only;
}

/** Every registered module, sorted by id. */
export function modules(): ZinnyModule[] {
  const base = replaceGenerated ? [] : Object.values(generatedModules);
  return [...base, ...testModules].sort((a, b) => a.id.localeCompare(b.id));
}

const byOrder = (a: { order: number; key: string }, b: { order: number; key: string }) =>
  a.order - b.order || a.key.localeCompare(b.key);

/** All entries registered in one slot, sorted by order. No permission filtering. */
export function slot<N extends SlotName>(name: N): SlotMap[N][] {
  return modules()
    .flatMap((m) => (m[name] ?? []) as SlotMap[N][])
    .sort(byOrder);
}

/** Slot entries this actor may see on a page about `target` (can(actor, entry.action, target)). */
export function visibleSlots<N extends InstituteSlotName>(name: N, actor: Actor, target: Target): SlotMap[N][] {
  return slot(name).filter((s) => can(actor, s.action, target));
}

/**
 * Slot entries whose action the actor holds anywhere in the university (any scope).
 * Used by the admin dashboard, where a HOD or faculty member has no single target;
 * the card itself narrows what it shows with reach().
 */
export function slotsInReach<N extends InstituteSlotName>(name: N, actor: Actor, universityId: string): SlotMap[N][] {
  return slot(name).filter((s) => {
    const r = reach(actor, s.action, universityId);
    return r.all || r.departmentIds.size > 0 || r.batchIds.size > 0;
  });
}

/**
 * Entries of a Zinny team panel slot whose platform action this team member holds
 * (canPlatform). Platform actions never pass against an institute, so these slots have no
 * target; what an entry shows across institutes it reads through withPlatformRead.
 */
export function platformSlots<N extends PlatformSlotName>(name: N, staff: Actor): SlotMap[N][] {
  return slot(name).filter((s) => canPlatform(staff, s.action));
}

/** What may keep a batch from being deleted (admin redesign, part 8): every module's checks, by module id then key. */
export function batchDeleteBlockers(): (BatchDeleteBlocker & { module: ModuleId })[] {
  return modules().flatMap((m) => (m.batchDeleteBlockers ?? []).map((b) => ({ ...b, module: m.id })).sort((a, b) => a.key.localeCompare(b.key)));
}

/** What may keep a course from changing department (admin redesign, part 12d): every module's checks, by module id then key. */
export function courseMoveBlockers(): (CourseMoveBlocker & { module: ModuleId })[] {
  return modules().flatMap((m) => (m.courseMoveBlockers ?? []).map((b) => ({ ...b, module: m.id })).sort((a, b) => a.key.localeCompare(b.key)));
}

/* ───────────── The slots added in the admin redesign, part 2 (contracts.md section 3) ───────────── */

/** Whether a banner placed at `where` shows on a page of `area`. */
export function bannerShowsIn(where: BannerPlace, area: AdminArea): boolean {
  if (where === "everywhere") return true;
  if (where === "home" || where === "settings") return where === area;
  return where.includes(area);
}

/**
 * The banners whose action the viewer holds anywhere in the institute: those placed in `area`,
 * or every one (the admin layout draws them once; the browser places each by its `where`).
 */
export function adminBanners(actor: Actor, universityId: string, area?: AdminArea): AdminBanner[] {
  const all = slotsInReach("adminBanners", actor, universityId);
  return area ? all.filter((b) => bannerShowsIn(b.where, area)) : all;
}

/** People › Admissions: the queues this viewer works in, at whatever reach they have. */
export function admissionsQueues(actor: Actor, universityId: string): AdmissionsQueue[] {
  return slotsInReach("admissionsQueues", actor, universityId);
}

/** The student page's module tabs. `target`: the institute, and the student's departments and batches. */
export function adminStudentTabs(actor: Actor, target: Target): StudentTab[] {
  return visibleSlots("adminStudentTabs", actor, target);
}

/** The course page's Overview lines, from each module this viewer may see for the course (`target`: its department and batches). */
export function adminCourseSummary(actor: Actor, target: Target): CourseSummary[] {
  return visibleSlots("adminCourseSummary", actor, target);
}

/** The module panels for one place on the Zinny team panel: an institute's control room, Monitor or Analytics. */
export function platformPanels(staff: Actor, place: PlatformPanelPlace): PlatformPanel[] {
  return platformSlots("platformPanels", staff).filter((p) => p.place === place);
}

/** The Needs attention sources this team member may see. Each source's rows run through withPlatformRead. */
export function platformAttention(staff: Actor): PlatformAttention[] {
  return platformSlots("platformAttention", staff);
}

/** Every module's search for the admin panel (admin redesign 4.2), by module id. */
export function adminSearches(): { id: ModuleId; search: NonNullable<ZinnyModule["adminSearch"]> }[] {
  return modules().flatMap((m) => (m.adminSearch ? [{ id: m.id, search: m.adminSearch }] : []));
}

/** What institutes may use, from the zinny-team-panel (the only module that may provide it), or null. */
export function entitlementsProvider(): NonNullable<ZinnyModule["entitlements"]> | null {
  return modules().find((m) => m.id === "zinny-team-panel")?.entitlements ?? null;
}

/** Money received per month, from payments (the only module that may provide it), or null. */
export function moneyInProvider(): NonNullable<ZinnyModule["moneyIn"]> | null {
  return modules().find((m) => m.id === "payments")?.moneyIn ?? null;
}

export function reports(): ReportDefinition[] {
  return modules()
    .flatMap((m) => m.reports ?? [])
    .sort((a, b) => a.label.localeCompare(b.label));
}

/** Every module's jobs, optionally only those that run at one frequency. Core's own jobs live in server/jobs.ts. */
export function jobs(every?: Job["every"]): Job[] {
  const all = modules().flatMap((m) => m.jobs ?? []);
  return every ? all.filter((j) => j.every === every) : all;
}

/**
 * Every route under /api/v1: core's own, then each module's. Method and path together must
 * be unique ("orders" and "/orders/" are the same path).
 */
export function apiRoutes(): ApiRoute[] {
  const all = [...CORE_API_ROUTES, ...modules().flatMap((m) => m.apiRoutes ?? [])];
  const seen = new Set<string>();
  for (const r of all) {
    // ":id" and ":orderId" in the same place are the same address.
    const id = `${r.method} ${r.path.split("/").filter(Boolean).map((p) => (p.startsWith(":") ? ":" : p)).join("/")}`;
    if (seen.has(id)) throw new Error(`Two API routes answer "${id}". Each method and path may be registered once.`);
    seen.add(id);
  }
  return all;
}

export function eventHandlers(): EventHandler[] {
  const all = modules().flatMap((m) => m.eventHandlers ?? []);
  const seen = new Set<string>();
  for (const h of all) {
    if (seen.has(h.id)) throw new Error(`Two event handlers share the id "${h.id}". Handler ids must be unique.`);
    seen.add(h.id);
  }
  return all.sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * Seeds that run after every other module's. Gamification's demo fills in only the event
 * types no other seed produced, so it must see them all first (otherwise live-classes'
 * real attendance lands on top of gamification's made-up attendance).
 */
const SEED_LAST: readonly ModuleId[] = ["gamification"];

/** Module seeds in alphabetical order of module id, then those in SEED_LAST. Core's seed runs before these. */
export function seeds(): { id: ModuleId; seed: (ctx: SeedContext) => Promise<void> }[] {
  const all = modules().flatMap((m) => (m.seed ? [{ id: m.id, seed: m.seed }] : []));
  const last = (id: ModuleId) => SEED_LAST.includes(id);
  return [...all.filter((s) => !last(s.id)), ...all.filter((s) => last(s.id))];
}

/**
 * Modules' late seeds, in the same order as their seeds. They run after every module's seed and
 * the white-label institute, for demo data at institutes other modules' seeds make.
 */
export function lateSeeds(): { id: ModuleId; seed: (ctx: SeedContext) => Promise<void> }[] {
  const all = modules().flatMap((m) => (m.lateSeed ? [{ id: m.id, seed: m.lateSeed }] : []));
  const last = (id: ModuleId) => SEED_LAST.includes(id);
  return [...all.filter((s) => !last(s.id)), ...all.filter((s) => last(s.id))];
}

/** The registered email transport, or null (core then uses the console transport). */
export function mailTransport(): MailTransport | null {
  return modules().find((m) => m.mailTransport)?.mailTransport ?? null;
}

/** The registered SMS transport, or null (core then uses the console transport). */
export function smsTransport(): SmsTransport | null {
  return modules().find((m) => m.smsTransport)?.smsTransport ?? null;
}

/** The registered payment gateway, or null (core then uses its mock gateway). */
export function paymentGateway(): PaymentGateway | null {
  return modules().find((m) => m.paymentGateway)?.paymentGateway ?? null;
}
