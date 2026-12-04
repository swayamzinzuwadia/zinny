import { notFound } from "next/navigation";

/**
 * What an institute's own web address shows for a path it doesn't serve (Zinny's pages,
 * another institute, a page that isn't there): the website's own not-found page, inside the
 * institute's header and footer. The proxy rewrites those requests here
 * (src/server/site/paths.ts, `mapInstituteRequest`).
 */
export default function Missing(): never {
  notFound();
}
