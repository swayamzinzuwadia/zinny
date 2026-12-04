import { notFound } from "next/navigation";

/**
 * Any deeper address that isn't a page (/learn/no-such-page on an institute's address, which
 * the proxy rewrites to /<slug>/learn/no-such-page): the not-found page of src/app/[uni], which
 * knows the address, rather than the root one, which can't read it.
 */
export default function UnknownPage() {
  notFound();
}
