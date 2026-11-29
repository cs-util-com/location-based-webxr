// Single source of truth for every package's test gate: stage order,
// canonical commands, and which JSON reporter (if any) provides exact test
// counts. This is the multi-package replacement for the library pilot's
// stages.mjs — one ProjectConfig per workspace package (plus one for the
// workspace root chain). Both shells (timed-stage.mjs, run-gate.mjs) resolve
// their project from the invoking cwd, and chain-guard.mjs cross-checks each
// project against its package.json chain scripts on every gate run.
//
// Commands run through a shell (`&&` is allowed) with the package's and the
// workspace root's node_modules/.bin on PATH, exactly like the previous
// inline package.json scripts. They live here rather than inline in
// package.json for the same reasons as the pilot (see stages.mjs upstream):
// compound commands survive, and "any forwarded arg ⇒ filtered run" stays
// trivially detectable.
//
// knip caveat (same as the pilot): binaries that now appear only here
// (jscpd, dpdm, depcruise, stylelint, …) are invisible to knip's
// package.json-script analysis; affected devDependencies need
// ignoreDependencies entries in the root knip.json.

import path from "node:path";

import { onGithubRunner } from "./stage-args.mjs";

/**
 * @typedef {Object} StageConfig
 * @property {string} name - pnpm script name; also the md row label
 * @property {string} command - canonical shell command (full-suite form)
 * @property {'vitest' | 'playwright' | null} counts - JSON reporter to inject
 * @property {readonly string[]} [filteredRunArgs] - appended (before the
 *   forwarded args) ONLY when a run is filtered by forwarded args; full-suite
 *   and CI runs never see them.
 * @property {string} [filteredRunCommand] - cheaper base command substituted
 *   ONLY on filtered runs (e.g. test:unit without --coverage — speedup plan
 *   C.1); recorded full-suite and CI runs always use `command`.
 * @property {string} [fastGateCommand] - cheaper base command for the
 *   PER-COMMIT gate only (`GATE_SKIP_BROWSER_STAGES` set, see
 *   `gateBaseCommand`); CI, the milestone run and every recorded run keep
 *   `command`. The framework's unit stage drops `--coverage` this way
 *   (gate-speed plan 2026-10-04, G4).
 * @property {boolean} [readsUpstreamSources] - true for a stage that reads
 *   another workspace package's SOURCE files; a dependent then keeps it in the
 *   per-commit gate (see `DEPENDENT_TRIM_STAGES`)
 * @property {boolean} [nestedGate] - true for a root cascade row that runs a
 *   whole package gate (`packageGateStage`). The stage watchdog does not
 *   watch it: its leaf stages are watched one level down, so a stall names
 *   the leaf (stall-watch.mjs).
 * @property {number} [stallMinutes] - this stage's own silence limit for the
 *   stage watchdog, in minutes, for a stage that is legitimately silent for
 *   longer than the default (none today); GATE_STALL_MIN still wins.
 * @property {boolean} [wrapperScript] - default true. false = the package.json
 *   script of the same name intentionally does NOT route through
 *   timed-stage.mjs (e.g. build:framework: dev flows and Playwright
 *   webServer `pnpm run dev` spawns reference the script and must not
 *   record timing rows); the gate still runs this stage via its `command`.
 * @property {boolean} [narrowable] - true for a stage whose command may cut
 *   itself to the changed area inside a `test:changed` run (the Tour
 *   Viewer's e2e through scripts/e2e/run-projects.mjs). Such a run records no
 *   timing row (`narrowedStageRun` in scripts/e2e/project-runs.mjs).
 */

/**
 * @typedef {Object} ProjectConfig
 * @property {string} name - display name used in the generated md header
 * @property {string} dir - directory relative to the workspace root ('.' for
 *   the root project); also the cwd key the shells resolve against
 * @property {readonly StageConfig[]} stages
 * @property {readonly string[]} chainNames - package.json `&&` chain scripts
 *   that chain-guard cross-checks against the stage order
 */

/** Name of the synthetic full-gate row; only run-gate.mjs writes it. */
export const TOTAL_STAGE = "total";

/** Shared build:framework stage: skips the (identical) framework build when
 * dist/ is already fresh — the cascade otherwise rebuilds it once per
 * consumer package (speedup plan C.2). wrapperScript false: the package.json
 * build:framework script stays a RAW unconditional build because dev flows
 * and Playwright webServer `pnpm run dev` spawns call it and must neither
 * record timing rows nor inherit the skip. */
const BUILD_FRAMEWORK_STAGE = Object.freeze({
  name: "build:framework",
  command:
    "node ../scripts/build-workspace-package-if-stale.mjs gps-plus-slam-app-framework GpsPlusSlamJs_AppFramework",
  counts: /** @type {null} */ (null),
  wrapperScript: false,
});

/** The same, for the OSM library.
 *
 * Unlike `build:framework` this must run BEFORE `typecheck`, not after it.
 * OsmDemo resolves `gps-plus-slam-osm` through the package `exports`, i.e.
 * through dist — where RecorderApp maps the framework to SOURCE via tsconfig
 * `paths` and so never needs the framework built to typecheck. Nothing else in
 * the workspace builds this package, so with the stage missing entirely the
 * Cloudflare deployment of /osm/ failed on "Cannot find module
 * 'gps-plus-slam-osm'" while every local run passed against a stale dist left
 * behind by an earlier e2e run. */
const BUILD_OSM_STAGE = Object.freeze({
  name: "build:osm",
  command:
    "node ../scripts/build-workspace-package-if-stale.mjs gps-plus-slam-osm GpsPlusSlamJs_Osm",
  counts: /** @type {null} */ (null),
  wrapperScript: false,
});

