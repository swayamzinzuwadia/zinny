import { unstable_rethrow } from "next/navigation";
import type { AdminArea, AdminBannerProps } from "@/contracts/module";
import { locate } from "@/server/authz/area-map";
import { AREAS } from "@/server/authz/menu";
import { spaceContext } from "@/server/context";
import { todayIn } from "@/server/lib/dates";
import { adminBanners } from "@/server/registry";
import { hrefs } from "@/server/site/context";

/**
 * The adminBanners slot (contracts.md section 3) for one admin page: each banner learns the
 * page's area and path. A banner shows as a full banner above the page, or as a bar above the
 * top bar; each decides from `area` and `path`. One that fails shows nothing, and never
 * breaks the page. The layout draws them for the page it was asked for, and the shell asks
 * again (bannersAction) when the browser moves to another page, since a layout isn't drawn
 * again then. `rel` is the page's path below /admin: "" for Home, "/users/students".
 */
export async function AdminBanners({ uni, rel: asked }: { uni: string; rel: string }) {
  const { actor, university, isAdminUser } = await spaceContext(uni);
  if (!isAdminUser) return null;
  // Only a path inside the panel: anything else is Home.
  const rel = /^(\/[\w.~%-]+)*$/.test(asked) ? asked : "";
  const area: AdminArea = (locate(AREAS, rel)?.area.key ?? "home") as AdminArea;
  const entries = adminBanners(actor, university.id, area);
  if (entries.length === 0) return null;
  const here = await hrefs(uni);
  const props: AdminBannerProps = { uni, href: here.app, actor, university, area, path: `/admin${rel}`, today: todayIn(university.timezone) };
  const shown = await Promise.all(
    entries.map(async (b) => {
      try {
        // Rendered here, so one banner that throws shows nothing instead of breaking the page.
        return { key: b.key, node: await b.component(props) };
      } catch (e) {
        unstable_rethrow(e);
        console.error(`[slots] adminBanners.${b.key} failed:`, e);
        return { key: b.key, node: null };
      }
    }),
  );
  return (
    <>
      {shown.map((s) => (
        <div key={s.key} className="contents" data-banner={s.key}>
          {s.node}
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
