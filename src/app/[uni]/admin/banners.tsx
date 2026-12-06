import { unstable_rethrow } from "next/navigation";
import { BannerIn } from "@/components/app-shell/banners";
import type { AdminArea, AdminBannerProps } from "@/contracts/module";
import { locate } from "@/server/authz/area-map";
import { AREAS } from "@/server/authz/menu";
import { spaceContext } from "@/server/context";
import { todayIn } from "@/server/lib/dates";
import { adminBanners } from "@/server/registry";
import { hrefs } from "@/server/site/context";

/**
 * The adminBanners slot (contracts.md section 3), drawn once for the panel by its layout. The
 * server decides who sees each banner (its action, and the banner's own reads); the browser
 * decides where: an entry placed in some areas (`where`) shows only there (`BannerIn`), and a
 * banner that is a full banner on some pages and a bar elsewhere returns `PlacedBanner`, which
 * picks for the page on screen. So moving between pages costs no trip to the server and
 * nothing jumps before the page arrives. `area` and `path` are the page the layout was drawn
 * for; `rel` is that page's path below /admin: "" for Home, "/users/students". One that fails
 * shows nothing, and never breaks the page.
 */
export async function AdminBanners({ uni, rel: asked }: { uni: string; rel: string }) {
  const { actor, university, isAdminUser } = await spaceContext(uni);
  if (!isAdminUser) return null;
  // Only a path inside the panel: anything else is Home.
  const rel = /^(\/[\w.~%-]+)*$/.test(asked) ? asked : "";
  const area: AdminArea = (locate(AREAS, rel)?.area.key ?? "home") as AdminArea;
  const entries = adminBanners(actor, university.id);
  if (entries.length === 0) return null;
  const here = await hrefs(uni);
  const props: AdminBannerProps = { uni, href: here.app, actor, university, area, path: `/admin${rel}`, today: todayIn(university.timezone) };
  const shown = await Promise.all(
    entries.map(async (b) => {
      try {
        // Rendered here, so one banner that throws shows nothing instead of breaking the page.
        return { key: b.key, where: b.where, node: await b.component(props) };
      } catch (e) {
        unstable_rethrow(e);
        console.error(`[slots] adminBanners.${b.key} failed:`, e);
        return { key: b.key, where: b.where, node: null };
      }
    }),
  );
  return (
    <>
      {shown
        .filter((s) => s.node)
        .map((s) => (
          <div key={s.key} className="contents" data-banner={s.key}>
            <BannerIn areas={s.where === "everywhere" ? null : typeof s.where === "string" ? [s.where] : s.where}>{s.node}</BannerIn>
          </div>
        ))}
    </>
  );
}

/**
 * The page's path below /admin from the path a request asked for: "/demo/admin/users/x" on
 * Zinny's address, "/admin/users/x" on the institute's own, either way "/users/x". Null when it
 * isn't an admin page.
 */
export function adminRel(requested: string | null, slug: string): string | null {
  if (!requested) return null;
  const segs = requested.split("?")[0].split("/").filter(Boolean);
  // The slug path on Zinny's address (or as the proxy rewrote the short one), else the short path.
  const at = segs[0] === slug && segs[1] === "admin" ? 2 : segs[0] === "admin" ? 1 : -1;
  if (at < 0) return null;
  const rest = segs.slice(at);
  return rest.length ? `/${rest.join("/")}` : "";
}
