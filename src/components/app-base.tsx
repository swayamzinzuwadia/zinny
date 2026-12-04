"use client";

import { createContext, useContext } from "react";
import { useParams } from "next/navigation";

/**
 * The institute's app root as this address serves it, for client components inside the
 * admin panel and the learner app (their error and not-found pages): "" on the institute's
 * own address, "/<slug>" on Zinny's. The layouts set it from hrefs() (src/server/site), so
 * nothing on the client slices the browser's path or reads the host.
 */
const AppBase = createContext<string | null>(null);

export function AppBaseProvider({ base, children }: { base: string; children: React.ReactNode }) {
  return <AppBase.Provider value={base}>{children}</AppBase.Provider>;
}

/** The app root from the nearest layout; outside one, the slug path as on Zinny's address. */
export function useAppBase(): string {
  const base = useContext(AppBase);
  const params = useParams<{ uni?: string }>();
  return base ?? (params?.uni ? `/${params.uni}` : "");
}
