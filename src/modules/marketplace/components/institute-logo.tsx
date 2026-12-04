"use client";

import { useState, type ReactNode } from "react";

/**
 * An institute's uploaded logo. If the file can't be loaded (moved, deleted, or storage is down),
 * it falls back to the institute's initial instead of showing a broken image.
 */
export function InstituteLogo({ src, size, fallback }: { src: string; size: number; fallback: ReactNode }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <>{fallback}</>;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- institutes upload logos of any size; the media route already serves a small file
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      onError={() => setFailed(true)}
      ref={(img) => {
        // The error can fire before hydration attaches onError; catch that case too.
        if (img && img.complete && img.naturalWidth === 0) setFailed(true);
      }}
      className="shrink-0 rounded-[14px] bg-surface object-contain ring-1 ring-line"
      style={{ width: size, height: size }}
    />
  );
}
