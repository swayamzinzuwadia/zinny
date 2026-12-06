import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AdminNav } from "@/components/admin-nav";
import { AppBaseProvider } from "@/components/app-base";
import { CollapsibleAside, SidebarToggle } from "@/components/collapsible-sidebar";
import { modeFromCookie } from "@/components/sidebar-mode";
import { PageTrail, type TrailParent } from "@/components/page-trail";
import { SidebarAccount, SidebarLink } from "@/components/sidebar-account";
import { Logo, LogoMark } from "@/components/ui";
import { signOut } from "@/server/auth/session";
import { ACCESS_LABEL, menuFor } from "@/server/authz/menu";
import { can, isActive } from "@/server/authz/engine";
import { ROLE_LABELS } from "@/server/authz/roles";
import { spaceContext } from "@/server/context";
import { hasLeftInstitute } from "@/server/core";
import { hrefs, siteContext } from "@/server/site/context";
import { NoAccessHere } from "@/modules/identity/components/no-access";
import { exitSupportMode } from "@/server/services/support";
import { countArrivals } from "@/modules/connect/arrivals";
import { getPreferences } from "@/modules/notifications-delivery/service";
import { ImpersonationBanner } from "@/modules/zinny-team-panel/components/impersonation-banner";
import { TrialBanner } from "@/modules/onboarding/components/trial-banner";
import { LicenceBanner } from "@/modules/zinny-team-panel/components/licence-banner";
import { formatDate, todayIST } from "@/modules/zinny-team-panel/lib/format";
import { ownLicenceReminder } from "@/modules/zinny-team-panel/services/universities";
import { signOutHereAction } from "../../login/actions";

export default async function AdminLayout({ children, params }: { children: React.ReactNode; params: Promise<{ uni: string }> }) {
  const { uni } = await params;
  const { actor, university, isAdminUser, isLearner } = await spaceContext(uni);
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
  const menu = menuFor(actor, university.id);
  // How many paid on the website and have no seat yet. A failed count must never block the panel.
  const waiting = menu.some((s) => s.key === "arrivals") ? await countArrivals(actor).catch(() => 0) : 0;
  const sections = menu.map((s) => ({ ...s, access: ACCESS_LABEL[s.access], count: s.key === "arrivals" ? waiting : undefined }));
  // Every page below a menu item leads back to it; batches live inside courses.
  const items = sections.flatMap((s) => s.items).filter((i) => i.href !== "");
  const trail: TrailParent[] = items.map((i) => ({ prefix: i.href, href: i.href, label: i.label }));
  if (items.some((i) => i.href === "/products/courses")) trail.push({ prefix: "/products/batches", href: "/products/courses", label: "Courses" });
  const now = new Date();
  const roles = [
    ...new Set(actor.assignments.filter((a) => isActive(a, now) && a.universityId === university.id).map((a) => a.label ?? ROLE_LABELS[a.role])),
  ];
  // Staff with no notifications to choose from don't get a link to an empty page.
  const notificationsLink =
    can(actor, "settings.manage", { universityId: university.id }) ||
    (await getPreferences(actor, actor.userId).then(
      (p) => p.rows.length > 0,
      () => false,
    ));

  // Owners and admins are reminded when the Zinny licence is about to end. A failed read must never block the panel.
  const today = todayIST();
  const reminder = can(actor, "settings.manage", { universityId: university.id })
    ? await ownLicenceReminder(actor, university.id, today).catch(() => null)
    : null;
  const sidebarMode = modeFromCookie((await cookies()).get("zinny-sb-admin")?.value);

  async function logout() {
    "use server";
    await signOut();
    redirect("/login");
  }
  async function leaveSupport() {
    "use server";
    if (actor.supportSessionId) await exitSupportMode(actor, actor.supportSessionId);
    redirect("/platform");
  }

  const sidebar = (
    <div className="flex h-full flex-col">
      <Link href={base} aria-label={`${university.name} dashboard`} className="zs-head mb-6 block px-3 pt-1">
        <span className="zs-wide-only block">
          <Logo height={28} tone="cream" />
          <span className="mt-2 block truncate text-meta text-canvas/55">{university.name}</span>
        </span>
        <span className="zs-rail-only">
          <LogoMark size={32} />
        </span>
      </Link>
      <div className="sidebar-scroll -mr-2 flex-1 overflow-y-auto py-2 pr-1">
        <AdminNav base={base} sections={sections} />
      </div>
      <SidebarToggle />
      <SidebarAccount name={actor.name} roles={roles.join(", ")} logout={logout}>
        <SidebarLink href={here.app("/profile")}>Your profile</SidebarLink>
        {/* Staff reach their own "My notifications" here; admins also get the Settings item. */}
        {notificationsLink && <SidebarLink href={`${base}/settings/notifications`}>Notifications</SidebarLink>}
        {isLearner && (
          <SidebarLink href={here.app("/learn")}>
            Learner app
          </SidebarLink>
        )}
      </SidebarAccount>
    </div>
  );

  return (
    <AppBaseProvider base={here.base}>
      {/* The panel's body size. text-body alone fixes the line at 20 px for everything inside, which
          clips larger text not on a size token yet; leading-snug keeps it a ratio, about the tokens' own. */}
      <div className="min-h-dvh text-body leading-snug">
        <ImpersonationBanner slug={uni} />
        {actor.supportSessionId && (
          // Stays in view while scrolling, so nobody forgets they're inside someone else's institute.
          <div role="status" className="sticky top-0 z-30 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 bg-gold px-4 py-2 text-meta text-brand-deep">
            <span>
              You are in support mode at <span className="font-semibold">{university.name}</span>. Everything you do here is logged with your name.
            </span>
            <Link href="/platform" className="font-semibold underline underline-offset-2">
              Back to the Zinny team panel
            </Link>
            <form action={leaveSupport}>
              <button className="font-semibold underline underline-offset-2">Leave support mode</button>
            </form>
          </div>
        )}
        <div className="flex">
          {/* The aside is the full-height green column (flex stretch makes it as tall as the page); only its contents stick. */}
          <CollapsibleAside cookie="zinny-sb-admin" initial={sidebarMode}>
            {sidebar}
          </CollapsibleAside>
          <div className="min-w-0 flex-1">
            <details className="group border-b border-line bg-brand-deep md:hidden">
              <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3">
                <Logo height={26} tone="cream" />
                <span className="text-meta text-canvas/80">Menu</span>
              </summary>
              <div className="max-h-[75dvh] overflow-y-auto px-3 pb-4">{sidebar}</div>
            </details>
            {reminder && (
              <LicenceBanner
                endText={formatDate(reminder.endDate)}
                daysLeft={reminder.daysLeft}
                urgent={reminder.level.urgent}
                // Renewals are agreed with the Zinny team; the settings page is where an admin starts.
                renewHref={`${base}/settings`}
                today={today}
              />
            )}
            <TrialBanner uni={uni} actor={actor} />
            <main className="mx-auto max-w-[1280px] px-5 py-8 lg:px-10 lg:py-10">
              <PageTrail base={base} parents={trail} />
              {children}
            </main>
          </div>
        </div>
      </div>
    </AppBaseProvider>
  );
}
