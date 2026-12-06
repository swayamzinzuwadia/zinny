"use server";

import type { ReactNode } from "react";
import { AdminBanners } from "./banners";

/**
 * The banners for the admin page the browser just moved to (the layout drew the first
 * page's). Read only: each banner checks the person and the page itself.
 */
export async function bannersAction(uni: string, rel: string): Promise<ReactNode> {
  return AdminBanners({ uni: String(uni).slice(0, 80), rel: String(rel).slice(0, 300) });
}
