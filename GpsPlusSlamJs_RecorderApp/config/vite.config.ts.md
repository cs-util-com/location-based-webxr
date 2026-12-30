# vite.config.ts

## Purpose

Vite configuration for development server and production build.

## Settings

| Setting       | Value         | Description              |
| ------------- | ------------- | ------------------------ |
| `root`        | `..` (parent) | Project root             |
| `server.host` | `true`        | Listen on all interfaces |
| `server.port` | `5173`        | Dev server port          |

## Build Metadata

The config injects five build-time string constants via `define`:

- `__BUILD_COMMIT__`
- `__BUILD_TIME__`
- `__APP_VERSION__`
- `__LIB_VERSION__`
- `__FW_VERSION__`

The block is built by the framework's `createBuildMetadataDefine(appDir)` (`GpsPlusSlamJs_AppFramework/scripts/build-metadata-define.mjs`, imported by relative path; node-only and not published), which the Tour Viewer's Vite config uses too - one define block for both apps (2026-09-28). It lived here until then.

Package versions are read from the relevant `package.json` files and validated to ensure they contain a string `version` field before being exposed to the app.

The metadata is defined twice for each field: once as a bare constant (`__BUILD_COMMIT__`) and once as an explicit `globalThis.__BUILD_COMMIT__` property access. The framework's reader (`gps-plus-slam-app-framework/utils/build-info`) reads the `globalThis.__...` properties; the bare form keeps direct-constant use working.

All metadata values are computed once per config load, then reused for every define entry so the duplicated keys stay identical.

## Why Host: true?

Enables access from:

- Android device on same network
- Chrome DevTools port forwarding
- ngrok tunneling for HTTPS

## Plugins

### Sentry Vite Plugin

Here stands the error service's helper (`scripts/sentry-vite-plugins.mjs` of the framework):
it writes the version of the reports (the full commit) into the bundle and
puts their start into chunks that run first. When `SENTRY_AUTH_TOKEN` is set
it also builds hidden source maps, gives every bundle a debug id, uploads the
maps to the Recorder's project and deletes them; A FAILED UPLOAD FAILS THE
BUILD. Without the token no map is made. No build telemetry. The site build's `scripts/source-maps-deploy.mjs`
fails when a `.map` is left under `recorder/`.

- `worker.plugins`: the same plugin for the Web Worker bundles (image quality,
  occluder mesh), for their debug ids; their maps land in the page build's
  output folder and are uploaded and deleted by the page build's instance.

The token path is not run by any gate; see the helper's sidecar for what was
checked by hand.

### Third-party licences

`thirdPartyLicences` (`scripts/third-party-licences.mjs` at the repository
root) serves the licences of the libraries the pages and the workers bundle
from `third-party-licenses/`, Tailwind's included, and fails the build for a
package without one.

## Usage

```bash
npm run dev       # Start dev server
npm run build     # Production build
npm run preview   # Preview production build
```

## Environment Variables

| Variable            | Required | Description                       |
| ------------------- | -------- | --------------------------------- |
| `SENTRY_AUTH_TOKEN` | For prod | Sentry auth token for source maps |
