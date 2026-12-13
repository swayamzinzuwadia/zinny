import Link from "next/link";
import { ButtonLabel, buttonClass, Logo } from "@/components/ui";
import { display } from "@/modules/marketing/fonts";

const frame = `display-headings flex min-h-dvh flex-col bg-canvas px-5 py-8 text-ink sm:px-10 ${display.variable}`;

function Body({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center py-16">
      <p className="text-[14px] font-medium text-muted">Page not found</p>
      <h1 className="mt-2 text-[clamp(2.2rem,5vw,3.4rem)] leading-[1.05] tracking-[-0.02em]">This page isn&apos;t here</h1>
      <p className="mt-4 text-[17px] leading-relaxed text-ink/75">
        The link may be old, or the page may have moved. Check the address, or start again from the home page.
      </p>
      <div className="mt-8 flex flex-wrap gap-3">
        <Link href="/" className={buttonClass("primary")}>
          <ButtonLabel>Go to the home page</ButtonLabel>
        </Link>
        {children}
      </div>
    </div>
  );
}

/**
 * Zinny's own not-found page: on brand, with a way back and the marketplace. Reads nothing of
 * the request, because the root not-found (src/app/not-found.tsx) is rendered into every
 * page's tree, static and ISR pages included.
 */
export function PlatformNotFound() {
  return (
    <main className={frame}>
      <Link href="/" aria-label="Zinny home" className="inline-flex w-fit rounded-lg">
        <Logo height={30} />
      </Link>
      <Body>
        <Link href="/marketplace" className={buttonClass("secondary")}>
          <ButtonLabel icon="forward">Browse the marketplace</ButtonLabel>
        </Link>
      </Body>
    </main>
  );
}

/** The same on an institute's own address: no one's logo, no marketplace, a way back to that address's home. */
export function AddressNotFound() {
  return (
    <main className={frame}>
      <Body>{null}</Body>
    </main>
  );
}