/** Format command shared by the app packages (framework differs). */
// Every format command here runs Prettier with `--cache --cache-strategy
// content` (gate-speed plan 2026-10-04, G5): a file whose content it already
// formatted is skipped, keyed on a hash of the content, never on mtimes.
// Measured warm: framework 14.8 / 16.4 s -> 2.7 / 2.6 s, Recorder 8.0 /
// 7.3 s -> 1.9 / 1.8 s; the first, cold run costs about the same as before.
// NOT ESLint's cache, which is unsafe with typed rules.
// `"scripts"` is in the list because it was NOT, and that was a hole: the
// Landing package grew node-side build tooling under `scripts/blog/` that no
// format stage could see, so 15 files drifted out of style with a green gate.
// `GpsPlusSlamJs_Osm`'s stage already listed `"scripts"`; this makes the shared
// command match. `--no-error-on-unmatched-pattern` keeps it a no-op for the
// packages that have no `scripts/` directory.
const APP_FORMAT_COMMAND =
  'prettier --log-level warn --write --cache --cache-strategy content --ignore-unknown --no-error-on-unmatched-pattern "src" "config" "playwright-tests" "scripts" "*.html" README.md package.json';

/**
 * The stage set shared verbatim by the four uniform demo apps (AnchorStarter,
 * QrTrackingDemo, PhysicsDemo, WayfindingHudDemo): identical package.json
 * chains, no coverage on unit tests, framework build split into its own
 * stage row before e2e (speedup plan Phase A.2).
 *
 * @param {string[]} [extraCycleRoots] - additional dpdm entry points, for
 *   packages whose graph has a root the app entry cannot reach. A module worker
 *   is spawned from a URL string, and that is the ONE reference dpdm cannot
 *   follow — so without its own root, everything the worker owns exclusively is
 *   outside the cycle gate with nothing reporting it (PR #241).
 *   `projects.test.mjs` derives the required roots from the source and fails if
 *   one is missing.
 * @returns {StageConfig[]}
 */
function demoAppStages(extraCycleRoots = []) {
  const cycleRoots = ["./src/main.ts", ...extraCycleRoots].join(" ");
  return [
    { name: "format", command: APP_FORMAT_COMMAND, counts: null },
    {
      name: "lint",
      command: "eslint . --config config/eslint.config.mjs",
      counts: null,
    },
    {
      name: "lint:css",
      command:
        'stylelint "**/*.html" --config config/stylelint.config.mjs --allow-empty-input',
      counts: null,
    },
    {
      name: "check:dup",
      command: "jscpd --config config/.jscpd.json src",
      counts: null,
    },
    {
      name: "check:cycles",
      command: `dpdm -T --exit-code circular:1 --no-warning --no-tree ${cycleRoots}`,
      counts: null,
    },
    {
      name: "check:boundaries",
      command: "depcruise -c config/.dependency-cruiser.cjs src",
      counts: null,
    },
    {
      name: "typecheck",
      command: "tsc -p tsconfig.app.json --noEmit",
      counts: null,
    },
    {
      name: "typecheck:tests",
      command: "tsc -p tsconfig.vitest.json --noEmit",
      counts: null,
    },
    { name: "test:unit", command: "vitest run", counts: "vitest" },
    BUILD_FRAMEWORK_STAGE,
    {
      name: "test:e2e",
      command: "playwright test --config playwright-tests/playwright.config.js",
      counts: "playwright",
    },
  ];
}

/**
 * @param {string} dirName
 * @param {string[]} [extraCycleRoots] - see `demoAppStages`: a module worker's
 *   own dpdm root.
 * @returns {ProjectConfig}
 */
function demoAppProject(dirName, extraCycleRoots = []) {
  return {
    name: dirName,
    dir: dirName,
    chainNames: ["test:core", "check:all"],
    stages: demoAppStages(extraCycleRoots),
  };
}

/**
 * @param {string} scriptName - root chain row label (e.g. 'test:recorder')
 * @param {string} packageName - pnpm workspace package name
 * @returns {StageConfig} duration-only row; the package gate it spawns
 *   records its own per-stage detail in that package's docs/test-timings.md
 */
function packageGateStage(scriptName, packageName) {
  return {
    name: scriptName,
    command: `pnpm --filter ${packageName} test`,
    counts: null,
    // Its own leaf stages are watched one level down (stall-watch.mjs).
    nestedGate: true,
  };
}

