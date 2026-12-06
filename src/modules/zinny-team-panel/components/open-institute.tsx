import Link from "next/link";
import { ButtonLabel, actionClass, buttonClass, cx } from "@/components/ui";
import { adminLanding, openInInstituteHref } from "../lib/support-links";

/**
 * The way into an institute's admin panel from the Zinny team panel. It goes through the
 * Support sessions page with the institute picked, where a reason is required, so every visit
 * is a logged, time-boxed support session. Already inside, it leads straight there.
 *
 * With `to` it is an "Open in institute" link (docs/v2/admin-redesign.md 3.3): the session
 * lands on that exact page of the admin panel (a path below `/admin`, like
 * "/products/courses/<id>"), not on its home.
 */
export function OpenInstitute({
  universityId,
  slug,
  inside,
  to,
  size = "md",
  asLink = false,
}: {
  universityId: string;
  slug: string;
  inside: boolean;
  /** The admin page to land on, below `/admin`. */
  to?: string | null;
  size?: "md" | "sm";
  /** A text link, for table rows. */
  asLink?: boolean;
}) {
  const className = asLink ? cx(actionClass(), "whitespace-nowrap") : cx(buttonClass("secondary", size), "whitespace-nowrap");
  if (inside) {
    return (
      <a href={adminLanding(slug, to)} className={className}>
        <ButtonLabel icon="forward">{to ? "Open in institute" : "Go to its dashboard"}</ButtonLabel>
      </a>
    );
  }
  return (
    <Link href={openInInstituteHref(universityId, to)} className={className}>
      <ButtonLabel icon="support">{to ? "Open in institute" : "Enter support mode"}</ButtonLabel>
    </Link>
  );
}
