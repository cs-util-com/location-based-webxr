# `drive-proxy-url.ts`

**Purpose.** Decide which Drive CORS proxy the running page should call:
its own origin's, or production's. The one implementation, shared by the
Tour Viewer (viewer and editor) and the RecorderApp's QR level source;
deep-imported as `gps-plus-slam-app-framework/utils/drive-proxy-url`.
`storage/share-link.ts` reads `PRODUCTION_DRIVE_PROXY_URL` to rewrite a
link to production's proxy onto the page's configured one.

## Public API

- `driveProxyBaseUrl(hostname: string) → string`
  - **In:** `location.hostname`.
  - **Out:** `RELATIVE_DRIVE_PROXY_PATH` (`/api/drive-proxy`) on any
    deployment - production and every branch or commit preview - and
    `PRODUCTION_DRIVE_PROXY_URL` on a development host.
  - **Error modes:** none. An unrecognised host resolves to the relative
    path, which is the safe default: a deployment that is wrongly treated
    as dev would call production cross-origin and be refused, whereas a
    dev host wrongly treated as a deployment fails loudly and locally.
- `PRODUCTION_DRIVE_PROXY_URL`, `RELATIVE_DRIVE_PROXY_PATH` - exported so
  tests and callers name the two outcomes instead of repeating strings.

## Invariants & assumptions

- **Every deployment of the site serves the site worker**, so `/api/*` is
  same-origin wherever the app is deployed. This is what makes the
  relative path correct for previews as well as production.
- **Development hosts have no `/api`** - vite serves the app alone - so
  they must use the absolute URL, and they are exactly the hosts the
  worker's CORS allowlist admits.
- The dev-host test **mirrors the worker's own `DEV_ORIGIN`** regex
  (`GpsPlusSlamJs_SiteWorker/src/drive-proxy.ts`). The two live in
  different packages on purpose - deriving one from the other would cross
  a package boundary for four hostname shapes - so they are written to be
  read side by side. If they ever disagree, the symptom is the refusal
  this module exists to prevent.
- Hostname only: the port does not affect CORS admission here, and the
  scheme is not this module's judgement to make.
- **Callers inject the hostname** (`location.hostname` at the page), so
  their own tests need no DOM.

## Why it exists

A single hard-coded absolute URL serves production (same-origin anyway)
and dev (on the allowlist) but **not a branch or commit preview**, which
is neither. On a preview every Drive-hosted file was refused: the Tour
Viewer reported "The host refused the browser access", blaming the file
host, and the RecorderApp's QR codes never loaded a Drive-hosted level.

The alternative fix - adding `*.workers.dev` to the worker's allowlist -
is rejected: it admits every Worker anyone deploys on that shared domain,
to fix a problem caused by calling the wrong origin in the first place.

## Examples

```ts
import { driveProxyBaseUrl } from 'gps-plus-slam-app-framework/utils/drive-proxy-url';

driveProxyBaseUrl('my-branch-gps-plus-slam.csutil.workers.dev'); // '/api/drive-proxy'
driveProxyBaseUrl('gps.csutil.com'); // '/api/drive-proxy'
driveProxyBaseUrl('localhost'); // 'https://gps.csutil.com/api/drive-proxy'
```

## Tests

`drive-proxy-url.test.ts` - the preview case by name (the one that was
broken), production, each dev-host shape, and lookalike hosts
(`localhost.evil.example` and friends) that must not be mistaken for dev,
since that misclassification reproduces the original bug. The RecorderApp's
`src/qr/wire-qr-recording-proxy.test.ts` pins that its level source gets
this module's answer for the page's host.