/** @type {readonly ProjectConfig[]} */
export const PROJECTS = [
  {
    // The workspace-root cascade: one duration row per package gate plus the
    // root repo-config tests. Includes PhysicsDemo and WayfindingHudDemo —
    // previously missing from the root chain entirely (speedup plan §1.1,
    // decided 2026-07-21).
    name: "location-based-webxr",
    dir: ".",
    chainNames: [],
    stages: [
      {
        name: "test:repo-config",
        command: "vitest run --config vitest.config.js",
        counts: "vitest",
      },
      packageGateStage("test:framework", "gps-plus-slam-app-framework"),
      // Placed right after the framework and before every app: it is a pure
      // library with no framework dependency, so a break here is never caused
      // by an app and should surface before the slow app gates run.
      packageGateStage("test:osm", "gps-plus-slam-osm"),
      // The globe intro's private package (W7, plan 2026-09-26-0539 §7.1):
      // pure TypeScript with no workspace dependency, like osm.
      packageGateStage("test:globe", "gps-plus-slam-globe"),
      // The globe editor's generic blocks (the globe editor plan's GV5): a
      // private source package the Tour Viewer bundles, so a break here is
      // never caused by an app and surfaces before the app gates.
      packageGateStage("test:editor-kit", "gps-plus-slam-editor-kit"),
      // Pure server-side package (the Cloudflare site worker) with no
      // workspace dependencies: like osm, a break here is never caused by an
      // app, so it surfaces before the slow app gates run.
      packageGateStage("test:site-worker", "gps-plus-slam-site-worker"),
      // The `osm-tiles` Worker: server-side like the site worker, and it
      // depends only on the osm library, so it runs right after it.
      packageGateStage("test:osm-tiles", "gps-plus-slam-osm-tiles"),
      // Static design playground: format-only gate, seconds-cheap and
      // dependency-free, so it surfaces before the slow app gates run.
      packageGateStage("test:design-system", "gps-plus-slam-design-system"),
      // ONE workspace-wide knip for the whole cascade, not one per package.
      // It used to sit in seven package stage lists running the IDENTICAL
      // analysis each time — ~26 s warm, plus a ~25 s cold pass in whichever
      // package happened to run first.
      //
      // PLACED HERE, NOT EARLIER, so its preconditions are unchanged: knip
      // resolves workspace dependencies through their dist, and this is exactly
      // where it first ran before — after the framework and osm gates have built
      // theirs. Moving it to the front would fail faster and sometimes for the
      // wrong reason.
      //
      // A standalone `pnpm --filter X test` no longer checks dead code. That is
      // a deliberate narrowing (F3, 2026-05-30 static-analysis open items):
      // .github/workflows/ci.yml runs a dedicated root-level `deadcode` job that
      // the same doc calls the authoritative gate.
      {
        name: "check:deadcode",
        command: "knip",
        counts: null,
      },
      packageGateStage("test:recorder", "gps-plus-slam-recorder"),
      packageGateStage("test:starter", "gps-plus-slam-anchor-starter"),
      packageGateStage("test:example", "gps-plus-slam-minimal-example"),
      packageGateStage("test:qr-demo", "gps-plus-slam-qr-tracking-demo"),
      packageGateStage("test:osm-demo", "gps-plus-slam-osm-demo"),
      packageGateStage("test:landing", "gps-plus-slam-landing"),
      packageGateStage("test:physics", "gps-plus-slam-physics-demo"),
      packageGateStage("test:wayfinding", "gps-plus-slam-wayfinding-hud-demo"),
      packageGateStage("test:tour", "gps-plus-slam-tour-viewer"),
    ],
  },
  {
    name: "GpsPlusSlamJs_AppFramework",
    dir: "GpsPlusSlamJs_AppFramework",
    chainNames: ["test:core"],
    stages: [
      {
        name: "format",
        command:
          'prettier --log-level warn --write --cache --cache-strategy content --ignore-unknown --no-error-on-unmatched-pattern "src" "config" package.json README.md',
        counts: null,
      },
      {
        name: "lint",
        // --concurrency auto: 33-42 s -> 26-29 s (projects.mjs.md).
        command:
          "eslint . --config config/eslint.config.mjs --max-warnings 37 --concurrency auto",
        counts: null,
      },
      {
        // Previously a standalone script no gate ever ran (speedup summary
        // F6, owner decision 2026-07-21: gate it like every other package).
        name: "check:cycles",
        command:
          "dpdm -T --exit-code circular:1 --no-warning --no-tree ./src/index.ts",
        counts: null,
      },
      {
        name: "typecheck",
        command: "tsc -p tsconfig.app.json --noEmit",
        counts: null,
      },
      {
        name: "typecheck:tests",
        command: "tsc -p tsconfig.vitest.json --noEmit",
        counts: null,
      },
      {
        name: "test:unit",
        command: "vitest run --coverage --config=config/vitest.config.ts",
        counts: "vitest",
        // Filtered single-file TDD runs skip coverage collection (speedup
        // plan C.1): repo-wide coverage of a one-file run is meaningless
        // and expensive. Full-suite and CI runs keep `command`.
        filteredRunCommand: "vitest run --config=config/vitest.config.ts",
        // The per-commit gate skips it too (gate-speed plan 2026-10-04, G4 /
        // TS-2): coverage cost 29 % of this stage (106.4 / 103.9 s against
        // 74.2 / 74.8 s, two quiet runs each at 4 workers) against a 15 %
        // bar set before measuring, and the framework has no coverage
        // thresholds. CI and the milestone run keep `command`. NOT for the
        // Recorder, whose thresholds gate.
        fastGateCommand: "vitest run --config=config/vitest.config.ts",
      },
    ],
  },
  {
    // Static, no-build design playground: one hand-iterated HTML file plus
    // a Playwright screenshot harness (an eyeball tool, not a test - see
    // shoot.mjs.md). The gate is seconds-cheap ON PURPOSE - this is a taste
    // instrument - but since design.css became the sheet the apps vendor
    // (adoption plan M1, 2026-09-02) it is no longer format-only: stylelint
    // over the two sheets, and the token-contract checks that used to run
    // only when a human asked for screenshots. Its decision log lives in
    // the private repo's GpsPlusSlamJs_Docs design-system plans.
    name: "GpsPlusSlamJs_DesignSystem",
    dir: "GpsPlusSlamJs_DesignSystem",
    chainNames: [],
    stages: [
      {
        name: "format",
        // globs, not a file list: the list silently skipped every file
        // added after it was written (the split's design.css/catalog.css
        // would never have been formatted while the gate stayed green)
        command:
          'prettier --log-level warn --write --cache --cache-strategy content --ignore-unknown "*.css" "*.html" "*.mjs" "*.md" "config/*.mjs" "3d/**/*" "labs/**/*" package.json',
        counts: null,
      },
      {
        name: "lint:css",
        command:
          'stylelint "*.css" "3d/*.css" --config config/stylelint.config.mjs --allow-empty-input',
        counts: null,
      },
      // The globe lab's scope check: only no-undef and no-shadow, on the
      // lab's page modules (config/eslint.config.mjs says why).
      {
        name: "lint",
        command:
          'eslint "labs/globe/*.js" --config config/eslint.config.mjs --max-warnings 0',
        counts: null,
      },
      {
        name: "check:tokens",
        command: "node check-tokens.mjs",
        counts: null,
      },
      // The 3D look-dev page (plan 2026-09-23-0048): the dev server's route
      // table, under Node's own runner (the package has no vitest and needs
      // none for pure .mjs), then the page's WebGL smoke. The smoke is the
      // only place the framework's atmosphere shaders are compiled and
      // checked, so it is a real stage, not an eyeball tool like shoot.mjs.
      // `labs/**`: the lab pages' pure modules (terrain plan 2026-09-27-0605
      // §9, finding 1); without it their unit tests would never run.
      // `--import ./test-route-loader.mjs`: a lab module may import another
      // package's source by its page path (`/globe/sky-level.js`, the one
      // sky level both labs read); the loader resolves it through the dev
      // server's own route table.
      {
        name: "test:unit",
        command:
          'node --import ./test-route-loader.mjs --test "*.test.mjs" "3d/**/*.test.mjs" "labs/**/*.test.mjs"',
        counts: null,
      },
      {
        name: "test:e2e",
        command: "playwright test --config 3d/playwright.config.mjs",
        counts: "playwright",
      },
    ],
  },
  {
    // Pure-data library (OSM -> H3 affordance index). Modelled on the framework
    // entry rather than demoAppProject(): it has no vite build, no e2e, and no
    // build:framework stage because it does not depend on the framework at all.
    name: "GpsPlusSlamJs_Osm",
    dir: "GpsPlusSlamJs_Osm",
    chainNames: ["test:core"],
    stages: [
      {
        name: "format",
        command:
          'prettier --log-level warn --write --cache --cache-strategy content --ignore-unknown --no-error-on-unmatched-pattern "src" "config" "scripts" package.json README.md',
        counts: null,
      },
      {
        name: "lint",
        command: "eslint . --config config/eslint.config.mjs --max-warnings 0",
        counts: null,
      },
      {
        name: "check:cycles",
        command:
          "dpdm -T --exit-code circular:1 --no-warning --no-tree ./src/index.ts",
        counts: null,
      },
      {
        name: "typecheck",
        command: "tsc -p tsconfig.app.json --noEmit",
        counts: null,
      },
      {
        name: "typecheck:tests",
        command: "tsc -p tsconfig.vitest.json --noEmit",
        counts: null,
      },
      {
        name: "test:unit",
        command: "vitest run --coverage --config=config/vitest.config.ts",
        counts: "vitest",
        // Filtered single-file TDD runs skip coverage (speedup plan C.1).
        filteredRunCommand: "vitest run --config=config/vitest.config.ts",
      },
    ],
  },
  {
    // The globe intro's code (W7 phase 1, plan 2026-09-26-0539 §7.1),
    // modelled on the osm entry: no build and no e2e; its browser check is
    // the design system's globe lab smoke, which the served-by edge in
    // scripts/test-changed/select.mjs selects on a globe change.
    name: "GpsPlusSlamJs_Globe",
    dir: "GpsPlusSlamJs_Globe",
    chainNames: ["test:core"],
    stages: [
      {
        name: "format",
        command:
          'prettier --log-level warn --write --cache --cache-strategy content --ignore-unknown --no-error-on-unmatched-pattern "src" "config" package.json README.md',
        counts: null,
      },
      {
        name: "lint",
        command: "eslint . --config config/eslint.config.mjs --max-warnings 0",
        counts: null,
      },
      {
        name: "check:cycles",
        command:
          "dpdm -T --exit-code circular:1 --no-warning --no-tree ./src/globe-surface.ts",
        counts: null,
      },
      {
        name: "typecheck",
        command: "tsc -p tsconfig.app.json --noEmit",
        counts: null,
      },
      {
        name: "typecheck:tests",
        command: "tsc -p tsconfig.vitest.json --noEmit",
        counts: null,
      },
      {
        name: "test:unit",
        command: "vitest run --config=config/vitest.config.ts",
        counts: "vitest",
      },
    ],
  },
  {
    // The globe editor's generic blocks (the globe editor plan's GV5),
    // modelled on the globe entry: TypeScript source with no build and no
    // e2e. Its browser check is the Tour Viewer's editor e2e, which the
    // served-by edge in scripts/test-changed/select.mjs runs in full on a
    // kit change. One cycle root per entry the package exports.
    name: "GpsPlusSlamJs_EditorKit",
    dir: "GpsPlusSlamJs_EditorKit",
    chainNames: ["test:core"],
    stages: [
      {
        name: "format",
        command:
          'prettier --log-level warn --write --cache --cache-strategy content --ignore-unknown --no-error-on-unmatched-pattern "src" "config" package.json README.md',
        counts: null,
      },
      {
        name: "lint",
        command: "eslint . --config config/eslint.config.mjs --max-warnings 0",
        counts: null,
      },
      {
        name: "check:cycles",
        command:
          "dpdm -T --exit-code circular:1 --no-warning --no-tree ./src/chrome/index.ts",
        counts: null,
      },
      {
        name: "typecheck",
        command: "tsc -p tsconfig.app.json --noEmit",
        counts: null,
      },
      {
        name: "typecheck:tests",
        command: "tsc -p tsconfig.vitest.json --noEmit",
        counts: null,
      },
      {
        name: "test:unit",
        command: "vitest run --config=config/vitest.config.ts",
        counts: "vitest",
      },
    ],
  },
  {
    name: "GpsPlusSlamJs_RecorderApp",
    dir: "GpsPlusSlamJs_RecorderApp",
    chainNames: ["test:core", "check:all"],
    stages: [
      { name: "format", command: APP_FORMAT_COMMAND, counts: null },
      {
        name: "lint",
        command: "eslint . --config config/eslint.config.mjs --max-warnings 22",
        counts: null,
      },
      {
        name: "lint:css",
        command:
          'stylelint "src/**/*.css" "**/*.html" --config config/stylelint.config.mjs --allow-empty-input',
        counts: null,
      },
      {
        name: "check:dup",
        command: "jscpd --config config/.jscpd.json src",
        counts: null,
      },
      {
        name: "check:cycles",
        // Every module worker is a cycle root of its own: they are spawned
        // from URL strings, which dpdm cannot follow from `main.ts` (PR #241).
        command:
          "dpdm -T --exit-code circular:1 --no-warning --no-tree ./src/main.ts ./src/recording/image-quality.worker.ts ./src/workers/occlusion-mesher.worker.ts ./src/workers/revisit-correction.worker.ts",
        counts: null,
      },
      {
        name: "check:boundaries",
        command: "depcruise -c config/.dependency-cruiser.cjs src",
        counts: null,
      },
      {
        name: "typecheck",
        command: "tsc -p tsconfig.app.json --noEmit",
        counts: null,
      },
      {
        name: "typecheck:tests",
        command: "tsc -p tsconfig.vitest.json --noEmit",
        counts: null,
      },
      {
        name: "test:unit",
        command: "vitest run --coverage --config=config/vitest.config.ts",
        counts: "vitest",
        // Filtered single-file TDD runs skip coverage collection (speedup
        // plan C.1); dropping --coverage also drops the config's global
        // thresholds. Full-suite and CI runs keep `command`.
        filteredRunCommand: "vitest run --config=config/vitest.config.ts",
      },
      BUILD_FRAMEWORK_STAGE,
      {
        // The historical `pnpm exec playwright --version` install-probe was
        // removed from the timed path (speedup plan C.2): with the build
        // split into its own stage the probe was pure overhead, and a
        // missing browser still fails loudly inside playwright itself.
        name: "test:e2e",
        command:
          "playwright test --config playwright-tests/playwright.config.js",
        counts: "playwright",
      },
    ],
  },
  demoAppProject("GpsPlusSlamJs_AnchorStarter"),
  // The mesh cursor's worker (polish round M5) is spawned from a URL, which
  // dpdm cannot follow: its own root keeps it inside the cycle gate. Its 3D
  // editor imports gps-plus-slam-osm through `exports` -> dist (the geoid,
  // the relief's constants), so the OSM build runs FIRST, before the first
  // stage that reads a dist, for the reason OsmDemo's does (see there).
  // Its lint:css also reads the landing's own sheets (src/landing/*.css,
  // imported by its dynamic chunks), which the HTML glob never reached; the
  // editor's sheets under src/editor are not linted yet. Its e2e runs through
  // scripts/e2e/run-projects.mjs: the DOM specs at several workers, then the
  // WebGL specs at one, each narrowed to the changed area inside a
  // test:changed run (playwright-tests/e2e-plan.js).
  {
    ...demoAppProject("GpsPlusSlamJs_TourViewer"),
    stages: [
      BUILD_OSM_STAGE,
      ...demoAppStages([
        "./src/workers/occlusion-mesher.worker.ts",
        "./src/editor3d/globe-city-worker.ts",
        "./src/editor/asset-shelf/asset-optimizer.worker.ts",
        "./src/editor/model-convert/model-import.worker.ts",
        "./src/characters/character-cut.worker.ts",
        "./src/checks/feature-match/feature-match-measure.worker.ts",
        "./src/checks/feature-match/xfeat-probe.worker.ts",
      ]).map((stage) =>
        stage.name === "lint:css"
          ? {
              ...stage,
              command:
                'stylelint "src/landing/**/*.css" "**/*.html" --config config/stylelint.config.mjs --allow-empty-input',
            }
          : stage.name === "lint"
            ? // --concurrency auto: 46 s -> 34 s (projects.mjs.md).
              { ...stage, command: `${stage.command} --concurrency auto` }
            : stage.name === "check:boundaries"
              ? // includeOnly reaches ../GpsPlusSlamJs_EditorKit/src: an editor
                // kit change can break this package's boundary rules.
                { ...stage, readsUpstreamSources: true }
              : stage.name === "test:e2e"
                ? {
                    ...stage,
                    command:
                      "node ../scripts/e2e/run-projects.mjs playwright-tests/e2e-plan.js playwright test --config playwright-tests/playwright.config.js",
                    narrowable: true,
                  }
                : stage,
      ),
    ],
  },
  {
    name: "GpsPlusSlamJs_MinimalExample",
    dir: "GpsPlusSlamJs_MinimalExample",
    chainNames: [],
    stages: [
      {
        name: "typecheck",
        command: "tsc -p tsconfig.json --noEmit",
        counts: null,
      },
      { name: "test:unit", command: "vitest run", counts: "vitest" },
    ],
  },
  {
    // The Cloudflare site worker (drive-proxy plan, 2026-08-26). Wrangler
    // bundles src/site-worker.ts at deploy; the gate here only has to prove
    // the TypeScript and the handler behaviour, so the MinimalExample shape
    // (format + typecheck + vitest, no build) is exactly enough.
    name: "GpsPlusSlamJs_SiteWorker",
    dir: "GpsPlusSlamJs_SiteWorker",
    chainNames: [],
    stages: [
      {
        name: "format",
        command:
          'prettier --log-level warn --write --cache --cache-strategy content --ignore-unknown --no-error-on-unmatched-pattern "src" package.json README.md',
        counts: null,
      },
      {
        name: "typecheck",
        command: "tsc -p tsconfig.json --noEmit",
        counts: null,
      },
      { name: "test:unit", command: "vitest run", counts: "vitest" },
    ],
  },
  {
    // The `osm-tiles` Worker (its own wrangler.toml, deployed on its own).
    // Wrangler bundles src/osm-tiles-worker.ts at deploy, so the gate proves
    // the TypeScript and the handler behaviour, like the site worker's. It
    // imports the Overpass query from `gps-plus-slam-osm` through its dist,
    // so `build:osm` runs before `typecheck` (the OsmDemo reason).
    name: "GpsPlusSlamJs_OsmTiles",
    dir: "GpsPlusSlamJs_OsmTiles",
    chainNames: [],
    stages: [
      {
        name: "format",
        command:
          'prettier --log-level warn --write --cache --cache-strategy content --ignore-unknown --no-error-on-unmatched-pattern "src" package.json README.md',
        counts: null,
      },
      BUILD_OSM_STAGE,
      {
        name: "typecheck",
        command: "tsc -p tsconfig.json --noEmit",
        counts: null,
      },
      { name: "test:unit", command: "vitest run", counts: "vitest" },
    ],
  },
  {
    // Registered by hand rather than with demoAppProject() for two reasons.
    //
    // 1. It needs `build:osm` FIRST. Every other app's dependency build sits
    //    after `typecheck`, which is safe only because RecorderApp maps the
    //    framework to SOURCE via tsconfig `paths`. Nothing maps
    //    `gps-plus-slam-osm`, so `tsc` cannot see one of its types until dist
    //    exists — and until this stage was added, nothing in the workspace
    //    built it at all, which is what broke the /osm/ deployment.
    // 2. It needs `build:framework` FIRST TOO, since 2026-08-15. It used to
    //    have no such stage at all — see the retracted paragraph below — and
    //    that made the gate's correctness depend on a side effect of the e2e
    //    stage. `tsc` and `vitest` here resolve `gps-plus-slam-app-framework`
    //    through the package `exports` -> dist (this package declares NO
    //    tsconfig `paths`; only RecorderApp does), so the same argument that
    //    puts `build:osm` first puts this first.
    //
    //    RETRACTED, and kept because the reasoning reads plausible: "It has no
    //    `build:framework` stage, because `pnpm run dev` — the
    //    Playwright webServer command — already runs `build:deps`, whose cost
    //    lands inside the `test:e2e` row rather than a row of its own. Since
    //    2026-08-09 that build goes through the same staleness check as the
    //    stage above, so the webServer no longer rebuilds what the gate just
    //    built — it was costing ~3.5 s per e2e package, in six of them."
    //
    //    It is true that the webServer builds it. What it misses is that the
    //    build was then reachable ONLY through a stage that DEC-G2 removes,
    //    and that the other five consumers keep their own build — so a
    //    dependent run would have type-checked OsmDemo against whichever
    //    framework dist a sibling package happened to leave on disk.
    //
    // Otherwise it now runs the SAME stage set as every other demo app. It
    // previously ran only typecheck/test:unit/test:e2e — no format, lint,
    // lint:css, check:dup, check:cycles, check:boundaries or
    // typecheck:tests — because the package was created without the demo-app
    // tooling (no config/ directory and none of the 14 tool devDependencies).
    name: "GpsPlusSlamJs_OsmDemo",
    dir: "GpsPlusSlamJs_OsmDemo",
    chainNames: ["test:core", "check:all"],
    stages: [
      BUILD_OSM_STAGE,
      // FIRST, not in demoAppStages' post-typecheck slot — see reason 2 above.
      // The filter below drops that late copy so this one is the only build.
      BUILD_FRAMEWORK_STAGE,
      // The worker entry is a second cycle root: `main.ts` reaches it only
      // through `new Worker(new URL(...))`, so `demo-worker.ts` and the three
      // modules it alone imports were outside the cycle gate until PR #241.
      ...demoAppStages(["./src/worker/demo-worker.ts"])
        .filter((stage) => stage.name !== "build:framework")
        // THE ONE STAGE IN THIS REPO WITH A WALL-CLOCK CEILING, and it is the
        // one that has demonstrably regrown: `test:e2e` here went from ~200 s to
        // ~547 s serial in five days after PR #244 fused 66 tests to 45 to buy
        // that time, because rounds 7-10 each added a feature test with its own
        // app boot. Nothing was watching, and by the time it was measured every
        // lever for recovering it was spent (findings 2026-08-07, Areas 3-5b).
        //
        // 900 s is the recorded MEDIAN (690.1 s) plus ~30 %. Loose on purpose:
        // this suite is contention-bound — its own Playwright config records a
        // 21x inflation of identical work under load — so a tight ceiling would
        // be one more load-dependent failure rather than a regrowth alarm.
        // `budget.mjs` carries the rule for changing it.
        //
        // RE-DERIVED 2026-08-17, and the reason matters more than the number.
        // The previous ceiling was 740 s = median 567 s + 30 %. The median has
        // since risen to 690.1 s (history in `GpsPlusSlamJs_OsmDemo/docs/
        // test-timings.md`), which left the ceiling only +7 % above it — so the
        // guard had quietly stopped being the LOOSE regrowth alarm it is
        // designed as and become a tight performance target, firing on ordinary
        // load. It tripped on a comments-and-docs change that added no e2e test
        // (56 tests, +0): 769.3 s and 770.6 s on consecutive runs, against
        // 707.1 s for the same 56 tests two hours earlier on the same tree.
        //
        // WHERE THE 567 -> 690 DRIFT CAME FROM, investigated 2026-08-17 from the
        // versioned history rather than guessed at. The first draft of this
        // comment blamed r519-r525; THAT WAS WRONG and the history says so.
        // The ceiling was set 2026-08-07 on a 468-614 s history. By 2026-08-14
        // the recorded runs were already 678-728 s, i.e. the drift had happened
        // BEFORE the branches blamed for it, spread across ~40 commits with no
        // step change attributable to any one of them.
        //
        // ⚠️ AND THE DRIFT IS SMALLER THAN THE NOISE. On 2026-08-11 alone the
        // recorded runs span 563-820 s — a 1.46x same-day spread on a suite
        // whose own Playwright config records a 21x inflation of identical work
        // under load. So "the suite grew ~22 %" overstates a signal that
        // day-to-day variance already exceeds, and a ceiling sitting +7 % above
        // the median could not have survived it whatever the suite did.
        // Removing work is still worth doing, but it is a throughput argument
        // rather than the regrowth alarm this guard exists to be.
        //
        // RAISED 740 -> 900 -> 1300 (DEC-K1, 2026-08-22), AND THIS RAISE IS A
        // PRODUCT CHANGE RATHER THAN SUITE REGROWTH — which is the distinction
        // this guard exists to force someone to make out loud.
        //
        // The suite did NOT grow: 74 tests before and after, +0. What grew is the
        // work the app does per refresh. DEC-K1 took `SCORE_DISK_MAX_RADIUS` from
        // 4 to 6 on a field request, so every refresh now scores 127 chunks where
        // it scored 61, and the e2e suite drives real refreshes end to end.
        //
        // MEASURED, two clean runs with nothing else on the machine:
        // **806.6 s immediately before the change, then 1011.9 s and 1020.8 s
        // after** — +26 %, reproducible, all 74 passing throughout. A third,
        // contended run in the same window read 1090.7 s, which is why the two
        // quiet samples are the ones quoted.
        //
        // 1300 s is ~1016 s + 28 %, keeping the same loose-alarm shape the 900
        // had against its own median. It is NOT a licence to grow into: the next
        // reader should read the two numbers above as the price of two rings and
        // ask whether a third is worth another quarter.
        //
        // RAISED 1300 -> 1700 (2026-11-03), AND THIS TIME IT IS SUITE GROWTH
        // at an unchanged per-test cost. The 1300 s was set for 74 tests at
        // ~1016 s; the suite now has 96 tests (+30 %). Measured holding the
        // machine slot: 1332.5 s for 96 tests, ~13.9 s per test against
        // ~13.7 s before (1016 / 74). Two contended runs read 1358.7 s and
        // 1413 s. 1700 s is ~1330 s + 28 %, the same loose-alarm shape as the
        // 1300 had against its ~1016 s. Raise it again only for the same
        // reason (more tests at the same cost); a higher per-test time is the
        // regrowth this alarm exists to report.
        //
        // LOCAL RUNS ONLY, since 2026-08-10: this is a same-machine median plus
        // 30 %, and CI records no median of its own, so enforcing it there
        // measured the runner and failed two all-green PRs. See the CI note in
        // `budget.mjs`.
        .map((stage) =>
          stage.name === "test:e2e" ? { ...stage, budgetSeconds: 1700 } : stage,
        ),
    ],
  },
  demoAppProject("GpsPlusSlamJs_QrTrackingDemo"),
  {
    // Landing has no framework dependency: no build:framework stage, and its
    // e2e runs directly against the vite build.
    name: "GpsPlusSlamJs_Landing",
    dir: "GpsPlusSlamJs_Landing",
    chainNames: ["test:core", "check:all"],
    stages: demoAppStages().filter((stage) => stage.name !== "build:framework"),
  },
  demoAppProject("GpsPlusSlamJs_PhysicsDemo"),
  demoAppProject("GpsPlusSlamJs_WayfindingHudDemo"),
];

