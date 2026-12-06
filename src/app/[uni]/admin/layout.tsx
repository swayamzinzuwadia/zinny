import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AppBaseProvider } from "@/components/app-base";
import { ShellBar } from "@/components/app-shell/bars";
import { shellCommands } from "@/components/app-shell/commands";
import { InstituteMark } from "@/components/app-shell/marks";
import { AppShell } from "@/components/app-shell/shell";
import { ActionIcon } from "@/components/action-icons";
import { formatRelative } from "@/components/format";
import { signOut } from "@/server/auth/session";
import type { ShellAreaBadge } from "@/server/authz/area-map";
import { createMenuFor } from "@/server/authz/create-menu";
import { areaCtx, areasFor } from "@/server/authz/menu";
import { can, isActive } from "@/server/authz/engine";
import { ROLE_LABELS } from "@/server/authz/roles";
import { requestedPath, spaceContext } from "@/server/context";
import { hasLeftInstitute, marketplaceAccessOf } from "@/server/core";
import { todayIn } from "@/server/lib/dates";
import { myNotifications } from "@/server/services/notifications";
import { exitSupportMode } from "@/server/services/support";
import { hrefs, siteContext } from "@/server/site/context";
import { NoAccessHere } from "@/modules/identity/components/no-access";
import { countArrivals } from "@/modules/connect/arrivals";
import { getPreferences } from "@/modules/notifications-delivery/service";
import { trialInfo } from "@/modules/onboarding/services/trial";
import { ImpersonationBanner } from "@/modules/zinny-team-panel/components/impersonation-banner";
import { LookInsideBar } from "@/modules/zinny-team-panel/components/look-inside-bar";
import { leaveInspectAction } from "@/modules/zinny-team-panel/actions";
import { ownLicenceReminder } from "@/modules/zinny-team-panel/services/universities";
import { signOutHereAction } from "../../login/actions";
import { bannersAction } from "./banner-actions";
import { AdminBanners, adminRel } from "./banners";

/**
 * The institute admin panel: every page in the shell (admin redesign, section 2), with the
 * areas this person's actions open (src/server/authz/menu.ts). Banners come from the
 * adminBanners slot (./banners.tsx) for the page asked for; the shell asks again for each page
 * the browser moves to. The layout imports no banner itself.
 */
