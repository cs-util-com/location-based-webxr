# Design system labs: import other packages by name, and check every lab import

Plan for `GpsPlusSlamJs_DesignSystem`'s 3D pages (`3d/`, `labs/`) and the four packages they load: `GpsPlusSlamJs_AppFramework`, `GpsPlusSlamJs_Osm`, `GpsPlusSlamJs_OsmDemo` and `GpsPlusSlamJs_Globe`. All file:line references are at `origin2/main` 4248e8d03.

## 1. The problem

### In plain words

- The design system's look-dev page and labs load other packages' TypeScript source over HTTP, by URL path. The dev server maps four path prefixes to four packages' `src/` folders and strips the types on the fly:
  - `/fw/` to the framework (`GpsPlusSlamJs_DesignSystem/serve-routes.mjs:119-123`);
  - `/osm/` to OsmDemo, an app (`serve-routes.mjs:124-128`);
  - `/osm-lib/` to the Osm library (`serve-routes.mjs:132-136`);
  - `/globe/` to the globe package (`serve-routes.mjs:157-161`).
- The labs import whatever file they need, public or not: 40 distinct framework modules, 17 Osm modules (plus 8 fixture files fetched by the building geometry lab), 5 OsmDemo modules and 56 globe modules. Seven of the 40 framework modules and seven of the 17 Osm modules are not built entries of their package, so no npm consumer could import them:
  - framework: `test-utils/shadow-oracle`, `visualization/shadow-receiver`, and five atmosphere modules (`atmosphere-lut-mapping`, `cloud-column`, `look-presets`, `water-polish`, `water-surface-material`);
  - Osm: `mesh/barrier-volumes`, `mesh/barriers`, `mesh/feature-colours`, `mesh/poi-models`, `mesh/poi-primitives`, `mesh/roads`, `model/below-surface`.
- Nothing that runs on a framework, Osm or OsmDemo commit knows about these imports:
  - The design system declares no dependency on any of them (`GpsPlusSlamJs_DesignSystem/package.json`), so pnpm never selects it.
  - The fast gate's import graph resolves relative and package-name specifiers only (`scripts/test-changed/impact-graph.mjs:162-198`); a path such as `/fw/x.js` resolves to nothing, so the graph never reaches a lab.
  - `SERVED_BY` (`scripts/test-changed/select.mjs:59-62`) selects the design system only for a globe change. The comment above it (`select.mjs:49-54`) leaves the framework and OsmDemo out on purpose, to keep the design system's browser suite (about 11.5 min, `scripts/ci/jobs.mjs:74`) off every framework commit.
  - The one root check of served imports, `tests/repo-config/atmosphere-served-imports.test.js`, walks the framework's atmosphere folder, the globe sources and the terrain lab's served modules. It checks that a file exists and keeps the served dialect; it never checks the NAMES a lab imports, and it does not see the look-dev page's, the AR shadows lab's, the city look lab's or the building geometry lab's imports.
- CI does select the design system on a framework, Osm or OsmDemo change (`scripts/ci/affected.mjs:44-49`, `CI_SERVED_BY`), and its unit stage crawls every page's import graph through the route table (`build-lookdev.test.mjs:167-173`, reading each file at `build-lookdev.mjs:262-264`). So CI catches a MISSING FILE. It does not catch a missing EXPORT NAME on a page no browser test opens.

### What a developer observes today

- **A renamed export breaks five pages with every gate green, CI's full run included.**
  - Rename `GROUND_COLOUR` in `GpsPlusSlamJs_OsmDemo/src/surface-colours.ts:41`. The compiler makes you update OsmDemo's own importers, and you do.
  - Fast gate: OsmDemo runs; the design system is not selected (see above). Green.
  - CI on the pull request: the design system is selected. Its unit stage builds the city look lab (`build-lookdev.test.mjs:721-745`), which only reads files: green. Its browser stage opens no city look page: `3d/pages.fast.spec.mjs:42-51` lists those pages with no ready signal and no test navigates to them, and `labs/city-look/city-look.smoke.spec.mjs` runs only with `DS_E2E_TIER=full` (`3d/playwright.config.mjs:48-58`), which no workflow sets (`tests/repo-config/ci-jobs.test.js:500-501`). Green, with or without the `full-ci` label.
  - In the browser: `labs/city-look/city-look-harness.js:28` imports `{ GROUND_COLOUR }` from `/osm/surface-colours.js`, and all five variant pages load that harness (`o1-quiet-greens.js:15`, `o2-painted-ground.js:14`, `o3-page.js:6`, `v0-today.js:7`, `v2-page.js:6`). The browser refuses to link the module ("does not provide an export named"), each page stays blank, and a console line is the only sign.
