# site: web addresses (white label)

Read by `src/server/site/` (which address a request came to, and the links built for an institute), by `src/proxy.ts` through it, and by `next.config.ts` for HSTS.

| Variable | Required | Example | What it does |
|---|---|---|---|
| `APP_URL` | Recommended (checked when set: a wrong value makes production answer 503) | `https://app.zinny.in` | Zinny's own address. Its host is how the proxy tells Zinny's pages from an institute's address, without asking the database; `platformOrigin()` builds Zinny's links from it. Just the address: no path. In development it defaults to `http://localhost:$PORT`. |
| `PLATFORM_HOSTS` | No | `zinny.in,www.zinny.in` | More hosts that are Zinny's own (comma-separated host names), beside `APP_URL`'s. They never reach the database, get the full HSTS value, and are served exactly as `APP_URL`'s host. |
| `SITE_FALLBACK_DOMAIN` | Only to make white-label institutes (checked when set: a wrong value makes production answer 503) | `campus-sites.in` | The neutral domain a white-label institute's first address lives under: `<slug>.<domain>`, stored when the institute is created, so a later slug rename never moves it. A bare domain (lowercase, at least two labels, no scheme, port, path or trailing dot) without the word "zinny". In development and tests it defaults to `localhost`, so an institute answers at `http://<slug>.localhost:$PORT`. Going live needs the domain's DNS at the host with a wildcard certificate (`*.<domain>`). |
| `SITE_HOST_CACHE_SECONDS` | No | `60` (default) | How long each server instance keeps what it looked up about a host, unknown hosts included. `0` turns the cache off. A change made through the core API clears the instance that made it; others catch up within this time. |

Also read, set by the platform: `VERCEL_URL`, `VERCEL_BRANCH_URL` and `VERCEL_PROJECT_PRODUCTION_URL` (each a host that is Zinny's own; `VERCEL_PROJECT_PRODUCTION_URL`, then `VERCEL_URL`, is Zinny's address for links when `APP_URL` isn't set), `NODE_ENV` (in production, a name under `SITE_FALLBACK_DOMAIN` that no institute holds is "not found" instead of Zinny's own site; any other host no institute holds is Zinny's own site, in every environment), and `PORT` (development links).

## HSTS

`next.config.ts` sends Strict-Transport-Security by kind of address, from the settings above at build time:

- Zinny's own hosts and anything under `SITE_FALLBACK_DOMAIN`: `max-age=63072000; includeSubDomains; preload`.
- Every other host (an institute's custom address): `max-age=31536000` only, so the institute's other subdomains are never forced onto HTTPS.

Change `APP_URL`, `PLATFORM_HOSTS` or `SITE_FALLBACK_DOMAIN`, then rebuild (Vercel: redeploy), so the headers follow.
