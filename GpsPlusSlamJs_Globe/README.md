# gps-plus-slam-globe (private)

An Earth drawn from open imagery with
[3d-tiles-renderer](https://github.com/NASA-AMMOS/3DTilesRendererJS). Three pages
use it: the design system's globe lab
(`GpsPlusSlamJs_DesignSystem/labs/globe/`), which loads it without a build, and two
Vite apps, the Tour Viewer's desktop editor and OsmDemo.

## Entries

The package exports TypeScript SOURCE; there is no build.

- `gps-plus-slam-globe/editor` (`src/globe-editor.ts`) - the 3D editor's building
  blocks, see below.
- `gps-plus-slam-globe/view` (`src/globe-view-entry.ts`) - the whole globe view:
  its camera controls, air, relief, approach flight and speed dust. It carries the
  whole-Earth imagery and the sky, so an app reaches it only through a lazy import.
- `gps-plus-slam-globe/city` (`src/city/index.ts`) - the drawn city that OsmDemo and
  the Tour Editor share, today its water: `OpenWaterView`, and `createReliefWater` with
  the relief cut open under it. It takes no code from the rest of the package, so a page
  can load it at once.
- `gps-plus-slam-globe/city-worker` (`src/globe-city-worker-core.ts`) - the core of
  the worker that loads a city onto the globe; the app's worker shell hands it the
  Osm library.
- `gps-plus-slam-globe/test-utils/synthetic-heights` and `.../view-pose` - test
  helpers.

### The 3D editor's building blocks

`src/globe-editor.ts` is the one module an app imports for the tour editor's globe.
Each block has its sidecar.

- **The relief** (`globe-relief-*.ts`): a tile size, and a cache budget per tile
  format and device class (the app names the class, `reliefDeviceClass` reads it
  from the screen and the pointer; there is no default) that reports a stall.
  Mapterhorn is a source that draws its own nearest ancestor where it answers 404,
  credited with Copernicus GLO-30.
- **Heights** (`globe-heights.ts`): GPS heights to drawn heights through a geoid
  passed in.
- **Picking** the ground under a ray (`globe-ground-hit.ts`).
- **The first-person camera's rules** (`globe-eye-camera.ts`).
- **OpenStreetMap tiles near the camera** under the tile usage policy's limits
  (`globe-osm-overlay.ts`). It needs the relief at z15 or finer near the camera, so
  the denser mesh (`meshMaxLevel` 15 or more).

The globe lab shows them all with `eye=1`, `osm=1`, `reliefMeshLevel=17`,
`reliefSource=mapterhorn` and `reliefDevice=desktop` (Mapterhorn on the phone's
cache budget stalls on a desktop window), and its `globe-editor-blocks` smoke holds
them on the real page.

The package depends on the framework's atmosphere modules (the space pass's and the
ground sky's models, the haze), imported by bare subpath
(`gps-plus-slam-app-framework/visualization/...`), and not on the Osm library: its
URLs, attributions and geoid are passed in.

## As a dependency of a Vite app

A consumer adds `"gps-plus-slam-globe": "workspace:*"` and imports from an entry
above. Vite transpiles the source, and the consumer's `tsc` type-checks it under the
consumer's own compiler options. The consumer must keep:

- **One three in the bundle.** pnpm links both packages' `three` to the same
  installed copy while their versions match, which the repo-config test
  `globe-three-version.test.js` checks for the framework.
- **The licences of the third-party packages the build pulls in**
  (3d-tiles-renderer is Apache-2.0, Copyright 2020 California Institute of
  Technology): their texts and NOTICE files served with the app (Apache 2.0,
  sections 4(a) and 4(d)), and the statement that the workspace's copy is modified
  by `patches/3d-tiles-renderer@0.5.3.patch` (4(b)). The plugin
  `thirdPartyLicences` (`scripts/third-party-licences.mjs` at the repository root)
  does all of it from the bundle; the consumer's Vite config lists it.

The Tour Viewer is the example: its `src/app-bundle.test.ts` checks both.

## How it is served without a build

The design system's route table (`serve-routes.mjs`) maps

- `/globe/` to `src/` (TypeScript, type-stripped on the fly);
- `/globe-assets/` to `assets/`;
- `/vendor/3d-tiles-renderer/` to the installed library.

The site build ships ONE copy of the assets at the site root,
`dist-site/globe-assets/` (`scripts/build-site.mjs`, the `.md` notes left out),
which the look-dev labs and the Tour Viewer's editor on the globe view share.

So the source keeps to the served dialect: `.js`-suffixed relative imports, only the
lab's import-mapped bare specifiers, and erasable syntax (`verbatimModuleSyntax`,
`erasableSyntaxOnly`). A root repo-config test walks the graph.

Each framework module the package imports has its own EXACT entry in the lab's import
map (`labs/globe/index.html`), pointing at `/fw/.../<module>.js`: the route table
rewrites only a `.js` request to its `.ts` source, so a prefix entry (a key ending in
`/`) would map the bare, suffix-less subpath to a URL that 404s.

## The imagery