- **A renamed file breaks a lab with the local gate green; only CI notices.**
  - Rename `GpsPlusSlamJs_AppFramework/src/visualization/shadow-receiver.ts`. It is not a built entry, so `framework-deep-imports-are-built.test.js` does not look at it, and the framework's compiler updates its own importers.
  - Fast gate, and a full local run without `GATE_SKIP_BROWSER_STAGES`: green, the design system is never selected.
  - `labs/ar-shadows/ar-shadows-lab.js:14` still imports `/fw/visualization/shadow-receiver.js`. CI's design system unit stage fails reading it, and its per-PR browser test "the AR shadows lab opens and draws without errors" (`3d/pages.fast.spec.mjs:373`) fails on the 404. The branch preview build fails too (`scripts/build-site.mjs:435` crawls every page). The developer learns it from a CI job that takes about 22 minutes (`scripts/ci/jobs.mjs:74-82`), after the push.

## 2. The target

### The leaf and the labs

- The package has two halves with different contracts:
  - **The leaf:** `design.css` (the sheet apps vendor verbatim), `catalog.css`, the catalog `index.html`, `hud-design-brief.md`, `check-tokens.mjs`, `vendor.mjs`, `leaks.mjs`, `shoot.mjs` and `config/`. It reaches no other package: the catalog page links only `design.css` and `catalog.css` and runs one inline script (`index.html:20-21`, `index.html:905`).
  - **The labs:** `3d/`, `labs/`, and the tooling that serves, deploys, measures and tests them (`serve.mjs`, `serve-routes.mjs`, `build-lookdev.mjs`, `test-route-loader.mjs`, `measure-*.mjs`, `shoot-3d.mjs`, `start-aux-server.mjs`).
