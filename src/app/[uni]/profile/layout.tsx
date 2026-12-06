import Link from "next/link";
import { Logo } from "@/components/ui";
import { spaceContext } from "@/server/context";
import { hrefs } from "@/server/site/context";
import { marketplaceAccess } from "@/modules/marketplace/service";
import { AppBaseProvider } from "@/components/app-base";
import { learnTabProps } from "../learn/chrome";
import { LearnBottomBar, LearnTabs } from "../learn/nav";
import { learnView, marketplaceFor } from "../learn/view";

/**
 * The profile page is shared by the admin panel and the learner app, so it has its own
 * simple frame with a way back to whichever app the person uses (both, for some). A learner
 * keeps the learner app's tabs (and its tab bar on phones), so the profile feels part of it.
 */
export default async function ProfileLayout({ children, params }: { children: React.ReactNode; params: Promise<{ uni: string }> }) {
  const { uni } = await params;
  const { actor, university, isAdminUser, isLearner, isParent } = await spaceContext(uni);
  const view = learnView(actor, isParent);
  // A parent's learner app is one page, so it has no tabs to show here.
  const tabs = isLearner && !isAdminUser && view !== "parent";
  // A white-label institute's app has no marketplace (core marketplaceVisible).
  const shop = tabs ? await marketplaceFor(university, view) : null;
  const shopper = shop ? (await marketplaceAccess(actor.userId)).canShop : false;
  const here = await hrefs(uni);
  const base = here.app("/learn");
  const tabProps = learnTabProps({ base, view, shop, shopper });
  return (
    <AppBaseProvider base={here.base}>
      {/* The body size, with its line height as a ratio (leading-snug) rather than text-body's fixed 20 px. */}
      <div className={tabs ? "min-h-dvh pb-28 text-body leading-snug sm:pb-16" : "min-h-dvh pb-16 text-body leading-snug"}>
        <div className="mx-auto max-w-4xl px-4 sm:px-6">
          <header className="flex items-center justify-between gap-3 py-5">
            <Link href={isAdminUser ? here.app("/admin") : isLearner ? base : "/"} className="flex min-w-0 items-center gap-3">
              <span className="shrink-0">
                <Logo height={28} />
              </span>
              <span className="min-w-0 truncate border-l border-line pl-3 text-meta text-muted">{university.name}</span>
            </Link>
            <nav className="flex shrink-0 items-center gap-4 text-body">
              {isAdminUser && (
                <Link href={here.app("/admin")} className="text-brand hover:underline">
                  Admin panel
                </Link>
              )}
              {isLearner && (
                // On phones a learner has the tab bar instead.
                <Link href={base} className={tabs ? "hidden text-brand hover:underline sm:inline" : "text-brand hover:underline"}>
                  Learner app
                </Link>
              )}
            </nav>
          </header>
          {tabs && <LearnTabs {...tabProps} className="-mt-2 mb-6 hidden sm:block" />}
          <main>{children}</main>
        </div>
        {tabs && <LearnBottomBar {...tabProps} />}
      </div>
    </AppBaseProvider>
  );
}
