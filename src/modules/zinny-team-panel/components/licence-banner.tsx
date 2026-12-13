import { PlacedBanner } from "@/components/app-shell/banners";
import { barHidden } from "@/components/app-shell/bar-hidden";
import { BarLink, DismissibleBar } from "@/components/app-shell/bars";
import { PLAN_PAGES } from "@/components/app-shell/placement";
import { Banner } from "@/components/banner";
import type { AdminBannerProps } from "@/contracts/module";
import { ButtonLink } from "@/components/ui";
import { formatDate } from "../lib/format";
import { ownLicenceReminder } from "../services/universities";

/** "Your licence ends on 12 Dec 2026, 6 days left." */
export function licenceLine(endText: string, daysLeft: number): string {
  if (daysLeft < 0) return `Your licence ended on ${endText}.`;
  if (daysLeft === 0) return `Your licence ends today, ${endText}.`;
  return `Your licence ends on ${endText}, ${daysLeft} day${daysLeft === 1 ? "" : "s"} left.`;
}

/**
 * The licence reminder (adminBanners slot, key `licence`), for an institute's owners and
 * admins while their licence ends within 30 days or has ended. A full banner on Home and Plan
 * and usage only; in its last 7 days, and after it ends, a slim warn bar above the top bar on
 * every other page, which can be hidden for 24 hours. "Renew licence" opens Plan and usage.
 * Both forms come down once; the shell shows the one for the page on screen (`PlacedBanner`).
 */
export async function LicenceBannerSlot({ actor, university, today, href }: AdminBannerProps) {
  const reminder = await ownLicenceReminder(actor, university.id, today);
  if (!reminder) return null;
  const endText = formatDate(reminder.endDate);
  const line = licenceLine(endText, reminder.daysLeft);
  const renew = href("/admin/settings/seats");
  const ended = reminder.daysLeft < 0;
  const key = `zinny-licence-bar-${university.id}`;
  const full = (
    <div className="shell-banner">
      <Banner
        tone={ended ? "danger" : "warn"}
        title={line}
        actions={
          // On Plan and usage itself the button would open the page you are on.
          <PlacedBanner
            fullOn={["/settings/seats"]}
            full={null}
            bar={
              <ButtonLink href={renew} size="sm" variant={reminder.level.urgent ? "primary" : "secondary"} icon="forward">
                Renew licence
              </ButtonLink>
            }
          />
        }
      >
        {ended ? "Renew it to keep your institute open to students." : "Renew before then so students and staff keep their access."}
      </Banner>
    </div>
  );
  const bar =
    reminder.daysLeft > 7 || (await barHidden(key)) ? null : (
      <DismissibleBar storageKey={key} tone="warn" actions={<BarLink href={renew} icon="forward">Renew licence</BarLink>}>
        {line}
      </DismissibleBar>
    );
  return <PlacedBanner fullOn={PLAN_PAGES} full={full} bar={bar} />;
}
