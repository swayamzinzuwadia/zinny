import { LogoMark } from "../ui";

/**
 * The rail's top tile (6.6). In an institute's panel: its own logo on a white tile, or its
 * monogram; never a Zinny mark, so a white-label institute's panel stays its own. In the Zinny
 * team panel: the Zinny mark.
 */
export function InstituteMark({ name, logoUrl }: { name: string; logoUrl?: string | null }) {
  const initials =
    name
      .split(/\s+/)
      .filter((w) => /^[A-Za-z0-9]/.test(w) && !/^(of|the|and|for|&)$/i.test(w))
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join("") || name.slice(0, 1).toUpperCase();
  return (
    <span className="shell-logo-tile" data-institute-mark>
      {logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logoUrl} alt="" />
      ) : (
        <span aria-hidden>{initials}</span>
      )}
    </span>
  );
}

export function ZinnyMark() {
  return <LogoMark size={44} />;
}
