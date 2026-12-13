"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { BarButton, ShellBar } from "@/components/app-shell/bars";
import { ActionIcon } from "@/components/action-icons";
import { openInInstituteHref } from "../lib/support-links";

/** Whole minutes left, never below 0. */
const minutesLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 60_000));

/** The page below /admin from the browser's path ("/demo/admin/users/x" or "/admin/users/x" → "/users/x"). */
function belowAdmin(pathname: string): string {
  const segs = pathname.split("/").filter(Boolean);
  const at = segs.indexOf("admin");
  return at < 0 ? "" : `/${segs.slice(at + 1).join("/")}`;
}

/**
 * The info bar while a Zinny team member looks inside an institute (docs/v2/admin-redesign.md
 * 3.5 and 6.6): "You're looking inside Demo Institute, read only. Ends in 28 min.", with
 * "Make changes in support mode" (the start sheet, landing back on this page) and Leave.
 *
 * Forms on the page are stopped here, with a note, so nobody wonders whether a change saved.
 * The server refuses them anyway (the proxy and spaceContext refuse every write while looking
 * inside, src/server/security/look-inside.ts), so this is only for clarity. `minutes` is the server's count when the page was made, so the
 * first render matches; the browser keeps it current from `endsAt`.
 */
export function LookInsideBar({ institute, universityId, endsAt, minutes, leave }: { institute: string; universityId: string; endsAt: string; minutes: number; leave: () => Promise<void> }) {
  const pathname = usePathname();
  const [left, setLeft] = useState(minutes);
  const [blocked, setBlocked] = useState(false);
  const until = Date.parse(endsAt);

  useEffect(() => {
    const tick = () => setLeft(minutesLeft(until, Date.now()));
    tick();
    const t = setInterval(tick, 20_000);
    return () => clearInterval(t);
  }, [until]);

  useEffect(() => {
    const onSubmit = (e: SubmitEvent) => {
      if ((e.target as HTMLElement).closest("[data-inspect-exit]")) return;
      // Searching and filtering only read: a GET form is fine.
      if ((e.target as HTMLFormElement).method?.toLowerCase() === "get") return;
      e.preventDefault();
      e.stopPropagation();
      setBlocked(true);
    };
    document.addEventListener("submit", onSubmit, true);
    return () => document.removeEventListener("submit", onSubmit, true);
  }, []);

  useEffect(() => {
    if (!blocked) return;
    const t = setTimeout(() => setBlocked(false), 5000);
    return () => clearTimeout(t);
  }, [blocked]);

  return (
    <ShellBar
      tone="info"
      label="Looking inside, read only"
      actions={
        <>
          <a href={openInInstituteHref(universityId, belowAdmin(pathname))} className="shell-bar-button">
            <ActionIcon name="support" />
            Make changes in support mode
          </a>
          <form action={leave} data-inspect-exit className="inline-flex">
            <BarButton icon="signOut" type="submit">
              Leave
            </BarButton>
          </form>
        </>
      }
    >
      {blocked ? (
        <b>Read only: that wasn&apos;t saved.</b>
      ) : (
        <>
          You&apos;re looking inside <b>{institute}</b>, read only. {left > 0 ? `Ends in ${left} min.` : "It has ended: reload to leave."}
        </>
      )}
    </ShellBar>
  );
}
