import { cookies } from "next/headers";
import { barCookie } from "./placement";

/**
 * The bar was hidden with "Hide for a day" in this browser (its cookie lasts 24 hours), so the
 * server leaves it out and it never flashes on a page load. Outside a request (tests), false.
 */
export async function barHidden(key: string): Promise<boolean> {
  try {
    return (await cookies()).get(barCookie(key))?.value === "1";
  } catch {
    return false;
  }
}
