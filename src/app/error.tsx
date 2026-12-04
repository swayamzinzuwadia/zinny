"use client";

import Link from "next/link";
import { useEffect } from "react";
import { buttonClass } from "@/components/ui";
import { display } from "@/modules/marketing/fonts";

/**
 * A page that failed while loading, anywhere without an error page of its own, with a retry.
 * It shows on Zinny's address and on an institute's own alike, and this boundary can't know
 * which (it sits above every layout, and the host isn't read on the client), so it carries
 * no one's name or logo: plain words and a way back to this address's home.
 */
export default function RootError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className={`display-headings flex min-h-dvh flex-col bg-canvas px-5 py-8 text-ink sm:px-10 ${display.variable}`}>
      <div className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center py-16">
        <h1 className="text-[clamp(2.2rem,5vw,3.4rem)] leading-[1.05] tracking-[-0.02em]">This page didn&apos;t load</h1>
        <p className="mt-4 text-[17px] leading-relaxed text-ink/75">
          Something went wrong on our side, and nothing you did caused it. Try again, and if it keeps happening, come back in a few minutes.
        </p>
        {error.digest && <p className="mt-3 text-[13px] text-muted">Reference: {error.digest}</p>}
        <div className="mt-8 flex flex-wrap gap-3">
          <button type="button" onClick={reset} className={buttonClass("primary")}>
            Try again
          </button>
          <Link href="/" className={buttonClass("secondary")}>
            Go to the home page
          </Link>
        </div>
      </div>
    </main>
  );
}