/**
 * @param {string} dirName - workspace-relative directory ('.', or a package
 *   directory basename like 'GpsPlusSlamJs_AppFramework')
 * @returns {ProjectConfig | undefined}
 */
export function getProject(dirName) {
  return PROJECTS.find((project) => project.dir === dirName);
}

/**
 * Resolves the project a shell invocation belongs to from its cwd. pnpm runs
 * package scripts with cwd = the package directory, and root scripts with
 * cwd = the workspace root, so the basename (or root equality) is a stable
 * key. Returns undefined for unknown directories — callers must fail loudly.
 *
 * @param {string} cwd - absolute invoking directory
 * @param {string} workspaceRoot - absolute workspace root path
 * @returns {ProjectConfig | undefined}
 */
export function resolveProject(cwd, workspaceRoot) {
  const normalizedCwd = path.resolve(cwd);
  if (normalizedCwd === path.resolve(workspaceRoot)) {
    return getProject(".");
  }
  return getProject(path.basename(normalizedCwd));
}

/**
 * @param {ProjectConfig} project
 * @param {string} name
 * @returns {StageConfig | undefined}
 */
export function getStage(project, name) {
  return project.stages.find((stage) => stage.name === name);
}

/**
 * @param {ProjectConfig} project
 * @returns {readonly string[]}
 */
