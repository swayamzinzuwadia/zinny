import Link from "next/link";
import { ButtonLabel, Card, buttonClass } from "@/components/ui";

export const inr = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

/** The institute's own header: its name, and "Go to my classes" once the visitor has enrolled. */
export function SiteHeader({ name, signedIn, goToClasses }: { name: string; signedIn: boolean; goToClasses: () => Promise<void> }) {
  return (
    <header className="border-b border-line bg-surface">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
        <Link href="/sample-website" className="flex min-w-0 items-center gap-3">
          <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand font-display text-[18px] text-canvas">
            {name.charAt(0)}
          </span>
          <span className="truncate font-display text-[19px] font-medium">{name}</span>
        </Link>
        {signedIn && (
          <form action={goToClasses}>
            <button type="submit" className={buttonClass("secondary", "sm")}>
              <ButtonLabel icon="open">Go to my classes</ButtonLabel>
            </button>
          </form>
        )}
      </div>
    </header>
  );
}

/** Shown instead of the site when SAMPLE_WEBSITE_API_KEY isn't set. */
export function NotConnected() {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-16">
      <Card>
        <h1 className="text-[1.6rem] leading-tight font-medium">The sample website isn&apos;t connected yet</h1>
        <p className="mt-3 text-[15px] text-muted">
          It needs a website key to talk to Zinny. Make one in Zinny under Settings, Website connection, then set it on the server as <code className="rounded bg-canvas px-1.5 py-0.5 text-[13px]">SAMPLE_WEBSITE_API_KEY</code> and
          restart. Use a live key to see students arrive; a test key saves nothing.
        </p>
      </Card>
    </main>
  );
}
