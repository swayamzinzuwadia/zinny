import type { Metadata } from "next";
import { PlatformNotFound } from "@/components/not-found-page";

export const metadata: Metadata = { title: "Page not found" };

/**
 * Any address that isn't a page: on brand, with a way back. Next renders this into every
 * page's tree, so it must read nothing of the request (no headers, cookies or database):
 * one read would turn every static and ISR page (the institutes' websites) dynamic, and they
 * fail in production. An institute's own address gets its version from src/app/[uni]/not-found.tsx
 * (tests/site/not-found.test.tsx checks both).
 */
export default function NotFound() {
  return <PlatformNotFound />;
}