export function stageOrder(project) {
  return project.stages.map((stage) => stage.name);
}

/**
 * Does this stage boot a browser?
 *
 * Matched on the COMMAND, deliberately, not on `counts: 'playwright'`. That
 * field names the JSON reporter to inject — it happens to select the same rows
 * today, but a stage could run playwright without being counted by it, and the
 * thing being decided here is "does this cost a headless Chromium", not "how is
 * it reported". Nor on the stage NAME: `test:e2e` is a convention, and a
 * convention is what a future stage breaks.
 *
 * @param {{ command: string }} stage
 * @returns {boolean}
 */
export function isBrowserStage(stage) {
  // `playwright` as a WHOLE TOKEN — the command invokes the CLI. `\bplaywright\b`
  // was the first attempt and it is wrong: `\b` matches at the hyphen, so the
  // shared app `format` command, which lists the `"playwright-tests"` DIRECTORY
  // among prettier's targets, was classified as a browser stage and silently
  // dropped from dependent runs. Caught by running the mode for real, not by the
  // unit test — which had compared the implementation against its own regex.
  return /(?:^|\s)playwright(?:\s|$)/.test(stage.command);
}

/**
 * The stages a gate run should execute.
 *
 * `skipBrowser` is DEC-G2's dependent mode: a package that is only in the run
 * because something it depends on changed pays for its static checks, its
 * builds and its unit tests, but not for a browser.
 *
 * **Builds are never excluded, and that is the whole point of routing this
 * through the real stage list.** Two earlier designs for this mode were
 * rejected because each dropped a build that a `typecheck` downstream of it
 * depends on — `test:core` omits `build:osm`, and "the stage list minus
 * playwright" omitted `build:framework` back when OsmDemo had no such stage and
 * got its framework built as a side effect of the e2e webServer. Both produced
 * the same failure: a green local gate type-checking against a stale dist.
 * `projects.test.mjs` pins that builds survive, for every project.
 *
 * `dependentTrim` (the per-commit gate's dependents only, see
 * `dependentTrimMode`) also drops `DEPENDENT_TRIM_STAGES`.
 *
 * @param {ProjectConfig} project
 * @param {{ skipBrowser?: boolean, dependentTrim?: boolean }} [options]
 * @returns {readonly StageConfig[]}
 */
