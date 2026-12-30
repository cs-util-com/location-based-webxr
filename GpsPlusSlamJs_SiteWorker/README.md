# GpsPlusSlamJs_SiteWorker

The Cloudflare Worker deployed in front of the static multi-app site
(`wrangler.toml` at the repo root: `main` points here, the git integration
deploys on merge). It routes by path:

- **`/api/drive-proxy?id=<fileId>`** streams a public Google Drive file
  with Range support through the site's origin, because Google's keyless
  download endpoint 403s real browser fetches (`Sec-Fetch-Site` sniffing)
  while serving plain clients fine. See `src/drive-proxy.ts.md`.
- **`/api/model/<name>`** mirrors an allowlist of pinned model files whose
  host sends no CORS headers. It is not a static asset because Cloudflare
  limits those to 25 MiB per file. See `src/model-mirror.ts.md`.
- **`/api/visitor-city`** answers the larger city nearest to the visitor,
  from what the edge knows of the connection, for a page that opens without
  a place. See `src/visitor-city.ts.md`.
- **Any other `/api/*`** gets a JSON 404, never the site's HTML one.
- **`/tour/splat/`, `/splat/live/` and `/tour/splat/live/`** are forwarded (302) to `/splat/`,
  where that page is served, with their query. **`/splat/view/`, `/tour/splat/view/` and
  `/splat/old/`**, pages that are gone, are forwarded there for good (301), without it.
- **Everything else** is delegated verbatim to the static assets, so the
  site, its 404s included, behaves as if no worker were there.
  See `src/site-worker.ts.md`.

## Develop & test

```bash
pnpm test        # format + typecheck + unit (the package gate)
pnpm run test:unit
```

No build step: wrangler bundles `src/site-worker.ts` itself at deploy
(the wrangler version is pinned as a root devDependency). The local
simulator (`wrangler dev`) is deliberately not set up: its `workerd`
binary download is disallowed in `pnpm-workspace.yaml`; the handler is a
pure function and everything is unit-tested with an injected fetch.