export default async function AdminLayout({ children, params }: { children: React.ReactNode; params: Promise<{ uni: string }> }) {
  const { uni } = await params;
  const { actor, university, isAdminUser, isLearner, inspecting } = await spaceContext(uni);
  const here = await hrefs(uni);
  if (!isAdminUser) {
    // On the institute's own address someone with no role here is told so, rather than sent
    // on to the learner app and from there to its website. A student the institute marked as
    // left goes to the learner app, which tells them so (and never sends them back here).
    if (!isLearner && (await siteContext()).kind === "institute" && !(await hasLeftInstitute(actor).catch(() => false))) {
      return <NoAccessHere institute={university.name} email={actor.email} signOut={signOutHereAction} />;
    }
    redirect(here.app("/learn"));
  }

  const base = here.app("/admin");
  const c = areaCtx(actor, university.id);
  const manages = can(actor, "settings.manage", { universityId: university.id });
  const today = todayIn(university.timezone);
  // Badges and counts. A failed read must never block the panel.
  const [waiting, reminder, trial, access, notes, notificationsLink] = await Promise.all([
    c.has("user.admit", "dept") ? countArrivals(actor).catch(() => 0) : 0,
    manages ? ownLicenceReminder(actor, university.id, today).catch(() => null) : null,
    manages && !actor.supportSessionId ? trialInfo(actor).catch(() => null) : null,
    c.has("marketplace.view") || c.has("marketplace.manage") ? marketplaceAccessOf(university.id).catch(() => null) : null,
    myNotifications(actor, 10).catch(() => []),
    // Staff with no notifications to choose from don't get a link to an empty page.
    manages
      ? true
      : getPreferences(actor, actor.userId).then(
          (p) => p.rows.length > 0,
          () => false,
        ),
  ]);
  const badges: Partial<Record<"people" | "marketplace" | "settings", ShellAreaBadge>> = {};
  if (waiting > 0) badges.people = { kind: "count", count: waiting, label: `${waiting} paid and waiting for a seat` };
  if (access?.state === "paused") badges.marketplace = { kind: "danger", label: "Zinny has paused your selling" };
  const trialEnding = !!trial?.inTrial && trial.daysLeft !== null && trial.daysLeft <= 7;
  if (reminder || trialEnding) badges.settings = { kind: "warn", label: reminder ? "Your licence ends soon" : "Your free trial ends soon" };
  const areas = areasFor(actor, university.id, { counts: { "people/paid": waiting }, badges });
  // Looking inside holds the Institute Admin's grants but makes nothing: no create menu.
  const create = inspecting ? [] : createMenuFor(c).map((i) => ({ ...i, href: base + i.href }));

  const now = new Date();
  const active = actor.assignments.filter((a) => isActive(a, now));
  const roles = [...new Set(active.filter((a) => a.universityId === university.id).map((a) => a.label ?? ROLE_LABELS[a.role]))];
  const spaces = new Set(active.map((a) => a.universityId ?? "platform"));
  const links = [
    { label: "Your profile", href: here.app("/profile") },
    ...(notificationsLink ? [{ label: "My notifications", href: `${base}/settings/notifications` }] : []),
    // Teachers keep a public profile on the institute's website.
    ...(c.has("batch.teach") ? [{ label: "My public profile", href: `${base}/website/profile/me` }] : []),
    ...(isLearner ? [{ label: "Learner app", href: here.app("/learn") }] : []),
    // Only on Zinny's own address: an institute's own address knows no other institute.
    ...(spaces.size > 1 && here.base !== "" ? [{ label: "Switch institute", href: "/" }] : []),
  ];
  const columnHidden = (await cookies()).get("zinny-sb-admin")?.value === "1";
  const bannersRel = adminRel(requestedPath(), uni) ?? "";
  const banners = await AdminBanners({ uni, rel: bannersRel });

  async function logout() {
    "use server";
    await signOut();
    redirect("/login");
  }
  async function leaveSupport() {
    "use server";
    const sessionId = actor.supportSessionId;
    if (sessionId) await exitSupportMode(actor, sessionId);
    // Back on the panel with "Changes made in this session", roles given first.
    redirect(sessionId ? `/platform/support?left=${sessionId}` : "/platform");
  }

  const bars = (
    <>
      <ImpersonationBanner slug={uni} variant="bar" />
      {inspecting && (
        <LookInsideBar
          institute={university.name}
          universityId={university.id}
          endsAt={inspecting.expiresAt.toISOString()}
          minutes={Math.max(0, Math.ceil((inspecting.expiresAt.getTime() - now.getTime()) / 60_000))}
          leave={leaveInspectAction}
        />
      )}
      {actor.supportSessionId && (
        <ShellBar
          tone="gold"
          label="Support mode"
          actions={
            <>
              <Link href="/platform" className="shell-bar-button">
                <ActionIcon name="back" />
                Zinny team panel
              </Link>
              <form action={leaveSupport} className="inline-flex">
                <button className="shell-bar-button">
                  <ActionIcon name="close" />
                  Leave support mode
                </button>
              </form>
            </>
          }
        >
          You are in support mode at <b>{university.name}</b>. Everything you do here is logged with your name.
        </ShellBar>
      )}
    </>
  );

  return (
    <AppBaseProvider base={here.base}>
      <AppShell
        panel="admin"
        base={base}
        areas={areas}
        columnHidden={columnHidden}
        columnCookie="zinny-sb-admin"
        logo={<InstituteMark name={university.name} logoUrl={university.branding.logoUrl} />}
        homeLabel={`${university.name} home`}
        orgName={university.name}
        bars={bars}
        banners={banners}
        bannersRel={bannersRel}
        // Looking inside allows this one action: it only reads (LOOK_INSIDE_READ_ACTIONS in src/server/context.ts).
        loadBanners={bannersAction.bind(null, uni)}
        create={create}
        updates={notes.map((n) => ({ id: n.id, title: n.title, body: n.body, when: formatRelative(n.createdAt, { timeZone: university.timezone }), unread: !n.readAt }))}
        help={{ lines: ["Find any page, student or course with Ctrl K, or press /.", "Something not working? Our support team answers within a working day."], email: "support@zinny.in" }}
        account={{ name: actor.name, email: actor.email, roles: roles.join(", "), links, signOut: logout }}
        commands={shellCommands(base, areas, create, "Create")}
        searchUrl={`${base}/search`}
        recentKey={`zinny.palette.admin.${university.id}`}
      >
        {children}
      </AppShell>
    </AppBaseProvider>
  );
}