- The split stays a folder boundary inside one package, held by the resolver test below: the catalog page's module graph has no edge into another package. A package split is weighed under alternatives and not done here.
- The design tokens are CSS custom properties in `design.css`'s `tokens` layer, held by `check-tokens.mjs`; there is no token file to split out. The diamond marker's copies (the catalog's `.diamond`, the framework's `diamond-marker-texture.ts`, the HUD demo's SVG) are already held attribute for attribute by `tests/repo-config/design-accent-copies.test.js`. Neither is part of this coupling, and this plan leaves both alone.

### The import rule for labs

- A lab module imports another workspace package in one of two ways, and imports no app:
  - **A published library (`gps-plus-slam-app-framework`, `osm-h3`) by its package name**, through a subpath its `exports` map lists and its build emits (the entry lists in `GpsPlusSlamJs_AppFramework/config/tsdown.config.ts` and `GpsPlusSlamJs_Osm/config/tsdown.config.ts`). Each page's import map maps that exact name to the source route (`"gps-plus-slam-app-framework/geo/solar-position": "/fw/geo/solar-position.js"`), as the globe lab's map does today (`labs/globe/index.html:9-40`). A prefix entry does not work: `exports` subpaths have no `.js`, and the route table rewrites only a `.js` request to its `.ts` source (`serve-routes.mjs:216-217`, `serve-routes.mjs.md:45`).
  - **The private globe package by its route path (`/globe/...`)**, as today. The globe lab assembles about fifty globe internals so that each pass can be switched on its own (`labs/globe/globe-lab.js:15-154`); the package's own entries (`./view`, `./editor`) hide exactly those. The globe lab is the globe's development page and its only browser check (`GpsPlusSlamJs_Globe/README.md:135-140`), so it stays a white-box reader of that package.
- A module worker imports by package name too, through the worker view (`/w/`, `serve-routes.mjs:45-64`), because import maps do not apply inside a worker; `WORKER_IMPORTS` lists the names.
- Modules that the labs use today and the build does not emit (the 7 + 7 listed in section 1) stay importable through a named exception list in the resolver test, each with its reason. The list may only shrink. A module leaves it by becoming a built entry when a consumer outside the labs needs it, or by the lab dropping it.
- Fetched data (the building geometry lab's `/osm-lib/testdata/` fixtures, `/globe-assets/`) is not a module import and keeps its route.

### Which helpers move where

The five OsmDemo modules the labs import (six import lines), judged by who uses them:

- **`terrain-texture.ts` moves to the Osm library, `src/elevation/terrain-texture.ts`.**
  - It is shared behaviour: OsmDemo's `building-view.ts` and the terrain lab's worker (`labs/terrain/terrain-worker.js:33`) both turn an Osm `HeightfieldData` into texture data that a vertex shader samples. Its only import is that type (`GpsPlusSlamJs_OsmDemo/src/terrain-texture.ts:34`), which becomes relative next to `elevation/heightfield.ts`.
  - It becomes a built entry and part of the `osm-h3/elevation` barrel.
- **`heat-colours.ts` moves to the Osm library, `src/score/heat-colours.ts`.**
  - It turns affordance scores into colours (`heat-colours.ts:1-20`): the scale it colours is Osm's score. OsmDemo imports it in 13 places, tests included; the city look harness draws OsmDemo's heat overlay with it (`city-look-harness.js:27`, `:83`, `:172`). It imports nothing.
  - It becomes a built entry and part of the `osm-h3/score` barrel.
- **`sun-position.ts` moves to the framework, `src/geo/sun-direction.ts`.**
  - `sunDirection(angles)` turns sun angles into a render-frame direction; the look-dev page drives the framework's sky with it (`3d/lookdev.js:60`, `:594`, `:721`), and OsmDemo uses it in four files. The framework's `geo/solar-position.ts`, already a built entry the globe lab imports (`globe-lab.js:149`), produces those angles, so the two sit together.
  - The direction function and its two types move; a constant only OsmDemo reads (`MIN_SUN_EYE_ANGLE_RAD`, `sun-position.ts:75`) stays in OsmDemo with its test.
  - It becomes a built entry; the framework's changelog records the new subpath.
- **`surface-colours.ts` stays in OsmDemo.** The labs read one value from it, `GROUND_COLOUR` (`city-look-harness.js:28`, `o2-painted-ground.js:12`), and the Osm library already exports the same value as `DEFAULT_GROUND_RGB` (`GpsPlusSlamJs_Osm/src/mesh/ground-tint.ts:64`, exported by the `osm-h3/mesh` barrel, `mesh/index.ts:250`). The two labs take it from there. That OsmDemo holds a second copy of the city's ground colour is filed as a follow-up note in OsmDemo's `docs/`, not changed here.
- **`easing.ts` stays in OsmDemo.** The look-dev page uses its one-line `smoothstep(t)` as an easing curve (`3d/lookdev.js:61`, `:503`, `:1380`). The design system already holds its one copy of that one-liner, `smoothstep(edge0, edge1, x)` (`labs/terrain/terrain-style.js:74`); the page uses it as `(t) => smoothstep(0, 1, t)`, which equals the OsmDemo curve on `[0, 1]` and clamps outside it.
- With these moves no lab imports OsmDemo, and the `/osm/` route is removed.

### The resolver test

- **`tests/repo-config/lab-imports.test.js`**, in the root `test:repo-config` stage, which every fast gate and every CI run executes whatever else they select (`select.mjs`, `gateCommands`).
- **The walk is the deploy builder's.** The page-graph crawl inside `build-lookdev.mjs` (static imports, literal dynamic imports, module workers, the worker view, each page's import map) moves into `GpsPlusSlamJs_DesignSystem/lab-graph.mjs`, which returns, per page, each module and each import record (specifier, resolved file, imported names, kind). `build-lookdev.mjs` and the test both use it, so the test resolves exactly what the deploy ships.
- **For every page** (`discoverEntries` plus the catalog `/index.html`) and every import that leaves the design system, it fails, naming the page, the module, the line and the specifier, when:
  - the target file does not exist;
  - a named or default import is not exported by the target. Exports are read from the type-stripped source (`module.stripTypeScriptTypes`), following `export * from` and `export { x } from` through relative and import-mapped specifiers; a namespace import and a dynamic import check the file only;
  - a bare name is not in the page's import map (for a worker: in `WORKER_IMPORTS`);
  - the spelling breaks the import rule: a route path into `/fw/` or `/osm-lib/` for a module; a framework or Osm subpath that matches no `exports` key or pattern; a subpath the build does not emit and the exception list does not name; any import of OsmDemo;
  - the catalog page's graph has any edge into another package (the leaf contract).
- **Must-fail cases**, each planted in a fixture page: a missing file, a renamed export, a name reached only through `export *`, an unmapped bare name, a route-path import, a non-entry subpath, an OsmDemo import, a leaf edge.
- **It replaces `atmosphere-served-imports.test.js`** once it holds every assertion that file makes: the served dialect (no `enum`, no parameter properties, `.js`-suffixed relatives), each page held to its own import map (the carrier labs, `atmosphere-served-imports.test.js:189-265`), and the worker graph with no import map (`:267-350`). The atmosphere folder's own entry list (`:102-130`), which covers modules no page reaches yet, stays as extra entries.
- **The parser.** Export names are read with `es-module-lexer`, a small dependency-free lexer, added as a root dev dependency: it skips comments and strings, which a regular expression does not (the deploy builder once read prose as an `export` statement, `build-lookdev.mjs.md`). This touches the root `package.json` and the lockfile, so that one commit runs the full cascade.

### The `SERVED_BY` change

- **No new edge.** `SERVED_BY` keeps its two entries (`select.mjs:59-62`).
  - The resolver test runs on every fast gate, so a broken lab import fails in seconds whatever changed.
  - Once the labs import the framework and Osm by package name, the fast gate's import graph resolves those imports through `exports` to the source (`impact-graph.mjs:173-198`). A change a lab module reaches then selects the design system as a dependent, which runs its static and unit stages without the browser suite. A change no lab reaches selects nothing extra. A blanket edge would select it on every framework commit.
- **The comment and the sidecar are rewritten.** `select.mjs:46-58` and the "served-by edges" section of `select.mjs.md` say why the framework is not an edge in terms that no longer hold, and cite documents outside this repository; both go. The cost they name (the browser suite on every framework commit) applies to a run without `GATE_SKIP_BROWSER_STAGES`: the per-commit gate skips browser stages for changed packages and dependents alike (`scripts/test-timing/projects.mjs`, `gateStages` and `gateBaseCommand`).
- **`CI_SERVED_BY` (`scripts/ci/affected.mjs:44-49`) loses `GpsPlusSlamJs_OsmDemo`** when the `/osm/` route goes; `tests/repo-config/ci-affected.test.js` keeps requiring an edge for every folder the design system serves. The framework and Osm edges stay: CI's per-PR browser tier is where the lab pages boot.
- **What stays outside the local gate, as today:** the labs' browser suite on a framework or Osm change runs on CI only. A full local run without `GATE_SKIP_BROWSER_STAGES` takes dependents from pnpm's graph (`gateCommands` without `dependents`), where the design system is not a dependent; and when the import graph cannot be built, the fast gate falls back to pnpm's dependents too (`graph-dependents.mjs`). The resolver test still runs in both.

## 3. Milestones

Each is one pull request. No code comment, test name or commit message names a milestone.

### M1: the resolver test

- **Changes:**
  - `GpsPlusSlamJs_DesignSystem/lab-graph.mjs` with its sidecar and a unit test; `build-lookdev.mjs` and its sidecar use it, with no change to what it emits.
  - `tests/repo-config/lab-imports.test.js` with the existence, export-name, import-map and leaf checks. The spelling checks are not on yet: today's route paths pass.
  - Root `package.json` and lockfile: `es-module-lexer`.
  - About 8 files.
- **Test first:**
  - The planted fixtures fail for the right reason: a renamed export names the page, the module and the missing name; a missing file names the specifier.
  - Then the real tree passes. Locally, the rename from section 1 (`GROUND_COLOUR`) turns the test red, and the result is written in the pull request, not committed.
  - `build-lookdev.test.mjs` stays green unchanged: it pins that the extraction emits the same files.
- **Risk:**
  - False reds from the export reader (a re-export shape it misses). Each shape in the framework, Osm and globe sources gets a fixture case.
  - Run time: every module the pages reach outside `/vendor/` is stripped and lexed on each run; `/vendor/` is not parsed. Measure and report it in the pull request.
- **Labs keep working:** no lab file changes.

### M2: helpers that belong to the Osm library

- **Changes:**
  - Move `terrain-texture.ts` to `GpsPlusSlamJs_Osm/src/elevation/` and `heat-colours.ts` to `GpsPlusSlamJs_Osm/src/score/`, each with its test and sidecar; add both to the Osm entry list and barrels; update OsmDemo's importers.
  - The terrain worker imports `/osm-lib/elevation/terrain-texture.js` and the city look harness `/osm-lib/score/heat-colours.js` (route spelling until M5). The harness and `o2-painted-ground.js` take the ground colour from `/osm-lib/mesh/ground-tint.js` as `DEFAULT_GROUND_RGB`; in M5 that becomes the built `osm-h3/mesh` barrel or an exception, whichever the page's boot cost allows (the city look modules already import mesh modules one by one).
  - The Osm README lists the two modules; OsmDemo's README "Structure" list drops `heat-colours.ts`.
  - The moved files' headers and sidecars are rewritten to what the code does and why; the lines that cite plans, decision codes or people go.
  - The follow-up note on OsmDemo's second ground colour.
  - About 35 files.
- **Test first:**
  - The resolver test gains the rule "no lab imports OsmDemo", seen red with today's six imports listed; it goes green as each import moves (the `surface-colours` and `easing` imports turn green in M3).
  - Each moved test passes unchanged in its new package, under Osm's stricter compiler options (`erasableSyntaxOnly`, `verbatimModuleSyntax`).
- **Risk:**
  - New public API in `osm-h3` (a minor version at its next release).
  - A behaviour change hidden in a move. Mitigation: a pure move plus import edits, the tests moved verbatim.
- **Labs keep working:** each lab import changes in the commit that moves its module; the resolver test proves every lab import resolves after every commit.

### M3: the framework helper, the easing curve, and the end of `/osm/`

- **Changes:**
  - Move `sunDirection` and its types to `GpsPlusSlamJs_AppFramework/src/geo/sun-direction.ts` with its test and sidecar; add a tsdown entry and a changelog line; OsmDemo imports it by package name.
  - The look-dev page imports it as `/fw/geo/sun-direction.js`; it and `3d/preset-glide.js` take `smoothstep` from `labs/terrain/terrain-style.js`, and their sidecars stop naming OsmDemo's curve (`preset-glide.js:8`, `preset-glide.js.md:56`).
  - Remove the `/osm/` route, its test cases and its sidecar lines; drop the `osm/` expectations from `build-lookdev.test.mjs`; drop `/osm/` from `atmosphere-served-imports.test.js`'s terrain routes; drop OsmDemo from `CI_SERVED_BY` and its tests and sidecar.
  - About 30 files.
- **Test first:**
  - "No lab imports OsmDemo" goes fully green.
  - A route-table test that `/osm/` resolves to the package root as a static path now, not to OsmDemo.
  - An `affected.test.mjs` case: an OsmDemo-only change no longer selects the design system.
- **Risk:**
  - New public API in the framework (minor version).
  - The look-dev easing changes outside `[0, 1]` (it now clamps). A unit test pins `ease(t)` for `t` in `[0, 1]` against the old curve. Whether `preset-glide.js` ever passes a `t` outside that range is not checked yet: the first commit checks it, and if it does, the clamp is named in the pull request as a behaviour change.
- **Labs keep working:** the route is removed only in the last commit, after the resolver test shows no import of it.

### M4: the framework by package name

- **Changes:**
  - The nine lab files that import `/fw/` (39 import lines: `3d/lookdev.js`, `3d/panel.js`, `3d/parity.js`, `3d/sun-clouds.js`, `labs/ar-shadows/ar-shadows-lab.js`, `labs/globe/globe-lab.js`, `labs/globe/globe-perf-stats.js`, `labs/terrain/terrain-lab.js`, `labs/globe/globe-cloud-shell-field.test.mjs`) import `gps-plus-slam-app-framework/<subpath>`; each page that loads them gains exact import-map entries.
  - The exports-to-source mapping in `impact-graph.mjs` moves into a small shared module that the impact graph, `test-route-loader.mjs` (for `node --test` and the Playwright config) and the resolver test all use.
  - The resolver test turns on the framework spelling rule and its exception list (seven modules).
  - `select.mjs` comment and `select.mjs.md` rewritten as in section 2.
  - `knip.json`'s design system `ignoreUnresolved` loses the framework paths.
  - About 30 files.
- **Test first:**
  - The resolver test's framework spelling rule, seen red listing the 39 route imports.
  - An `impact-graph.test.mjs` case: a change to a framework module that a lab file imports by package name reaches `GpsPlusSlamJs_DesignSystem`, and a change to one no lab imports does not.
  - A `test-route-loader.test.mjs` case: a package name resolves to its source.
- **Risk:**
  - A page whose map misses a name that a shared module needs (the carrier-lab trap): the resolver test checks every page against its own map.
  - The design system now runs on framework commits that reach a lab: measure its static and unit stages and report the time.
- **Labs keep working:** both spellings resolve to the same served file, so pages work at every commit; the spelling rule turns on in the last commit.

### M5: Osm by package name, and the terrain worker through the worker view

- **Changes:**
  - The eleven lab files that import `/osm-lib/` (about 40 import lines, among them the five city look modules, `labs/building-geometry/building-geometry.js`, `labs/terrain/terrain-lab.js` and `terrain-worker.js`) import `osm-h3/<subpath>`; their pages gain map entries.
  - The terrain lab starts its worker through `/w/`, and `WORKER_IMPORTS` lists the Osm subpaths the worker needs. The test that holds `WORKER_IMPORTS` equal to the globe page's map (`serve-routes.test.mjs`) becomes "equal to every page that starts a worker, for the names they share".
  - The resolver test turns on the Osm spelling rule and its exception list (seven modules).
  - About 35 files.
- **Test first:**
  - The Osm spelling rule, seen red listing the route imports.
  - A `build-lookdev.test.mjs` case: the terrain lab's worker graph is emitted under `w/` with its names rewritten.
- **Risk:**
  - The worker view is used by one worker today (the globe city's); the terrain worker is the second. Its negative control (`labs/globe/globe-worker-view.smoke.spec.mjs`) shows the mechanism; the terrain compare page's per-PR test (`3d/pages.fast.spec.mjs:345-370`) boots the terrain lab in its frame on CI. Whether that boot starts the worker is not checked yet; if it does not, M5 adds a worker-ready assertion to that test.
- **Labs keep working:** as in M4.

### M6: fold the old check and write the rule down

- **Changes:**
  - Delete `atmosphere-served-imports.test.js` once each of its assertions has a named counterpart in the resolver test (listed in the pull request).
  - The design system README gains "Two halves" (leaf and labs) and the import rule; the framework, Osm and globe READMEs' "served" sections say which spelling labs use and that the resolver test holds it; the design system's `docs/lessons-learned.md` records that file existence is not import validity.
  - Touched lines that cite outside documents are cut (README lines 8, 108 and 126 if touched, `Globe/README.md:3-7`, `Osm/README.md:14-15`).
  - About 10 files.
- **Test first:** before the deletion, the planted cases of the old test are run against the new one, and each fails there for the same reason.
- **Risk:** losing a guarantee in the fold. Mitigation: the one-to-one list in the pull request.
- **Labs keep working:** no lab file changes.

## 4. What consumers and other developers see

- **npm consumers of `gps-plus-slam-app-framework`:** one new subpath, `geo/sun-direction` (`sunDirection` and its angle and vector types), in the next minor release. Nothing is removed.
- **npm consumers of `osm-h3`:** `elevation/terrain-texture` and `score/heat-colours`, and their names in the `elevation` and `score` barrels, in the next minor release. Nothing is removed.
- **OsmDemo:** imports change, behaviour does not. No page loads its source any more, so its files no longer need to keep the served dialect.
- **Framework and Osm developers:**
  - Renaming or removing something a lab imports fails `test:repo-config` within seconds on the fast gate, naming the page, the module and the name.
  - A change a lab reaches also runs the design system's static and unit stages.
  - Internal modules outside the exception list can be refactored without touching a lab.
- **Lab authors:**
  - Import the framework and Osm by package name and add one import-map line per subpath; the resolver test names the missing line.
  - The globe stays at `/globe/`; `/osm/` is gone.
  - A module the build does not emit needs an exception with a reason, or a built entry.
- **The deployed look-dev site:** the `osm/` folder is no longer emitted; no page URL changes.
- **CI:** an OsmDemo-only pull request no longer runs the design system's job.

## 5. Alternatives considered

- **Only widen `SERVED_BY` (the framework, Osm and OsmDemo select the design system).**
  - For: a three-line change. The design system's unit stage would crawl every page on each such commit, so a renamed FILE fails locally. On the per-commit gate it costs the design system's static and unit stages, not its browser suite, which that gate skips for every package.
  - Against: it does not catch a renamed EXPORT. The first case in section 1 stays green, because no gate opens the city look pages. A full local run without `GATE_SKIP_BROWSER_STAGES` would gain the 11.5-minute browser suite on every framework, Osm and OsmDemo change, which is what the current comment rejects. It selects the design system on framework changes no lab reaches. The labs keep importing internals, so routine refactors keep breaking them.
  - Verdict: rejected. The export-name case decides it.
- **Only the resolver test (M1), keeping route paths and internal imports.**
  - For: about 8 files. It catches both cases of section 1 in seconds on every commit, whatever is selected. It is the most valuable step per file changed, which is why it comes first.
  - Against: labs keep reaching modules no consumer can import, so framework and Osm refactors keep breaking labs, now loudly. The design system's unit tests that run lab code against the framework (`labs/globe/globe-cloud-shell-field.test.mjs`) still never run locally on a framework change. The route paths contradict the no-build convention of mapped bare specifiers.
  - Verdict: a valid place to stop if the remaining milestones are judged not worth their size; open question 1.
- **Every package, the globe included, only through a small `exports` surface.**
  - For: one rule with no exception.
  - Against: the globe lab composes about fifty globe internals (`globe-lab.js:15-154`); either the globe's `exports` grows into a copy of its `src/` listing, or the lab loses its per-pass switches.
  - Verdict: rejected.
- **Move the globe lab into the globe package.**
  - For: its imports become relative, its smoke specs become the globe's own browser stage, and the `SERVED_BY` globe edge disappears.
  - Against: the dev server, the route table, the worker view, the deploy builder and the fast-tier spec all live in the design system. The terrain and city look labs import globe modules too. About 90 files move.
  - Verdict: not in this plan; open question 5.
- **Split the design system into two packages (leaf and labs).**
  - For: the leaf would literally have no edges, and a labs package could declare its dependencies in its manifest.
  - Against: about 330 of the package's 358 tracked files move, and 23 code and config files outside it name its path (CI jobs, `scripts/build-site.mjs:64`, repo-config tests). No gate would run differently: the leaf's stages take seconds, and the resolver test holds the leaf's contract.
  - Verdict: rejected for now.
- **Declare the framework and Osm as dev dependencies of the design system.**
  - For: pnpm's graph and knip would see the edge, so a full local run and the import-graph fallback would run the design system as a dependent too.
  - Against: the labs never resolve these packages through `node_modules`; the manifest would describe something the code does not do. CI already selects through `CI_SERVED_BY`.
  - Verdict: open question 4.
- **Serve extensionless requests and map whole packages with one prefix entry.**
  - For: one import-map line per package instead of one per subpath.
  - Against: the deployed site is static, so an extensionless file would be served without a JavaScript type and the builder would have to rewrite every specifier. A prefix entry maps every subpath, so the browser would no longer refuse a non-`exports` subpath. The route table refuses extensionless requests on purpose (`serve-routes.mjs.md:45`).
  - Verdict: rejected.
- **Lab-local copies of the OsmDemo helpers, held by drift tests.**
  - For: no package moves.
  - Against: `terrain-texture` and `heat-colours` are behaviour, and a second implementation of behaviour is what the one-implementation rule forbids; a drift test on code is weaker than one implementation.
  - Verdict: rejected.

## 6. Open questions

1. **Stop after M1 to M3?** Those three catch every case of section 1, retire `/osm/` and remove OsmDemo from the labs, in about 75 files. M4 to M6 change the spelling (about 75 more files) for the no-build convention, the exact import graph and fewer lab breaks on refactors. Default: do all six.
2. **The exception lists (7 framework, 7 Osm modules):** keep them as named exceptions (default), or make some of them built entries and so public API? The five atmosphere modules belong to the framework's sky that npm consumers already use, which argues for entries; `test-utils/shadow-oracle` is a test oracle, which argues for an exception.
3. **Homes of the moved helpers:** `heat-colours` in Osm `score/` (default) or the framework's `visualization/`? `sunDirection` in the framework's `geo/` (default) or `visualization/atmosphere/`? Whether it can share a core with `ar/sun-check-geometry.ts`'s `sunDirectionNue` is a separate follow-up.
4. **Dev dependencies on the framework and Osm in the design system's manifest:** add them (a full local run then runs the design system as a dependent) or not (default)?
5. **The globe lab's home:** keep it in the design system as the globe's white-box development page (default), or plan its move into the globe package?
6. **Workers:** the worker view with package names (default), or route paths kept inside workers as a second exception?
7. **Coverage beyond imports:** should the city look gallery get a boot test in the fast tier, so that a runtime error there (not only a link error) is caught? Today no gate opens those pages. Should the resolver test also check literal `fetch` URLs under routes (the building geometry fixtures)?
8. **The parser:** `es-module-lexer` as a root dev dependency (default), or a regular-expression export reader with no new dependency?

## 7. Size

- Files touched, by milestone:
  - M1: about 8;
  - M2: about 35;
  - M3: about 30;
  - M4: about 30;
  - M5: about 35;
  - M6: about 10.
  - Total: about 150 files, in six pull requests, none above about 40.
- New code: the resolver test (about 300 lines), `lab-graph.mjs` (about 150 lines, moved out of `build-lookdev.mjs`), the shared exports-to-source module (about 60 lines), and loader and fixture changes (about 100 lines).
- Removed: `atmosphere-served-imports.test.js` (350 lines), the `/osm/` route and its tests, and the route-path import lines replaced by package names.
- Mechanical edits: about 80 import lines in about 20 lab files, about 60 import-map lines in about 12 pages, and the importers of the three moved helpers (13 sites for `heat-colours`, 4 files for `sunDirection`, 1 for `terrain-texture`).
- Lines citing outside documents, decision codes or people that the touched lines carry: about 30 to 40, mostly in the three moved helper headers and sidecars, `serve-routes.mjs` and its sidecar, `select.mjs` and its sidecar, and `atmosphere-served-imports.test.js` (deleted).

## Related plans

Four plans that each remove one coupling between packages or folders, written together:

- [AppFramework runtime core: one direction between `ar/`, `state/`, `visualization/` and `composition/`](../../GpsPlusSlamJs_AppFramework/docs/2026-12-05-2107-framework-runtime-core-layering-plan.md)
- [Recording format: one owner for the action stream and its time - plan](../../GpsPlusSlamJs_AppFramework/docs/2026-12-05-2107-recording-format-owner-plan.md)
- [Site origin and the printed-QR launch route: refactoring plan](../../GpsPlusSlamJs_AppFramework/docs/2026-12-05-2107-site-origin-and-qr-route-plan.md)
- [Recorder review step, and the editor blocks it needs: the plan that builds on these four](../../GpsPlusSlamJs_EditorKit/docs/2026-12-06-0752-recorder-review-editor-blocks-plan.md)
