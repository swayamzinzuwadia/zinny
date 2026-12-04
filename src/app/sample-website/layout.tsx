import type { Metadata } from "next";
import type { ReactNode } from "react";
import { display } from "@/modules/marketing/fonts";

export const metadata: Metadata = {
  title: "Sample institute website",
  description: "A stand-in for an institute's own website, sending students and paid orders to Zinny through the website API.",
  robots: { index: false, follow: false },
};

/** The sample institute website: a slim bar says what it is, the rest looks like an institute's own site. */
export default function SampleWebsiteLayout({ children }: { children: ReactNode }) {
  return (
    <div className={`display-headings flex min-h-dvh flex-col bg-canvas text-ink ${display.variable}`}>
      <div className="bg-brand-deep px-4 py-2 text-center text-[12.5px] leading-snug text-canvas/90">
        <strong className="font-medium text-canvas">Sample institute website:</strong> this stands in for the institute&apos;s own site. It sends students and orders to Zinny through the website API.
      </div>
      {children}
    </div>
  );
}
