import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ActionIcon } from "@/components/action-icons";
import { ShellBar } from "@/components/app-shell/bars";
import { shellCommands } from "@/components/app-shell/commands";
import { ZinnyMark } from "@/components/app-shell/marks";
import { AppShell } from "@/components/app-shell/shell";
import { ActionForm } from "@/components/forms";
import { signOut } from "@/server/auth/session";
import { canPlatform } from "@/server/core";
import { platformContext } from "@/server/context";
import { leaveSupportAction } from "@/modules/zinny-team-panel/actions";
import { ImpersonationBanner } from "@/modules/zinny-team-panel/components/impersonation-banner";
import { isSuperAdmin, isZinnyTeam, platformAreasFor } from "@/modules/zinny-team-panel/lib/access";
import { PLATFORM_ROLE_LABELS, isPlatformRole } from "@/modules/zinny-team-panel/lib/constants";
import { timeUntil } from "@/modules/zinny-team-panel/lib/format";
import { platformActionsFor } from "@/modules/zinny-team-panel/lib/search-index";
import { activeSessions } from "@/modules/zinny-team-panel/services/support";

export const metadata = { title: { default: "Zinny team", template: "%s · Zinny team" } };

/** The Zinny team panel (PRD page 2): a separate super-admin panel, outside any university, in the same shell as the admin panel. */
export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  const actor = await platformContext();
  // People without a Zinny team role go back to the space picker.
  if (!isZinnyTeam(actor)) redirect("/");

  const areas = platformAreasFor(actor);
  const actions = platformActionsFor(actor);
  const now = new Date();
  const roles = [
    ...new Set(
      actor.assignments
        .filter((a) => a.scopeType === "platform" && a.startsAt <= now && (!a.endsAt || a.endsAt > now) && isPlatformRole(a.role))
        .map((a) => a.label ?? PLATFORM_ROLE_LABELS[a.role as keyof typeof PLATFORM_ROLE_LABELS]),
    ),
  ];
  const mine = canPlatform(actor, "platform.support_mode") ? (await activeSessions(actor)).filter((s) => s.staffUserId === actor.userId) : [];
  const columnHidden = (await cookies()).get("zinny-sb-platform")?.value === "1";

  async function logout() {
    "use server";
    await signOut();
    redirect("/login");
  }

  const bars = (
    <>
      <ImpersonationBanner variant="bar" />
      {mine.map((s) => (
        <ShellBar
          key={s.id}
          tone="gold"
          label="Support mode"
          actions={
            <>
              <a href={`/${s.slug}/admin`} className="shell-bar-button">
                <ActionIcon name="forward" />
                Go to {s.universityName}
              </a>
              <ActionForm action={leaveSupportAction} className="inline-flex">
                <input type="hidden" name="sessionId" value={s.id} />
                <button className="shell-bar-button">
                  <ActionIcon name="close" />
                  Leave support mode
                </button>
              </ActionForm>
            </>
          }
        >
          You are in support mode at <b>{s.universityName}</b>. It ends in {timeUntil(s.expiresAt)} unless you leave first.
        </ShellBar>
      ))}
    </>
  );

  return (
    <AppShell
      panel="platform"
      base="/platform"
      areas={areas}
      columnHidden={columnHidden}
      columnCookie="zinny-sb-platform"
      logo={<ZinnyMark />}
      homeLabel="Zinny team home"
      orgName="Zinny team"
      bars={bars}
      // The panel's own Create items: the actions that make something new.
      create={actions.filter((a) => a.key === "institute" || a.key === "invoice")}
      help={{ lines: ["Find any page, institute or person with Ctrl K, or press /."] }}
      account={{ name: actor.name, email: actor.email, roles: roles.join(", "), links: isSuperAdmin(actor) ? [{ label: "Members and roles", href: "/platform/team" }] : [], signOut: logout }}
      commands={shellCommands("/platform", areas, actions, "Actions")}
      searchUrl="/platform/search"
      recentKey="zinny.palette.platform"
    >
      {children}
    </AppShell>
  );
}
