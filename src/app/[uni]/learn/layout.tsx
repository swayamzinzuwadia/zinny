import Link from "next/link";
import { redirect } from "next/navigation";
import { AppBaseProvider } from "@/components/app-base";
import { PageTrail } from "@/components/page-trail";
import { Logo } from "@/components/ui";
import { signOut } from "@/server/auth/session";
import { spaceContext } from "@/server/context";
import { hasLeftInstitute } from "@/server/core";
import { hrefs, siteContext } from "@/server/site/context";
import { NoAccessHere } from "@/modules/identity/components/no-access";
import { welcomeFor } from "@/modules/connect/first-visit";
import { hasLiveSeat, marketplaceAccess } from "@/modules/marketplace/service";
import { hasInvoices } from "@/modules/payments/invoices";
import { stopViewAsAction } from "@/modules/zinny-team-panel/actions";
import { AccountMenu, type AccountLink } from "./account-menu";
import { LeftNotice } from "./left-notice";
import { LEARN_PARENTS, LearnBottomBar, LearnTabs } from "./nav";
import { marketplaceFor, learnView } from "./view";
import { signOutHereAction } from "../../login/actions";
import { ViewAsBar } from "./view-as-bar";
import { FirstVisitScreen } from "./welcome/screen";
import { ImpersonationBanner } from "@/modules/zinny-team-panel/components/impersonation-banner";

export default async function LearnLayout({ children, params }: { children: React.ReactNode; params: Promise<{ uni: string }> }) {
  const { uni } = await params;
  const { actor, university, isLearner, isAdminUser, isParent } = await spaceContext(uni);
  const here = await hrefs(uni);
  if (!isLearner) {
    // A student the institute has marked as left is told so plainly, rather than bounced away or shown an error.
    const left =
      !isAdminUser &&
      (await hasLeftInstitute(actor).catch((e) => {
        console.error(`[learn] couldn't check whether the student has left: ${(e as Error)?.name ?? "Error"}`);
        return false;
      }));
    if (left) {
      async function leave() {
        "use server";
        await signOut();
        redirect("/login");
      }
      return <LeftNotice institute={university.name} name={actor.name} logout={leave} />;
    }
    if (isAdminUser) redirect(here.app("/admin"));
    // On Zinny's address, the space picker. On the institute's own address "/" is its website
    // or this app's home, so the page says plainly that this account has no access here.
    if ((await siteContext()).kind === "institute") return <NoAccessHere institute={university.name} email={actor.email} signOut={signOutHereAction} />;
    redirect("/");
  }

  // A student who came from the institute's website does their first visit before anything
  // else: every learner page shows it until it is done, so it can't be stepped around.
  // If even the student's own record can't be read, the page goes on (and says so in the log)
  // rather than locking them out of their classes.
  const welcome = await welcomeFor(actor).catch((e) => {
    console.error(`[learn] couldn't check the first visit: ${(e as Error)?.name ?? "Error"}`);
    return null;
  });
  if (welcome) return <FirstVisitScreen uni={uni} actor={actor} welcome={welcome} />;

  const view = learnView(actor, isParent);
  // Someone who only bought from this institute: its space is just the way into those purchases.
  const buyerOnly = view === "buyer";
  const [shop, { canShop: shopper }, invoices, buyerLive] = await Promise.all([
    // Null inside a white-label institute's app: no marketplace there (core marketplaceVisible).
    marketplaceFor(university, view),
    marketplaceAccess(actor.userId),
    view === "parent" ? false : hasInvoices(actor),
    // A buyer with a seat in a live batch also gets the timetable, where their classes and join links are.
    buyerOnly ? hasLiveSeat(actor.userId, university.id) : false,
  ]);
  const canShop = shopper && shop !== null;
  const base = here.app("/learn");

  async function logout() {
    "use server";
    await signOut();
    redirect("/login");
  }

  // On phones the tab bar holds four sections, so the rest live in this menu; wider screens show them as tabs.
  const links: AccountLink[] = [
    ...(view === "student"
      ? [
          // Same order as the tabs on wider screens.
          { href: `${base}/assignments`, label: "Assignments", phoneOnly: true },
          { href: `${base}/tests`, label: "Tests", phoneOnly: true },
          { href: `${base}/polls`, label: "Polls", phoneOnly: true },
          { href: `${base}/leaderboard`, label: "Leaderboard", phoneOnly: true },
          { href: `${base}/certificates`, label: "Certificates", phoneOnly: true },
          ...(canShop && shop
            ? [
                { href: shop.library, label: "My library", phoneOnly: true },
                { href: shop.browse, label: "Marketplace", phoneOnly: true },
              ]
            : []),
        ]
      : []),
    // Institute courses are free for their students, so most learners never have an invoice.
    ...(invoices ? [{ href: `${base}/invoices`, label: "Invoices" }] : []),
    // A parent gets no notifications of their own to set up yet.
    ...(view === "parent" ? [] : [{ href: `${base}/settings/notifications`, label: "Notification settings" }]),
    { href: here.app("/profile"), label: "Your profile" },
    ...(isAdminUser ? [{ href: here.app("/admin"), label: "Admin panel" }] : []),
  ];

  return (
    <AppBaseProvider base={here.base}>
      <div className={view === "parent" ? "min-h-dvh pb-12" : "min-h-dvh pb-28 sm:pb-12"}>
        <ImpersonationBanner slug={uni} />
        {actor.viewedBy && <ViewAsBar name={actor.name} stop={stopViewAsAction} />}
        <header data-learn-chrome className={`sticky z-30 border-b border-line/70 bg-canvas/85 backdrop-blur-md ${actor.viewedBy ? "top-9" : "top-0"}`}>
          <div className="mx-auto flex max-w-6xl items-center gap-4 px-4 py-3 sm:gap-6 sm:px-6">
            <Link href={buyerOnly && shop ? shop.library : base} className="flex min-w-0 items-center gap-3">
              <span className="shrink-0">
                <Logo height={26} />
              </span>
              <span className="min-w-0 max-w-[11rem] truncate border-l border-line pl-3 text-[13px] text-muted">{university.name}</span>
            </Link>
            <div className="ml-auto flex shrink-0 items-center gap-3 text-[13px]">
              {isAdminUser && (
                <Link className="hidden rounded-full px-3 py-1.5 text-brand ring-1 ring-line hover:bg-surface sm:inline-block" href={here.app("/admin")}>
                  Admin panel
                </Link>
              )}
              <AccountMenu name={actor.name} email={actor.email} links={links} logout={logout} />
            </div>
          </div>
          {/* The sections get a row of their own: next to the logo, nine tabs don't fit a laptop screen. */}
          <div className="mx-auto hidden max-w-6xl px-4 pb-2.5 sm:block sm:px-6">
            <LearnTabs base={base} view={view} canShop={canShop} buyerLive={buyerLive} shop={shop ?? undefined} />
          </div>
        </header>
        <div className="mx-auto max-w-6xl px-4 pt-6 sm:px-6 sm:pt-8">
          {!buyerOnly && (
            <div data-learn-chrome>
              <PageTrail base={base} parents={LEARN_PARENTS} />
            </div>
          )}
          <main>{children}</main>
        </div>
        <LearnBottomBar base={base} view={view} canShop={canShop} buyerLive={buyerLive} shop={shop ?? undefined} />
      </div>
    </AppBaseProvider>
  );
}