export function gateStages(
  project,
  { skipBrowser = false, dependentTrim = false } = {},
) {
  if (!skipBrowser && !dependentTrim) {
    return project.stages;
  }
  return project.stages.filter(
    (stage) =>
      !(skipBrowser && isBrowserStage(stage)) &&
      !(
        dependentTrim &&
        DEPENDENT_TRIM_STAGES.includes(stage.name) &&
        stage.readsUpstreamSources !== true
      ),
  );
}

/**
 * The stages a DEPENDENT skips in the per-commit gate. A dependent runs only
 * because something it consumes changed, and each of these reads nothing but
 * the dependent's own files, so its verdict cannot have changed: Prettier,
 * stylelint and jscpd are given the package's own paths, and depcruise is
 * `includeOnly` the package's `src` (a stage reaching another package's
 * source says so with `readsUpstreamSources` and is kept). NOT here:
 * `check:cycles`, because dpdm follows imports into the framework's dist; and
 * builds, lint, typecheck and unit tests, which see what the dependent
 * consumes. The changed packages, the milestone run, a package's own gate and
 * CI run every stage.
 */
export const DEPENDENT_TRIM_STAGES = Object.freeze([
  "format",
  "lint:css",
  "check:dup",
  "check:boundaries",
]);

/** Env var that marks a gate run as a per-commit gate's dependent. */
export const DEPENDENT_TRIM_ENV = "GATE_DEPENDENT_TRIM";

