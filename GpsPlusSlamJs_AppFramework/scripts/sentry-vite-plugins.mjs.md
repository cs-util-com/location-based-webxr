# sentry-vite-plugins.mjs

## Purpose

The error service's Vite plugins (`@sentry/vite-plugin`) for the apps that
report errors: the Tour Viewer, the map demo and the Recorder import it by
relative path into their Vite configs, the others get it through
`scripts/error-report-plugins.mjs`. One copy, so all builds upload, tag and
delete their source maps the same way. No build deploys a map: with `SENTRY_AUTH_TOKEN` they are deleted
after the upload, without it none is made.

Node-only and build-time, so it lives in `scripts/` and is not published.

## Public API

- `sentrySourceMapPlugins(createPlugin, env?, release?) -> { plugins, workerPlugins }`
  - `createPlugin` is `sentryVitePlugin`, passed in: the apps depend on the
    plugin, the framework does not.
  - `release`: the version of the reports, default the full commit
    (`fullCommitHash`); the page and the upload get the same.
  - Always, first in `plugins`: `error-report-settings`, which writes the
    version into the bundle (`globalThis.__REPORT_RELEASE__`, read by
    `app-monitor.ts`), sets `build.sourcemap` (`hidden` with the token, else
    off), and makes the reports start first (below).
  - Without `env.SENTRY_AUTH_TOKEN` (default `process.env`): nothing else, and
    `workerPlugins` returns an empty list.
  - With it: `plugins` holds a small probe that reads the resolved
    `root` and `build.outDir` (build only), and the page build's instance,
    which gives every bundle a debug id, sets the release, uploads the maps
    and then deletes every `.map` under that folder
    (`sourcemaps.filesToDeleteAfterUpload`, a promise the probe settles;
    with an empty list for an unsafe folder, see below).
    `workerPlugins` is the `worker.plugins` function: a fresh instance per
    worker build, for the worker bundle's debug id, deleting nothing.
  - Every instance: org `cs-util-com`, project `js-gps-recorder` (the
    Recorder's; reports carry an `app` tag), `telemetry: false` (no build
    telemetry to the service), and an `errorHandler` that throws: A FAILED
    UPLOAD FAILS THE BUILD.
- `sourceMapGlob(root, outDir) -> string` - `<absolute outDir>/**/*.map` with
  forward slashes (the glob library reads a backslash as an escape).

## Invariants & assumptions

- **The reports start before any other code of a page.** `import
"./monitor-start"` stands first in the entry's source, but in a build
  shared chunks run before the entry's own code, in an order that comes from
  all pages together. So the logger, the monitor with its switch, and each
  page's `monitor-start` get chunks of their own, and the entry's first line
  imports its start. A group takes along what its modules import: a module
  that a `monitor-start` imports must be named in an earlier group, or one
  page's start would run on the others too.

- The folder comes from the resolved config, never a fixed `./dist`: the
  site build (`scripts/build-site.mjs`) passes `--outDir dist-site/<app>`,
  where a fixed glob would match nothing and the maps would be deployed.
- The worker bundles' maps are emitted into the page build's output folder,
  so the page instance's deletion, which runs after its upload, removes them
  too.
- The maps are deleted even when the upload fails (the plugin deletes after
  its upload step whatever its outcome), so a build that went on could never
  have readable stacks. The deletion itself can fail too, and the plugin only
  logs that: the site build's `scripts/source-maps-deploy.mjs` check fails a
  build that left a `.map` anywhere on the site.
- An output folder that is the project root, holds it, or is a filesystem
  root deletes nothing (the glob would reach every map below it,
  node_modules included); the site build's check then fails on the maps
  left behind.

## Verification

- `sentry-vite-plugins.test.mjs` - no upload and no map without the token; one
  version for page and upload; the page
  instance's deletion glob follows a resolved `outDir` outside the package
  (checked against the literal path, not against `sourceMapGlob`); an
  unsafe `outDir` deletes nothing; workers delete nothing; no telemetry; a
  failed upload throws. The bundle
  tests of the Recorder, the Tour Viewer and the map demo
  (`report-start-order.mjs.md`) hold the order of the chunks. The other pages
  use the same plugin and the same start module, without such a test.
- Only the deploy workflow sets `SENTRY_AUTH_TOKEN`, so no gate runs the real
  plugin. Builds of all apps with a dummy token, `SENTRY_URL` pointed at
  an unreachable local port, were run once by hand: each failed with "Source-map
  upload failed" and exit 1. Whether a real upload
  succeeds and the deployed stacks read back is checked only on a deploy
  with the token, through the `sentry-test` page flag.
