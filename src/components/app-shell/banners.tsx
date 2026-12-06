"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useWhere } from "./context";

/**
 * The page's banners (the adminBanners slot). The layout draws them for the page it was asked
 * for; a layout isn't drawn again when the browser moves to another page, so on each move the
 * shell asks the server for that page's banners (`load`, a server action) and swaps them in.
 * A bar among them sits above the top bar (CSS order), a full banner above the page.
 */
export function ShellBanners({ initial, initialRel, load }: { initial: ReactNode; initialRel: string; load?: (rel: string) => Promise<ReactNode> }) {
  const { rel } = useWhere();
  const [shown, setShown] = useState<{ rel: string; node: ReactNode }>({ rel: initialRel, node: initial });
  // A new render of the layout (a refresh) brings its own banners for its own page.
  const [drawn, setDrawn] = useState(initial);
  if (drawn !== initial) {
    setDrawn(initial);
    setShown({ rel: initialRel, node: initial });
  }

  useEffect(() => {
    if (!load || rel === shown.rel) return;
    let live = true;
    load(rel).then(
      (node) => live && setShown({ rel, node }),
      () => live && setShown({ rel, node: null }),
    );
    return () => {
      live = false;
    };
  }, [rel, shown.rel, load]);

  return <div className="contents">{shown.node}</div>;
}
