import { PlacedBanner } from "@/components/app-shell/banners";
import { barHidden } from "@/components/app-shell/bar-hidden";
import { BarLink, DismissibleBar } from "@/components/app-shell/bars";
import { PLAN_PAGES } from "@/components/app-shell/placement";
import { Banner } from "@/components/banner";
import type { AdminBannerProps } from "@/contracts/module";
import { ButtonLink } from "@/components/ui";
import { formatDate } from "@/server/lib/dates";
import { trialInfo } from "../services/trial";

export function trialLine(daysLeft: number, trialEndsAt: string) {
  if (daysLeft <= 0) return "Your free trial ends today.";
  if (daysLeft === 1) return `Your free trial ends tomorrow, ${formatDate(trialEndsAt, { year: false })}.`;
  return `${daysLeft} days left in your free trial. It ends on ${formatDate(trialEndsAt, { year: false })}.`;
}

/**
 * The trial countdown (adminBanners slot, key `trial`), for people who run a self-signed
 * institute in its free trial. A full banner on Home and Plan and usage only; in the trial's
 * last 7 days a slim bar above the top bar on every other page, which can be hidden for 24
 * hours. Nothing for anyone else, after a plan is paid, in support mode, or for institutes the
 * Zinny team set up.
 */
export async function TrialBannerSlot({ actor, href, university }: AdminBannerProps) {
  if (actor.supportSessionId) return null;
  const t = await trialInfo(actor);
  if (!t?.inTrial || t.daysLeft === null || !t.trialEndsAt) return null;
  const line = trialLine(t.daysLeft, t.trialEndsAt);
  const choose = href("/admin/choose-plan");
  const key = `zinny-trial-bar-${university.id}`;
  const full = (
    <div className="shell-banner">
      <Banner
        tone="info"
        title={line}
        actions={
          <ButtonLink href={choose} size="sm" variant="secondary" icon="forward">
            Choose a plan
          </ButtonLink>
        }
      >
        Choose a plan before then so nothing stops.
      </Banner>
    </div>
  );
  const bar =
    t.daysLeft > 7 || (await barHidden(key)) ? null : (
      <DismissibleBar storageKey={key} tone="warn" actions={<BarLink href={choose} icon="forward">Choose a plan</BarLink>}>
        {line}
      </DismissibleBar>
    );
  // Both forms come down once; the shell shows the one for the page on screen.
  return <PlacedBanner fullOn={PLAN_PAGES} full={full} bar={bar} />;
}
