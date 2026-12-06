/**
 * The course page's Marketplace line (adminCourseSummary.marketplace, admin redesign part 7). It
 * replaces the course's Marketplace tab: how the course sells, and "Sell on the marketplace",
 * which opens the New listing sheet with this course filled in. Selling itself is done in the
 * Marketplace area, its one home (4.13).
 */
import type { CourseSummaryLine, CourseSummaryProps } from "@/contracts/module";
import { formatMoney } from "@/components/format";
import { can, marketplaceAccessOf } from "@/server/core";
import { courseListingSummary } from "../area";

export async function marketplaceCourseLines({ actor, course, href }: CourseSummaryProps): Promise<CourseSummaryLine[]> {
  const universityId = actor.universityId;
  if (!universityId) return [];
  const [{ state }, s] = await Promise.all([marketplaceAccessOf(universityId), courseListingSummary(actor, course.id).catch(() => null)]);
  if (!s) return [];
  const sells = can(actor, "marketplace.manage", { universityId, departmentIds: [course.departmentId] });
  if (state !== "approved" && state !== "paused") {
    return [{ key: "marketplace", label: "Marketplace", value: "Not selling", hint: "Your institute sells on the marketplace once Zinny approves it.", href: href("/admin/marketplace/seller"), link: "See seller status" }];
  }
  const noun = s.listings === 1 ? "listing" : "listings";
  const value = s.listings === 0 ? "Not on the marketplace" : state === "paused" ? `${s.listings} ${noun}, off sale` : `${s.onSale} of ${s.listings} ${noun} on sale`;
  const hint = s.orders ? `${formatMoney(s.netPaise)} net sales from ${s.orders} ${s.orders === 1 ? "order" : "orders"}, before GST` : undefined;
  if (sells && state === "approved") {
    return [{ key: "marketplace", label: "Marketplace", value, hint, href: href(`/admin/marketplace/listings?sheet=new-listing&course=${course.id}`), link: "Sell on the marketplace" }];
  }
  return [{ key: "marketplace", label: "Marketplace", value, hint: hint ?? (state === "paused" ? "Zinny has paused your selling." : undefined), href: href("/admin/marketplace/listings"), link: "See listings" }];
}