/**
 * Is this run a DEPENDENT of the per-commit gate (skip switch and trim switch
 * both set, any non-empty value)? `gateCommands` sets the trim switch for the
 * dependents and clears it for the changed packages.
 *
 * @param {Record<string, string | undefined>} [env]
 * @returns {boolean}
 */
export function dependentTrimMode(env = {}) {
  return resolveGateMode(env).skipBrowser && Boolean(env[DEPENDENT_TRIM_ENV]);
}

/**
 * The base command a stage runs with: its `fastGateCommand` in the
 * per-commit gate (`GATE_SKIP_BROWSER_STAGES` set) when it has one, else its
 * canonical `command`. Filtered runs substitute `filteredRunCommand` later,
 * in `buildStageCommand`.
 *
 * IN THE PER-COMMIT GATE OF A CHANGED PACKAGE (`UNIT_RELATED_ENV` set too) a
 * vitest unit stage runs through the related-unit wrapper, which runs only
 * the tests related to the change; never on the runner.
 *
 * ON THE GITHUB RUNNER a Prettier stage CHECKS instead of writing. `--write` there rewrote the checkout and
 * exited 0, so a badly formatted PR was never red. Keyed on `GITHUB_ACTIONS`
 * (`onGithubRunner`), never on `CI`: every local gate sets `CI=1`, and a local
 * format stage must keep fixing files. Only the mode flag changes, so the
 * runner checks exactly the files a local run formats.
 *
 * @param {StageConfig} stage
 * @param {Record<string, string | undefined>} [env]
 * @returns {string}
 */