`assets/` holds the imagery, committed, all NASA, public domain: 12.58 MB in 2 736
files (measured 2026-11-01), against the 13 MB budget that `globe-sources.test.ts`
holds.

- The Blue Marble tile pyramid: EPSG:4326, WebP, levels 0 to 5 (about 2.4 km a pixel
  at level 5), the water mask in each tile's alpha.
- Two global maps: night lights, and NASA's full cloud map.

`scripts/fetch-globe-assets.mjs` regenerates them by hand (never in CI) and writes
`assets/PROVENANCE.md`. `src/globe-sources.ts` is the one registry the globe loads
from, so every source carries its credit.

### The clouds by height

- **From orbit** the cloud map is one flat layer (`globe-cloud-look.ts`). At a low
  sun it brightens from 3,000 km down, to meet the volume below it.
- **From 1,050 km** a ray-marched shell takes over, whole at 800 km, and from
  40 km a slab near the ground, alone in its disc from 15 km. Both take the
  framework's soft light, so the hand-over keeps brightness and colour.
- **High ice clouds** about 9 km up are streaks on one sheet
  (`globe-cloud-ice.ts`), from 1,050 km down to the ground.
- **At a low sun** (none of it from 20 degrees up) the clouds take the floor of
  light the land has, so they are never dark holes over it, and far clouds are
  read by the pixel's size on the deck (`globe-cloud-fill.ts`, `globe-cloud-far.ts`).
- `clouds3d=before` in a link (the globe lab: `cloudSoft=0`) draws the look
  before the soft light and the ice, to compare.

### Today's clouds

One source is not committed: today's clouds (`src/globe-live-clouds.ts`), only with
the link switch `clouds=live` (OsmDemo with `world`, and the globe lab's hash).
Without the switch nothing is requested.

- **Source:** NOAA's hourly global infrared satellite mosaic (GMGSI), fetched once
  per page load from nowCOAST's map service as a 4096 x 2048 JPEG (about 10 km a
  pixel; 2048 x 1024 with the browser's data saver on).
- **Drawing:** decoded and cut into strips off the main thread, sent to the GPU a
  strip a frame, turned into cover by a brightness ramp and composed on the GPU with
  the fixed map, which then gives way to it for every cloud reader. The clouds then
  hold still (no drift).
- **Credit:** the credits list "Clouds: NOAA GMGSI via nowCOAST" only while it is on.
- **Limits:** beyond about 70 degrees of latitude, and wherever the picture is the
  service's white no-data, the fixed map stays; low fog and stratus are warm and show
  as clear; cold snow and ice can show as cloud; the picture is two to three hours
  old.
- **A failed or slow fetch** keeps the fixed map, with one console warning.

## The one production dependency: `3d-tiles-renderer`

The workspace keeps production code dependency-free. `3d-tiles-renderer` is the one
recorded exception, contained in this private package:

- It is pinned EXACTLY (`0.5.3`): 0.x minors have broken APIs. An upgrade is its own
  commit, with the globe lab's smoke run.
- `three` is a peer; the lab maps it to the framework's copy, so a page runs one
  three.
- It pulls eight transitive packages (for `pnpm audit`): `@mapbox/vector-tile`,
  `@mapbox/point-geometry`, `@types/geojson`, `pbf`, `resolve-protobuf-schema`,
  `protocol-buffers-schema`, `pmtiles`, `fflate`. The page never loads them: they sit
  behind dynamic `import()` in the vector-tile plugins.
- Its build chunks carry no licence header, so the look-dev deploy ships `LICENSE`
  beside them (the route's `notice`; Apache-2.0, section 4(a)).

### The patch: a tile that is not ready keeps its parent drawn

`patches/3d-tiles-renderer@0.5.3.patch` (at the workspace root, wired in
`pnpm-workspace.yaml`'s `patchedDependencies`) changes two rules of when a child tile
may replace its drawn parent:

- A child tile that FAILED to load counts as not ready, so its parent stays drawn over
  that area instead of leaving a hole. The globe lab's smoke proves it: with every
  level 2-3 tile answering 404, no probe is black (81 of 81 were without the patch).
- A child tile also waits for the renderer's optional `isTileReady( tile )` (false:
  not ready yet). Only the child's own term asks it, not the parent's hold, so a
  parent already drawn stays drawn. The street map installs it (`mapReady` in
  `globe-osm-overlay.ts`): a near tile at the map's coarsest zoom or finer waits for
  its map, so the relief never swaps a mapped tile for bare finer ones. A traversal
  test runs the bundled function itself (`globe-osm-map-ready.test.ts`).

The library's build is what the page runs, so the patch edits the bundled chunk and,
for readers, the same lines in `src/`. It is not reported upstream yet; an upgrade
must re-check whether the patch still applies.

## Development

`pnpm test`: format, lint, check:cycles, typecheck, typecheck:tests, test:unit
(vitest, Node). No build and no e2e: the browser check is the design system's, which
`test:changed` selects on any change here (the served-by edge). That gate only opens
the globe lab and checks that it draws; run the lab's smokes on demand
(`GpsPlusSlamJs_DesignSystem/README.md`, "The browser tests").
