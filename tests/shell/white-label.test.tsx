/**
 * White label in the shell (admin redesign 6.6, part 5): a white-label institute's admin panel
 * carries its own mark (logo or monogram) on the rail, and no Zinny mark anywhere: not on the
 * rail, not in the bars, not in the menus. The Zinny team panel keeps the Zinny mark.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { isValidElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { closeDb } from "@/db/client";
import type { Actor } from "@/server/authz/engine";
import { createSession, sessionCookieName } from "@/server/auth/session";
import { SITE_HEADERS } from "@/server/site/hosts";
import { clearSiteCache } from "@/server/site/resolve";
import { grant, makeUser } from "../fixtures";
import { cookieJar } from "../identity/helpers";
import { makeWhiteLabel, zinnyTeam } from "../site/fixtures";

const browser = vi.hoisted(() => ({
  jar: null as null | { get(name: string): { value: string } | undefined },
  site: null as null | Record<string, string>,
}));
vi.mock("next/headers", () => ({
  cookies: async () => browser.jar ?? { get: () => undefined },
  headers: async () => new Headers(browser.site ?? {}),
}));

const { default: AdminLayout } = await import("@/app/[uni]/admin/layout");
const { AppShell } = await import("@/components/app-shell/shell");
const { InstituteMark, ZinnyMark } = await import("@/components/app-shell/marks");
const { Logo, LogoMark } = await import("@/components/ui");

const client = { ip: "10.47.0.2", userAgent: "Mozilla/5.0 (X11; Linux x86_64) Firefox/140.0" };
let team: Actor;

beforeAll(async () => {
  team = await zinnyTeam();
});
beforeEach(() => {
  browser.jar = null;
  browser.site = null;
  clearSiteCache();
});
afterAll(async () => {
  clearSiteCache();
  await closeDb();
});

/** Every element of this type in a tree as the layout returned it (props as given, not rendered). */
function elementsOf(node: unknown, type: unknown): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) return node.flatMap((n) => elementsOf(n, type));
  if (!isValidElement(node)) return [];
  const el = node as ReactElement<Record<string, unknown>>;
  const inProps = Object.entries(el.props).flatMap(([k, v]) => (k === "children" || isValidElement(v) || Array.isArray(v) ? elementsOf(v, type) : []));
  return [...(el.type === type ? [el] : []), ...inProps];
}

describe("a white-label institute's admin panel", () => {
  it("has the institute's own mark on the rail and no Zinny mark in its tree", async () => {
    const wl = await makeWhiteLabel(team, "Sunrise Academy");
    const admin = await makeUser("Wl Admin");
    await grant(admin.id, "institute_admin", { universityId: wl.uni.id });
    browser.site = { [SITE_HEADERS.university]: wl.uni.id, [SITE_HEADERS.host]: wl.address.hostname, [SITE_HEADERS.purpose]: "both" };
    const s = await createSession(admin.id, "password", client);
    browser.jar = cookieJar({ [sessionCookieName()]: s.token });

    const tree = await AdminLayout({ children: null, params: Promise.resolve({ uni: wl.uni.slug }) });
    const [shell] = elementsOf(tree, AppShell);
    expect(shell).toBeDefined();
    const logo = shell.props.logo as ReactElement<{ name: string }>;
    expect(logo.type).toBe(InstituteMark);
    expect(logo.props.name).toBe("Sunrise Academy");
    for (const zinny of [ZinnyMark, Logo, LogoMark]) expect(elementsOf(tree, zinny)).toEqual([]);
    // The mark itself: the monogram, with no image of Zinny's.
    const html = renderToStaticMarkup(logo);
    expect(html).toContain("SA");
    expect(html).not.toMatch(/zinny/i);
    // And the menus' words never name Zinny.
    const areas = shell.props.areas as { label: string; pages: { label: string }[] }[];
    expect(areas.flatMap((a) => [a.label, ...a.pages.map((p) => p.label)]).filter((l) => /zinny/i.test(l))).toEqual([]);
  });
});
