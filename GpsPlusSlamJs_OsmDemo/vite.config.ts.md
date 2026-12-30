# `vite.config.ts` - the map demo's Vite config

## Purpose

Builds the map demo: two pages (`index.html`, the demo, and `gallery.html`,
the POI model gallery) and the Web Worker the city build runs in, and sets
up error reporting's source maps.

## Configuration

- `server`: `127.0.0.1:5186`, pinned to IPv4 so Playwright's poll of
  127.0.0.1 finds the server on Windows (see the comment in the file).
- `build.rollupOptions.input`: both pages, so the gallery is in `dist` and
  not only in the dev server.
- `plugins`: the error service's helper (`scripts/sentry-vite-plugins.mjs` of the framework):
  it writes the version of the reports (the full commit) into the bundle and
  puts their start into chunks that run first. When `SENTRY_AUTH_TOKEN` is set
  it also builds hidden source maps, gives every bundle a debug id, uploads the
  maps to the Recorder's project and deletes them; A FAILED UPLOAD FAILS THE
  BUILD. Without the token no map is made. No build telemetry.
- `thirdPartyLicences` (`scripts/third-party-licences.mjs` at the repository
  root), also in `plugins`: serves the licences of the libraries the pages and
  the worker bundle from `third-party-licenses/`, and fails the build for a
  package without one.
- `worker.plugins`: the same plugin for the worker bundle
  (`src/worker/demo-worker.ts`), which Vite bundles on its own; it gives the
  worker its debug id. The worker's map is emitted into the page build's
  output folder, uploaded and deleted by the page build's instance.

## Invariants

- No aliases: `osm-h3` and the app framework resolve through the
  pnpm workspace links.

## Tests

- No unit test reads this file; the build (`pnpm run build`) and the e2e
  suite exercise it, both without the token. The token path was run once by
  hand, with a dummy token and an unreachable upload address: the build failed
  with exit 1. Not verified: a real upload, and whether reports arrive with
  readable stacks, which is checked on a deploy with the `sentry-test` page
  flag.