export function gateBaseCommand(stage, env = {}) {
  const { skipBrowser } = resolveGateMode(env);
  const command =
    skipBrowser && stage.fastGateCommand
      ? stage.fastGateCommand
      : stage.command;
  if (onGithubRunner(env)) {
    return /(?:^|\s)prettier\s/.test(command)
      ? command.replace(" --write ", " --check ")
      : command;
  }
  // A CHANGED package's unit stage in the per-commit gate: only the tests
  // related to the change (scripts/test-changed/related-unit.mjs). The ref is
  // set for the changed packages and the dependents the import graph reaches
  // (select.mjs `gateCommands`); the milestone run and a package's own gate
  // run the suite.
  const fastGate = skipBrowser && Boolean(env[UNIT_RELATED_ENV]);
  if (fastGate && stage.name === "test:unit" && stage.counts === "vitest") {
    return `node ${RELATED_UNIT_SCRIPT} ${command}`;
  }
  // Format checks only the changed files in the per-commit gate
  // (scripts/test-changed/changed-files-stage.mjs); the package-wide run is
  // the milestone run's, a package's own gate's and CI's. Lint always runs
  // whole: its typed rules read across files and its --max-warnings budgets
  // are package-wide, and a dependent's diff narrowed it to no file at all.
  if (fastGate && stage.name === "format") {
    return `node ${CHANGED_FILES_SCRIPT} ${command}`;
  }
  return command;
}

/** Env var with the diff base for a changed package's related unit run. */
export const UNIT_RELATED_ENV = "GATE_UNIT_RELATED_REF";

/** The related-unit wrapper, relative to a package directory. */
export const RELATED_UNIT_SCRIPT = "../scripts/test-changed/related-unit.mjs";

/** The changed-files wrapper of the format stage, relative to a package directory. */
export const CHANGED_FILES_SCRIPT =
  "../scripts/test-changed/changed-files-stage.mjs";

/** Env var that puts a gate run in DEC-G2's dependent mode. */
export const SKIP_BROWSER_ENV = "GATE_SKIP_BROWSER_STAGES";

/**
 * Resolve the gate mode from the environment.
 *
 * **An env var on the existing `test` script, NOT a new per-package script.**
 * The rejected alternative was `pnpm --filter "...<x>" run <mode-script>`, and
 * it fails silently: pnpm errors only when NO selected package has the script,
 * so a package missing it is skipped with a green exit code. Every package
 * already has `test`, so this cannot select nothing by accident.
 *
 * @param {Record<string, string | undefined>} [env] - process.env or a stub.
 *   Omitted means "no mode": a caller that forgets it runs the FULL gate, which
 *   is the safe direction.
 * @returns {{ skipBrowser: boolean }}
 */
export function resolveGateMode(env = {}) {
  const raw = env[SKIP_BROWSER_ENV];
  // Same truthiness rule as `budgetBreach`'s CI check: any non-empty value
  // means on. `'0'` deliberately counts as ON — an env var set to a string is
  // set, and inventing a second falsy spelling is how a mode gets enabled by
  // accident and disabled by a typo.
  return { skipBrowser: Boolean(raw) };
}
