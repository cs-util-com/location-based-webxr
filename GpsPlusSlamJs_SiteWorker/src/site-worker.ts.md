# `site-worker.ts`

## Purpose

The Cloudflare worker entry point in front of the static multi-app site: a
route dispatcher that handles `/api/*` (the Drive proxy, the model mirror and the city near a visitor) and
delegates every other request to the static assets, byte-identical to the
assets-only deployment it replaced.

## Public API

- `routeRequest(request, env, fetchImpl?)` — the dispatcher:
  `/api/drive-proxy` → `handleDriveProxy`; `/api/model/<name>` →
  `handleModelMirror` (`model-mirror.ts`); `/api/visitor-city` →
  `handleVisitorCity` (`visitor-city.ts`); any other `/api/*` → JSON `404`
  (never the site's HTML 404 — the prefix is reserved for worker routes),
  carrying the dev-origin CORS headers so the error body is readable from
  a dev server instead of an opaque CORS failure;
  `/tour/splat`, `/splat/live` and `/tour/splat/live`, with or without a last slash or
  `index.html` → `302` to `/splat/` on the same origin, query kept (the browser carries a fragment over itself);
  `/splat/view`, `/tour/splat/view` and `/splat/old`, written in the same ways: pages that are gone →
  `301` to `/splat/`, query dropped, because their switches mean nothing or something else there;
  everything else → `env.ASSETS.fetch(request)` verbatim.
- `SiteWorkerEnv` — the minimal env shape (`ASSETS` binding); declared
  locally instead of pulling `@cloudflare/workers-types` for one method.
- default export — the `{ fetch }` handler wrangler deploys
  (`wrangler.toml` `main`).

## Invariants & assumptions

- **With `main` present, Cloudflare invokes the worker for EVERY request
  matching no static asset** — not only `run_worker_first` routes. The
  assets delegation is therefore load-bearing for the whole site's 404
  surface, and its test asserts the SAME
  request object goes in and the SAME response object comes out.
- `run_worker_first = ["/api/*"]` in `wrangler.toml` sends API routes here
  before asset matching; the `/S/` QR short-link rewrite joins this
  dispatcher when it is built (0932 follow-up 6).
- The forwards work only because no file is left at the old address: an asset
  answers before the worker (`scripts/splat-pages-deploy.mjs` moves the page, and refuses any other file beside it).
- The dispatcher stays pure: routing only, no header or body rewriting.

## Examples

```ts
const response = await routeRequest(
  new Request("https://gps.csutil.com/tour/"),
  env,
); // === await env.ASSETS.fetch(request)
```

## Tests

`site-worker.test.ts` — asset delegation (several representative paths),
the old splat addresses forwarded and their neighbours left alone,
proxy dispatch, unknown-API-route JSON 404.
