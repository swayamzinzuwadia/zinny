"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { inputClass, cx } from "@/components/ui";

/** Searches the sellers by name or web address as you type (after 250 ms), keeping the state filter. */
export function SellerSearch({ initial }: { initial: string }) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const [q, setQ] = useState(initial);
  const [, start] = useTransition();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const t = setTimeout(() => {
      const next = new URLSearchParams(params.toString());
      if (q.trim()) next.set("q", q.trim());
      else next.delete("q");
      const s = next.toString();
      start(() => router.replace(`${path}${s ? `?${s}` : ""}`, { scroll: false }));
    }, 250);
    return () => clearTimeout(t);
  }, [q, params, path, router]);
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
