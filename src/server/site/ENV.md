# site: web addresses (white label)

Read by `src/server/site/` (which address a request came to, and the links built for an institute), and by `src/proxy.ts` through it, which also sets HSTS from them.

| Variable | Required | Example | What it does |
|---|---|---|---|
| `APP_URL` | Yes in production anywhere but Vercel (missing or wrong, production answers 503); recommended on Vercel, which gives the address itself | `https://app.zinny.in` | Zinny's own address. Its host is how the proxy tells Zinny's pages from an institute's address, without asking the database; `platformOrigin()` builds Zinny's links from it. Just the address: no path. In development it defaults to `http://localhost:$PORT`. |
| `PLATFORM_HOSTS` | Recommended once white label is on, for every alias of Zinny's domain | `zinny.in,www.zinny.in` | More hosts that are Zinny's own (comma-separated host names), beside `APP_URL`'s. They never reach the database, get the full HSTS value, and are served exactly as `APP_URL`'s host. A host nobody listed still shows Zinny's site, but only after a database lookup each minute, with no HSTS, and not during a database outage. |
| `SITE_FALLBACK_DOMAIN` | Only to make white-label institutes (checked when set: a wrong value makes production answer 503) | `campus-sites.in` | The neutral domain a white-label institute's first address lives under: `<slug>.<domain>`, stored when the institute is created, so a later slug rename never moves it. A bare domain (lowercase, at least two labels, no scheme, port, path or trailing dot) without the word "zinny". In development and tests it defaults to `localhost`, so an institute answers at `http://<slug>.localhost:$PORT`. Going live needs the domain's DNS at the host with a wildcard certificate (`*.<domain>`). |
| `SITE_HOST_CACHE_SECONDS` | No | `60` (default) | How long each server instance keeps what it looked up about a host, unknown hosts included. `0` turns the cache off. A change made through the core API clears the instance that made it; others catch up within this time. |

Also counted as Zinny's own hosts: the hosts of `SITE_ORIGIN` (website-builder) and `CERTIFICATE_VERIFY_BASE_URL` (certificates). Also read, set by the platform: `VERCEL_URL`, `VERCEL_BRANCH_URL` and `VERCEL_PROJECT_PRODUCTION_URL` (each a host that is Zinny's own; `VERCEL_PROJECT_PRODUCTION_URL`, then `VERCEL_URL`, is Zinny's address for links when `APP_URL` isn't set), `NODE_ENV` (in production, a name under `SITE_FALLBACK_DOMAIN` that no institute holds is "not found" instead of Zinny's own site; any other host no institute holds is Zinny's own site, in every environment), and `PORT` (development links).

## When the database is slow or down

The proxy waits at most 3 seconds for a lookup. A host that had an answer in the last hour keeps that answer while the database can't give one (asked again every 10 seconds); a host with none gets a plain 503, never Zinny's own site. Zinny's own hosts above never wait on the database. The lookups use a pool of their own (`siteLookupDb` in `src/db/client.ts`): two connections at most per instance, closed after 30 idle seconds.

## HSTS

`src/proxy.ts` sends Strict-Transport-Security on every response it makes, by what the address turned out to be, from the server's own settings when the request is served (`hstsForRequest` in `src/server/security/csp.ts`):

- `SITE_FALLBACK_DOMAIN` not set in production (white label off): `max-age=63072000; includeSubDomains; preload` on every host, as before white label.
- Zinny's own hosts and anything under `SITE_FALLBACK_DOMAIN`: `max-age=63072000; includeSubDomains; preload`.
- An institute's custom address (live, being verified, or redirecting): `max-age=31536000` only, so the institute's other subdomains are never forced onto HTTPS.
- Any other host: none, so the browser keeps what it has. List every alias of Zinny's domain in `PLATFORM_HOSTS` so it gets the full value.

Build files (`/_next/static`, the icons) skip the proxy and carry no HSTS; browsers take it from the pages.
