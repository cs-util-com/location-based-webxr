# error-report-plugins.mjs

## Purpose

Gives an app of the site the Vite plugins of the error reports in one line:
the version of the reports, and the upload and deletion of its source maps
(`GpsPlusSlamJs_AppFramework/scripts/sentry-vite-plugins.mjs.md`). For the
start page and the small demos, which do not depend on the error service's
build plugin themselves.

## Public API

- `errorReportPlugins(env = process.env)` - the list for `plugins` in
  `vite.config.ts`. With `SENTRY_AUTH_TOKEN` in `env` a failed upload fails the
  build. An app that starts a Web Worker needs `workerPlugins` too, for the
  worker's debug id: it uses `sentrySourceMapPlugins` directly.

## Invariants

- The build plugin comes from the Tour Viewer's dependencies, and is loaded
  only where maps are uploaded.
- A copy of a demo outside this repository leaves the line out, together with
  the app's `src/monitor-start.ts`.

## Tests

`tests/repo-config/source-map-free-apps.test.js` (every app of the site has the
plugins). Builds of all apps with a dummy token and an unreachable service were
run by hand: each failed with "Source-map upload failed" and left no map.
