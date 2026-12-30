# vite.config.ts

## Purpose

The Tour Viewer's Vite config: the dev server (the e2e's too) and the build.

## Settings

- `server.port`: `5187` - this package's port (`../docs/dev-server-ports.md`).
- `server.host`: `true` - listen on all interfaces, so `127.0.0.1` (what the
  Playwright config polls) answers even where `localhost` resolves to IPv6.
- `define`: the build stamp, from the framework's
  `createBuildMetadataDefine(appDir)`
  (`../GpsPlusSlamJs_AppFramework/scripts/build-metadata-define.mjs`, the same
  block the RecorderApp uses): `__BUILD_COMMIT__`, `__BUILD_TIME__`,
  `__APP_VERSION__`, `__LIB_VERSION__`, `__FW_VERSION__`, each bare and as
  `globalThis.__NAME__`.
- `build.rollupOptions.input`: `index.html` (the app); `splat/index.html`,
  the page that makes a splat (`splat/index.html.md`), at `/splat/`;
  `splat/old/index.html`, the older one that trains every piece of a walk
  (`splat/old/index.html.md`), at `/splat/old/`; `splat/view/index.html`, the splat viewer page
  (`splat/view/index.html.md`), at `/splat/view/`; `splat-scene-check.html`, the check page of
  the splat trainer's reader (`splat-scene-check.html.md`);
  `splat-view-check.html`, a splat package read and drawn
  (`splat-view-check.html.md`);
  `theater.html`, a small play that one person acts in AR
  (`theater.html.md`);
  `theater-puppet.html`, a small figure led through the room like a puppet
  (`theater-puppet.html.md`);
  `theater-skeleton.html`, a figure with its skeleton and its moving copies
  (`theater-skeleton.html.md`);
  `soft-cut.html`, a figure that goes over three cuts, to be judged by eye
  (`soft-cut.html.md`);
  `two-phones-check.html`, whether two phones connect without internet
  (`two-phones-check.html.md`);
  `voice-in-place.html`, a recorded voice that sounds from its place in AR
  (`voice-in-place.html.md`); `ar-gestures.html`, moving, turning, sizing and
  lifting an item in AR with the fingers (`ar-gestures.html.md`);
  `character-try-out.html`, how a character looks and moves in the theater
  (`character-try-out.html.md`). And `edit.html`, the desktop editor (`edit.html.md`),
  reachable at `/tour/edit.html` and linked from the setup page's "You
  already have a tour?" box and step 5 on a device without AR. And `legal.html`, which forwards to the
  site-wide legal page at `/legal/` (`legal.html.md`), at `/tour/legal.html`.
  And `characters.html`, the character maker and the library of characters
  on this device (`characters.html.md`), at `/tour/characters.html`.
  And the check pages `check.html` (the prototype-parity views, one per
  `?view=`: reading stand, reading sheet, then and now, travelling box,
  model views and character views; `check.html.md`) and `item-lab.html`,
  each linked from nothing.
- `plugins`: `globeAssetsRoute(<GpsPlusSlamJs_Globe/assets>)`
  (`src/dev-server/globe-assets-route.ts`): the dev server (and so the e2e)
  answers `/globe-assets/*` from the Globe package's committed assets,
  which the editor on the globe view (the default, `src/editor3d/editor3d-globe.ts`)
  loads. This build does NOT copy them: the site build
  (`scripts/build-site.mjs`) ships one copy at the site root,
  `dist-site/globe-assets/` (about 12.6 MB), shared with the look-dev
  labs, so the deployed `/tour/edit.html` resolves the same
  absolute paths. No visitor page's bundle names them
  (`src/app-bundle.test.ts`). Then the error service's Vite plugin
  (`@sentry/vite-plugin`), created by the framework's shared
  `scripts/sentry-vite-plugins.mjs`, only when `SENTRY_AUTH_TOKEN` is set:
  in a production build it gives every bundle a debug id, sets the release
  (the commit), uploads the source maps to the Recorder's project and then
  deletes every `.map` under the resolved output folder (the site build's
  `--outDir` included); the reports carry an `app: tour-viewer` tag (the
  framework's `utils/sentry-options.ts.md`). No build telemetry. Without
  the token (local, CI, a contributor) nothing runs and the build does not
  fail; a failed upload only warns. The token path was run by hand once,
  for the map demo's build only (its `vite.config.ts.md`); this build with
  the token is not verified.
  Last, `thirdPartyLicences` (`scripts/third-party-licences.mjs` at the
  repository root): serves the licences of the libraries the pages and the
  workers bundle from `third-party-licenses/` (README, "Third-party
  licences").
- `worker.plugins`: the same plugin for the Web Worker bundles (the city
  build, the asset optimizer, the character cut, the cloud bake), which
  Vite bundles on their own: it gives them their debug ids. Their maps are
  emitted into the page build's output folder, uploaded and deleted by the
  page build's instance.
- `build.sourcemap: "hidden"`: maps are written for the upload, but no
  bundle carries a `sourceMappingURL` comment, so a visitor's browser never
  fetches them. With the token they are deleted after the upload; a build
  without the token keeps them beside the bundles.

## Invariants & assumptions

- The stamp exists for the creator's troubleshooting recording: `main.ts`
  hands the framework's `getBuildInfo` to the recording's save, and its
  `session.json` carries `build`. In the dev server Vite's client assigns the
  `globalThis.__NAME__` properties; in a build the expressions are replaced
  in place, the framework's `dist` included.
- A version that cannot be read fails the config (the build and the dev
  server), so no build ships a made-up one; the commit falls back to `"dev"`
  without git.

## Tests

`playwright-tests/ar-mode.spec.js` (the recording e2e) reads a saved
recording's `session.json` and asserts its `build.commitHash` and
`build.frameworkVersion`; the block itself is pinned by the framework's
`scripts/build-metadata-define.test.mjs`.
