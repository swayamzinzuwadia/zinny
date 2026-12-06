import { BarLink, DismissibleBar } from "@/components/app-shell/bars";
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

const onPlanPages = (area: string, path: string) => (area === "home" && path === "/admin") || path === "/admin/settings/seats" || path.startsWith("/admin/settings/seats/");

/**
 * The trial countdown (adminBanners slot, key `trial`), for people who run a self-signed
 * institute in its free trial. A full banner on Home and Plan and usage only; in the trial's
 * last 7 days a slim bar above the top bar on every other page, which can be hidden for 24
 * hours. Nothing for anyone else, after a plan is paid, in support mode, or for institutes the
 * Zinny team set up.
 */
export async function TrialBannerSlot({ actor, area, path, href, university }: AdminBannerProps) {
  if (actor.supportSessionId) return null;
  const t = await trialInfo(actor);
  if (!t?.inTrial || t.daysLeft === null || !t.trialEndsAt) return null;
  const line = trialLine(t.daysLeft, t.trialEndsAt);
  const choose = href("/admin/choose-plan");
  if (onPlanPages(area, path)) {
    return (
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
  }
  if (t.daysLeft > 7) return null;
  return (
    <DismissibleBar storageKey={`zinny-trial-bar-${university.id}`} tone="warn" actions={<BarLink href={choose} icon="forward">Choose a plan</BarLink>}>
      {line}
    </DismissibleBar>
  );
}
