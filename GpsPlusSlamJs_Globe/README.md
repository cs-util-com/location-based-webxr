# gps-plus-slam-globe (private)

The globe intro's code (W7 phase 1): an Earth drawn from open imagery with
[3d-tiles-renderer](https://github.com/NASA-AMMOS/3DTilesRendererJS),
served no-build to the design system's globe lab
(`GpsPlusSlamJs_DesignSystem/labs/globe/`). OsmDemo consumes it in phase 5.

## As a dependency of a Vite app

The package exports two entries, `gps-plus-slam-globe/editor`
(`src/globe-editor.ts`, the 3D editor's building blocks) and
`gps-plus-slam-globe/view` (`src/globe-view-entry.ts`, the whole globe
view: its camera controls, air, relief, approach flight and speed dust),
plus two `./test-utils/*` helpers, all as TypeScript SOURCE: there is no build. A consumer adds `"gps-plus-slam-globe":
"workspace:*"` and imports from that name; Vite transpiles the source, and
the consumer's `tsc` type-checks it under the consumer's own compiler
options. The Tour Viewer is the first consumer; it holds what a consumer
must keep:

- one three in the bundle (pnpm links both packages' `three` to the same
  installed copy while their versions match, which the repo-config test
  `globe-three-version.test.js` checks for the framework): its
  `src/app-bundle.test.ts` builds an entry that imports the blocks;
- every third-party package the build pulls in named in the consumer's
  `NOTICE` (3d-tiles-renderer is Apache-2.0, Copyright 2020 California
  Institute of Technology), and its licence file shipped with the app,
  verbatim (Apache 2.0 section 4(a)), with its NOTICE file where it has
  one (4(d)): the Tour Viewer keeps them in
  `public/third-party-licenses/<package>-LICENSE.txt`, which its build
  copies into the site;
- every bundled package the workspace patches (`patchedDependencies` in
  `pnpm-workspace.yaml`) said in the `NOTICE` to be modified, naming its
  patch (section 4(b)): the bundled 3d-tiles-renderer is 0.5.3 with
  `patches/3d-tiles-renderer@0.5.3.patch` applied.

The last two are the Tour Viewer's `src/app-bundle.test.ts`, for
every package the app bundles, the globe's included.

## The dependency exception (DEC-PRG-4)

The workspace keeps production code dependency-free. `3d-tiles-renderer`
is the one recorded exception, contained in this private package:

- pinned EXACTLY (`0.5.3`): 0.x minors have broken APIs; an upgrade is its
  own commit, with the globe lab's smoke run;
- `three` is a peer; the lab maps it to the framework's copy, so a page runs
  one three (a repo-config test holds the two installed versions equal);
- it pulls eight transitive packages (for `pnpm audit`):
  `@mapbox/vector-tile`, `@mapbox/point-geometry`, `@types/geojson`,
  `pbf`, `resolve-protobuf-schema`, `protocol-buffers-schema`,
  `pmtiles`, `fflate`. The page never loads them: they sit behind dynamic
  `import()` in the vector-tile plugins;
- Apache-2.0, section 4(a): its build chunks carry no licence header, so the
  look-dev deploy ships `LICENSE` beside them (the route's `notice`).

## The imagery

`assets/` holds the imagery, committed (DEC-PRG-12; level 4 added by
DEC-FB2-4, level 5 by round 4's DEC-GL4-3, about 2.4 km a pixel; WebP
since round 4, DEC-GL4-10; NASA's full cloud map since round 3,
DEC-R3-13; 12.58 MB in 2 736 files, measured 2026-11-01, against the 13 MB
budget that `globe-sources.test.ts` holds): the Blue Marble tile pyramid (EPSG:4326, WebP,
the water mask in each tile's alpha, DEC-GL4-6) and two global maps (night
lights, clouds), all NASA, public domain.
`scripts/fetch-globe-assets.mjs` regenerates them by hand (never in CI) and
writes `assets/PROVENANCE.md`. `src/globe-sources.ts` is the one registry
the globe loads from, so every source carries its credit.

One source is not committed: today's clouds (`src/globe-live-clouds.ts`),
only with the link switch `clouds=live` (OsmDemo with `world`, and the globe
lab's hash). NOAA's hourly global infrared satellite mosaic (GMGSI) is
fetched once per page load from nowCOAST's map service as a 4096 x 2048
JPEG (about 10 km a pixel; 2048 x 1024 with the browser's data saver on),
decoded and cut into strips off the main thread, sent to the GPU a strip a
frame, turned into cover by a brightness ramp and composed on the GPU with the fixed map, which then gives way to it for
every cloud reader. The credits list "Clouds: NOAA GMGSI via nowCOAST" only
while it is on. The clouds then hold still (no drift). Limits: beyond about
70 degrees of latitude, and wherever the picture is the service's white
no-data, the fixed map stays;
low fog and stratus are warm and show as clear; cold snow and ice can show
as cloud; the picture is two to three hours old. A failed or slow fetch
keeps the fixed map, with one console warning. Without the switch nothing
is requested.

## The recorded patch (DEC-PRG-14)

`patches/3d-tiles-renderer@0.5.3.patch` (at the workspace root, wired in
`pnpm-workspace.yaml`'s `patchedDependencies`) changes two rules of
when a child tile may replace its drawn parent:

- A child tile that FAILED to load counts as not ready, so its parent
  stays drawn over that area instead of leaving a hole. The globe lab's
  smoke proves it: with every level 2-3 tile answering 404, no probe is
  black (81 of 81 were without the patch).
- A child tile also waits for the renderer's optional
  `isTileReady( tile )` (false: not ready yet). Only the child's own term
  asks it, not the parent's hold, so a parent already drawn stays drawn.
  The street map installs it (`mapReady` in `globe-osm-overlay.ts`): a
  near tile at the map's coarsest zoom or finer waits for its map, so the
  relief never swaps a mapped tile for bare finer ones. A traversal test
  runs the bundled function itself (`globe-osm-map-ready.test.ts`).

The library's build is what the page runs, so the patch edits the
bundled chunk and, for readers, the same lines in `src/`. Upstream it
stays to be reported; an upgrade must re-check whether the patch still
applies.

## The 3D editor's building blocks (G1)

`src/globe-editor.ts` is the one module an app imports for the tour
editor's globe: the relief with a tile size, a cache budget per tile format
and device class (the app names the class; there is no default) that
reports a stall, and Mapterhorn as a source drawing its own nearest
ancestor where it answers 404, credited with Copernicus GLO-30
(`globe-relief-*.ts`); GPS heights to
drawn heights through a geoid passed in (`globe-heights.ts`); picking the
ground under a ray (`globe-ground-hit.ts`); the first-person camera's
rules (`globe-eye-camera.ts`); and OpenStreetMap tiles near the camera
under the tile usage policy's limits (`globe-osm-overlay.ts`; it needs the
relief at z15 or finer near the camera, so the denser mesh,
`meshMaxLevel` 15 or more). Each has
its sidecar; the globe lab shows them all (`eye=1`, `osm=1`,
`reliefMeshLevel=17`, `reliefSource=mapterhorn`, `reliefDevice=desktop`: the
relief cache's budget is per device class, and Mapterhorn on the phone's
budget stalls on a desktop window), and its `globe-editor-blocks` smoke holds
them on the real page. The package depends on the framework's atmosphere
modules (the space pass's and the ground sky's models, the haze),
imported by bare subpath (`gps-plus-slam-app-framework/visualization/...`),
and not on the Osm library: its URLs, attributions and geoid are passed in.

## How it is served

The design system's route table (`serve-routes.mjs`) maps `/globe/` to
`src/` (TypeScript, type-stripped on the fly), `/globe-assets/` to
`assets/`. The site build ships ONE copy at the site root,
`dist-site/globe-assets/` (`scripts/build-site.mjs`, the `.md` notes left
out), which the look-dev labs and the Tour Viewer's editor on the globe view
share, and `/vendor/3d-tiles-renderer/`
to the installed library. So the source keeps to the served dialect:
`.js`-suffixed relative imports, only the lab's import-mapped bare
specifiers, and erasable syntax (`verbatimModuleSyntax`,
`erasableSyntaxOnly`). A root repo-config test walks the graph.
Each framework module the package imports has its own EXACT entry in the
lab's import map (`labs/globe/index.html`), pointing at
`/fw/.../<module>.js`: the route table rewrites only a `.js` request to
its `.ts` source, so a prefix entry (a key ending in `/`) would map the
bare, suffix-less subpath to a URL that 404s.

## Gate

`pnpm test`: format, lint, check:cycles, typecheck, typecheck:tests,
test:unit (vitest, Node). No build and no e2e: the browser check is the
globe lab's smoke in the design system, which `test:changed` selects on
any change here (the served-by edge).
