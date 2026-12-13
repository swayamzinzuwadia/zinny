"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { inputClass, cx } from "@/components/ui";

/**
 * Searches the sellers by name or web address as you type (after 250 ms), keeping the state
 * filter. It changes the address only when the search differs from what the address says: each
 * change gives new search params, so changing it every time would never stop, and a click on a
 * row while it ran would be undone. When the address changes from elsewhere ("Clear search and
 * filters"), the box follows it.
 */
export function SellerSearch({ initial }: { initial: string }) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const inAddress = (params.get("q") ?? "").trim();
  const [q, setQ] = useState(initial);
  const [, start] = useTransition();
  // The search this box last put in the address.
  const mine = useRef(inAddress);
  useEffect(() => {
    if (inAddress === mine.current) return;
    mine.current = inAddress;
    setQ(inAddress);
  }, [inAddress]);
  useEffect(() => {
    const wanted = q.trim();
    if (wanted === inAddress) return;
    const t = setTimeout(() => {
      const next = new URLSearchParams(params.toString());
      if (wanted) next.set("q", wanted);
      else next.delete("q");
      const s = next.toString();
      mine.current = wanted;
      start(() => router.replace(`${path}${s ? `?${s}` : ""}`, { scroll: false }));
    }, 250);
    return () => clearTimeout(t);
  }, [q, inAddress, params, path, router]);
  return (
    <label className="relative block w-full sm:w-[288px]">
      <span className="sr-only">Search institutes</span>
      <svg aria-hidden viewBox="0 0 16 16" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
        <circle cx="7" cy="7" r="4.5" />
        <path d="m10.5 10.5 3 3" />
      </svg>
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or web address" className={cx(inputClass, "pl-9")} />
    </label>
  );
}
