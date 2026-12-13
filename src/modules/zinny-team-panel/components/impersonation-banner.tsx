import { ShellBar } from "@/components/app-shell/bars";
import { impersonationView } from "../services/accounts";
import { ReturnToPanel } from "./return-to-panel";

/**
 * Shown on every screen while a Zinny Super Admin is signed in as someone, so they can't
 * forget whose account they are in. Renders nothing for an ordinary session. `slug` is the
 * institute the screen belongs to, when it has one.
 *
 * In the panels' shell it is the ink bar above the top bar (`variant="bar"`, admin redesign
 * 6.6). Elsewhere (the learner app, the marketplace) it floats at the bottom of the window,
 * where it covers no navigation; on phones it sits above the learner app's tab bar.
 */
export async function ImpersonationBanner({ slug, variant = "float" }: { slug?: string; variant?: "float" | "bar" }) {
  const view = await impersonationView(slug);
  if (!view) return null;
  if (variant === "bar") {
    return (
      <ShellBar tone="ink" label="Signed in as someone" actions={<ReturnToPanel compact />}>
        You&apos;re signed in as <b>{view.name}</b> ({view.role}). Everything you do is recorded as them, with your name alongside.
      </ShellBar>
    );
  }
  return (
    <div
      role="status"
      data-impersonation-banner
      className="fixed inset-x-3 bottom-[5.25rem] z-[80] flex flex-wrap items-center justify-center gap-x-4 gap-y-2 rounded-2xl bg-ink px-4 py-2.5 text-center text-meta text-canvas shadow-lg sm:inset-x-0 sm:bottom-0 sm:rounded-none"
    >
      <span>
        You&apos;re signed in as <b>{view.name}</b> ({view.role}). Everything you do is recorded as them, with your name alongside.
      </span>
      <ReturnToPanel />
    </div>
  );
}
