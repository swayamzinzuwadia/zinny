"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ButtonLabel, buttonClass, type ButtonVariant } from "@/components/ui";

/** Refreshes server data now and then, so "on now" and present counts stay current on a page left open. */
export function RefreshEvery({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, seconds * 1000);
    return () => clearInterval(t);
  }, [router, seconds]);
  return null;
}

/**
 * "Start class": a POST form that opens the meeting in a new tab (the server records the
 * start time first), then refreshes this page so it shows the class as started.
 */
export function StartClassButton({ action, startTime, size = "sm", variant = "primary", children }: { action: string; startTime: string; size?: "sm" | "md"; variant?: ButtonVariant; children?: ReactNode }) {
  const router = useRouter();
  return (
    <form method="post" action={action} target="_blank" onSubmit={() => setTimeout(() => router.refresh(), 1500)}>
      <input type="hidden" name="start" value={startTime} />
      <button type="submit" className={buttonClass(variant, size)} data-tone={variant === "gold" ? "gold" : undefined}>
        <ButtonLabel icon="play">{children ?? "Start class"}</ButtonLabel>
      </button>
    </form>
  );
}

/** Print the page as it is (the timetable's week, month or list). */
export function PrintButton({ label = "Print" }: { label?: string }) {
  return (
    <button type="button" onClick={() => window.print()} className={buttonClass("quiet", "md")}>
      <ButtonLabel icon="print">{label}</ButtonLabel>
    </button>
  );
}
