/**
 * The app's production bundle, read once: one Vite build of the app and
 * one of the globe consumer's entry serve every test here (a build is the
 * most CPU-heavy thing in the unit stage, and the three groups used to
 * build them twice each).
 *
 * The licences the bundle ships.
 *
 * Why these tests matter: MIT, BSD and Apache-2.0 ask for their text to
 * travel with every copy, and the build strips every licence comment. The
 * shared plugin (`scripts/third-party-licences.mjs`, with tests of its own)
 * serves the texts and fails the build for a package without one; these
 * hold that THIS app's build runs it over its pages. They say nothing about
 * its workers: Vite hands the page build a finished worker without its module
 * names. One package is in no page's chunks (the SPZ writer), so its licence
 * tells that the workers are covered too.
 *
 * The 3D view's code loads only when it is asked for.
 *
 * Why this test matters: the 3D editor brings the globe's relief, the 3D
 * tiles renderer and the geoid (the geoid's table alone is about 170 KB).
 * A visitor scanning a printed code must never download any of it, and the
 * desktop editor's map page must not wait for it either: the view switch
 * imports it at the click. One static import anywhere on a page's module
 * graph would put it into that page's bundle silently, and every other
 * test would still pass. So a production build of the app is read here:
 * for every page, the modules it loads before any `import()` runs hold
 * none of the globe, the tile renderer, the elevation package or the 3D
 * view's own modules - and the editor's page does reach them through
 * `import()`, which proves the test can see them at all. The import
 * fences beside it (`editor-only-packages.test.ts`, the dependency rules
 * in `config/.dependency-cruiser.cjs`) hold the source; this holds the
 * bundle the browser gets.
 *
 * The same build holds the creator's landing to its shape: the main page
 * loads only its small static part before an `import()` (a visitor pays
 * for nothing else), and its dynamic chunks stay within a size budget, so
 * a picture or a film that grows the start page shows up here first.
 *
 * The splat renderer's code loads only for a splat (the reason is at its
 * tests).
 *
 * The globe package as a dependency.
 *
 * Why these tests matter: the 3D editor imports the globe's building blocks
 * into this Vite app, and until now the globe package was served without a
 * build to the design system's lab only: no `exports`, never resolved by
 * Vite as a dependency, never built into an app's bundle. They pin that:
 * - the package resolves by its name (`gps-plus-slam-globe/editor`)
 *   through Vite's resolver (vitest's) and TypeScript's (this file is
 *   type-checked under the app's compiler options), and its code runs;
 * - a production Vite build of an entry that imports the editor blocks
 *   succeeds and holds ONE three (two copies would make the globe's meshes
 *   foreign to the app's scene: `instanceof` checks fail and two renderers'
 *   state diverges).
 */
import { existsSync, readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

import { GROUND_HIT, groundReachM } from "gps-plus-slam-globe/editor";
import { beforeAll, describe, expect, it } from "vitest";

import {
  appChunks,
  appLicences,
  globeEntryModuleIds,
  packageOf,
  staticClosure,
  type BuiltChunk,
} from "./test-support/bundled-packages.js";

describe("the third-party licences the app ships", () => {
  let licences: ReadonlyMap<string, string>;
  let bundled: Set<string>;

  beforeAll(async () => {
    licences = await appLicences();
    bundled = new Set(
      (await appChunks())
        .flatMap((c) => c.moduleIds)
        .map(packageOf)
        .filter((p) => p !== null)
        // The project's own library carries its own terms.
        .filter((p) => !p.startsWith("gps-plus-slam")),
    );
  }, 180_000);

  // Why: the plugin's own tests bundle made-up packages. This reads the
  // real app's chunks and asks for a file per package, so a package the
  // plugin misses is named here.
  it("serves a licence for every package in the page's chunks", () => {
    // A build that silently bundled nothing would pass the check below.
    for (const p of ["three", "leaflet", "@zip.js/zip.js"]) {
      expect(bundled.has(p), p).toBe(true);
    }
    const slug = (p: string) => p.replace(/^@/, "").replace("/", "-");
    expect(
      [...bundled].filter((p) => !licences.has(`${slug(p)}-LICENSE.txt`)),
    ).toEqual([]);
  });

  // Why: this package is in a worker alone, whose module names the page's build
  // never sees; its WebAssembly holds two more libraries.
  it("serves the licences of what only a worker bundles", () => {
    expect(bundled.has("@adobe/spz")).toBe(false);
    for (const name of ["adobe-spz", "zstd", "zlib"])
      expect(licences.has(`${name}-LICENSE.txt`), name).toBe(true);
  });

  // Why: the app's NOTICE lies beside its source and reaches the site only
  // through the build; it opens the file that lists the libraries.
  it("serves the app's NOTICE with the list of libraries", () => {
    const notice = licences.get("NOTICE.txt") ?? "";
    const own = readFileSync(new URL("../NOTICE", import.meta.url), "utf8");
    expect(notice.startsWith(own.trim())).toBe(true);
    expect(notice).toContain("- three ");
    // Apache 2.0, section 4(b): the workspace patches this one.
    expect(notice).toContain("patches/3d-tiles-renderer@");
  });
});

// --- the 3D view's code in the bundle -----------------------------------------

/** What only the 3D view may load: the globe (the workspace package's
 *  source), its tile renderer, the elevation package and the view's own
 *  modules. */
const THREE_D_ONLY: readonly [string, RegExp][] = [
  ["the globe", /\/GpsPlusSlamJs_Globe\/|\/gps-plus-slam-globe\//],
  ["the 3D tiles renderer", /\/node_modules\/3d-tiles-renderer\//],
  ["the elevation package", /\/GpsPlusSlamJs_Osm\/|\/osm-h3\//],
  ["the 3D view", /\/src\/editor3d\//],
  [
    "the editor kit's scene or globe",
    /\/(?:GpsPlusSlamJs_EditorKit|gps-plus-slam-editor-kit)\/src\/(?:scene|globe)\//,
  ],
];

/** The two modules of the 3D view that the editing in AR shares: how a drag
 *  and a turn become metres and degrees, and the look of the controls. They
 *  hold no scene, no globe and no view, and a second copy of that maths would
 *  drift from the desktop's. Only the late part of the creator's page may
 *  bring them, and nothing else of the 3D view. */
const GIZMO_FOR_AR = ["editor3d-gizmo.ts", "gizmo-maths.ts"];
const isGizmoForAr = (id: string): boolean =>
  GIZMO_FOR_AR.some((file) => id.endsWith(`/src/editor3d/${file}`));

/** A module of the editor kit (the workspace package's source); its
 *  first group is the kit's entry folder (`touch`, `chrome`, ...). */
const KIT_MODULE =
  /\/(?:GpsPlusSlamJs_EditorKit|gps-plus-slam-editor-kit)\/src\/([^/]+)\//;

/** The kit's entry folders a page's id belongs to (unique, sorted). */
function kitEntriesOf(ids: Iterable<string>): string[] {
  const entries = new Set<string>();
  for (const id of ids) {
    const match = KIT_MODULE.exec(id);
    if (match !== null) entries.add(match[1]!);
  }
  return [...entries].sort();
}

/** The landing's modules the main page may load before any `import()`:
 *  the mount shim and the returning-device rule (today's two), and the
 *  cards' controller with its one helper (small, no DOM; allowed, today
 *  they ride in the cards' chunk). Everything else under `src/landing/`
 *  (the cards' drawing, the film, the use cases) is a dynamic chunk, so a
 *  visitor never downloads it. */
const LANDING_STATIC = [
  "landing-mount.ts",
  "card-play.ts",
  "clamp01.ts",
  "landing-skip.ts",
];

/** The landing's dynamic chunks' JavaScript together, gzipped,
 *  unminified (the build here does not minify, so this bounds the shipped
 *  JavaScript from above). JavaScript only: the chunks' CSS is not
 *  counted, nor the hero's still drawing (public/landing, about 16 kB
 *  gzip for each of its two layouts, one of which a creator's page
 *  fetches), nor three.js, which the film imports from chunks the main
 *  page loads statically anyway. Measured 2026-10-26 at 61.7 kB with the
 *  cards, the use cases and the film (the film 35.0 of it; minified the
 *  three are 43.8 kB); the budget leaves about a fifth of headroom, far
 *  under the plan's 250 kB ceiling for the landing's own code
 *  (landing-mount.ts.md, "Size"). */
const LANDING_BUDGET_KB = 74;

/** The visitor's pages (the editor's page is the creator's). */
const VISITOR_PAGES = ["main"];

/** Every module a page can load: its entry chunk and every chunk it
 *  imports, statically or by import(), transitively. */
function fullClosure(chunks: readonly BuiltChunk[], entry: string) {
  return chunksFrom(
    chunks,
    chunks.filter((c) => c.entry === entry),
    true,
  ).flatMap((c) => c.moduleIds);
}

/** The chunks reached from `start` by static imports (and by import()
 *  with `dynamic`), transitively, `start` included. */
function chunksFrom(
  chunks: readonly BuiltChunk[],
  start: readonly BuiltChunk[],
  dynamic: boolean,
): BuiltChunk[] {
  const byName = new Map(chunks.map((c) => [c.fileName, c]));
  const seen = new Map<string, BuiltChunk>();
  const queue = [...start];
  for (let chunk = queue.pop(); chunk !== undefined; chunk = queue.pop()) {
    if (seen.has(chunk.fileName)) continue;
    seen.set(chunk.fileName, chunk);
    const next = dynamic
      ? [...chunk.imports, ...chunk.dynamicImports]
      : chunk.imports;
    for (const name of next) {
      const found = byName.get(name);
      if (found !== undefined) queue.push(found);
    }
  }
  return [...seen.values()];
}

/** The chunk holding `module` (a path ending), which must exist. */
function chunkOf(chunks: readonly BuiltChunk[], module: string): BuiltChunk {
  const found = chunks.find((c) =>
    c.moduleIds.some((id) => id.endsWith(module)),
  );
  if (found === undefined) throw new Error(`no chunk holds ${module}`);
  return found;
}

/** The pages with a script of their own (`legal.html` has none: it loads
 *  no module at all). */
const PAGES = ["main", "edit"];

describe("the 3D view's code in the app's bundle", () => {
  let chunks: BuiltChunk[];

  beforeAll(async () => {
    chunks = await appChunks();
  }, 180_000);

  it.each(PAGES)(
    "is not loaded by the %s page before an import() runs",
    (page) => {
      const loaded = [...staticClosure(chunks, page)];
      for (const [what, pattern] of THREE_D_ONLY) {
        expect(
          loaded.filter((id) => pattern.test(id)),
          `${page} loads ${what}`,
        ).toEqual([]);
      }
    },
  );

  // Why: a visitor's pages must not reach the 3D views even by import():
  // the static check above lets a lazy chunk through, and one import()
  // from a visitor's module would ship the globe to the phone on demand.
  // Creators share this page, and what they load late for the editing in AR
  // brings two modules of the 3D view, allowed by name.
  it.each(VISITOR_PAGES)(
    "is not reached by the %s page even through import()",
    (page) => {
      const reached = [...fullClosure(chunks, page)];
      for (const [what, pattern] of THREE_D_ONLY) {
        expect(
          reached.filter((id) => pattern.test(id) && !isGizmoForAr(id)),
          `${page} reaches ${what}`,
        ).toEqual([]);
      }
    },
  );

  // Why: of the editor kit, a visitor's page may load only its touch
  // gestures; the shell chrome and the 3D blocks are the editor's, and one
  // import from a visitor's module (even an import()) would ship them.
  it.each(VISITOR_PAGES)(
    "reaches no editor kit module but its touch from the %s page",
    (page) => {
      expect(
        kitEntriesOf(fullClosure(chunks, page)).filter((e) => e !== "touch"),
      ).toEqual([]);
    },
  );

  // Why: the editor's page loads the shell chrome at once and nothing of
  // the kit's 3D blocks; it holds the chrome, which proves the check sees
  // the kit's modules through the workspace link at all.
  it("loads of the editor kit only its chrome and touch on the editor's page", () => {
    const entries = kitEntriesOf(staticClosure(chunks, "edit"));
    expect(entries).toContain("chrome");
    expect(entries.filter((e) => e !== "chrome" && e !== "touch")).toEqual([]);
  });

  it("keeps the landing's moving parts out of the main page's first load", () => {
    const loaded = [...staticClosure(chunks, "main")];
    const landing = loaded
      .filter((id) => id.includes("/src/landing/"))
      .map((id) => id.slice(id.lastIndexOf("/") + 1))
      .sort();
    // The check sees the landing at all: the shim is always there.
    expect(landing).toContain("landing-mount.ts");
    expect(landing.filter((file) => !LANDING_STATIC.includes(file))).toEqual(
      [],
    );
  });

  it("keeps the landing's dynamic chunks within their budget", () => {
    const first = new Set(
      [...staticClosure(chunks, "main")].filter((id) =>
        id.includes("/src/landing/"),
      ),
    );
    const lazy = chunks.filter(
      (c) =>
        c.entry === null &&
        c.moduleIds.some(
          (id) => id.includes("/src/landing/") && !first.has(id),
        ),
    );
    // The cards' pictures and the use cases, at least: the check sees them.
    expect(lazy.length).toBeGreaterThanOrEqual(2);
    const kb = lazy.reduce((sum, c) => sum + gzipSync(c.code).length, 0) / 1024;
    expect(kb).toBeLessThanOrEqual(LANDING_BUDGET_KB);
  });

  // Why (the full-globe editor plan's cold review, finding 13): the site
  // ships /globe-assets/ now, so nothing but a reference keeps a visitor's
  // phone from fetching 12.6 MB of whole-Earth imagery. No chunk a
  // visitor's page can reach, even by import(), may name the path; the
  // editor's globe view does, which proves the check sees it.
  it.each(VISITOR_PAGES)(
    "names no /globe-assets/ path in the %s page's bundle, even through import()",
    (page) => {
      const reached = chunksFrom(
        chunks,
        chunks.filter((c) => c.entry === page),
        true,
      );
      expect(reached.length).toBeGreaterThan(0);
      expect(
        reached
          .filter((c) => c.code.includes("/globe-assets/"))
          .map((c) => c.fileName),
      ).toEqual([]);
    },
  );

  it("names /globe-assets/ in the editor's globe view, so the check sees it", () => {
    const globeOwn = chunksFrom(
      chunks,
      [chunkOf(chunks, "/src/editor3d/editor3d-globe.ts")],
      false,
    );
    expect(globeOwn.some((c) => c.code.includes("/globe-assets/"))).toBe(true);
  });

  it("is reached from the editor's page by import(), the geoid with it", () => {
    const edit = chunks.find((c) => c.entry === "edit");
    expect(edit).toBeDefined();
    // Everything the build holds, the lazy chunks included.
    const all = chunks.flatMap((c) => c.moduleIds);
    expect(
      all.some((id) => id.endsWith("/src/editor3d/editor3d-globe.ts")),
    ).toBe(true);
    expect(
      all.some((id) => /\/node_modules\/3d-tiles-renderer\//.test(id)),
    ).toBe(true);
    expect(all.some((id) => /elevation\/egm96/.test(id))).toBe(true);
    // The 3D view's chunk is a dynamic import of the editor's page.
    const view = chunks.find((c) =>
      c.moduleIds.some((id) => id.endsWith("/src/editor3d/editor3d-globe.ts")),
    );
    expect(view).toBeDefined();
    const reachedLazily = chunks.some((c) =>
      c.dynamicImports.includes(view!.fileName),
    );
    expect(reachedLazily).toBe(true);
  });

  // Why: the globe's whole-Earth imagery (about 12.6 MB at /globe-assets/:
  // the dev server's route, the site build's root copy) belongs to the editor on the globe
  // view alone: no other code may hold its factory, and the reach is by
  // import() only.
  it("holds the globe's whole-Earth imagery only in the globe view's chunks", () => {
    const withImagery = chunks
      .filter((c) => c.code.includes("createGlobeImagery"))
      .map((c) => c.fileName);
    // The check can see the imagery at all.
    expect(withImagery.length).toBeGreaterThan(0);
    const globeView = chunkOf(chunks, "/src/editor3d/editor3d-globe.ts");
    const globeOwn = new Set(
      chunksFrom(chunks, [globeView], false).map((c) => c.fileName),
    );
    for (const name of withImagery) {
      expect(globeOwn.has(name), `${name} outside the globe view`).toBe(true);
    }
    for (const page of PAGES) {
      const loaded = staticClosure(chunks, page);
      expect(
        globeView.moduleIds.some((id) => loaded.has(id)),
        `${page} loads the globe view first`,
      ).toBe(false);
    }
    // The editor's page reaches the globe view by import().
    expect(
      chunks.some((c) => c.dynamicImports.includes(globeView.fileName)),
    ).toBe(true);
    // The files themselves are not the app's: the dev server routes them and
    // the site build copies them to the site root.
    expect(existsSync(new URL("../public/globe-assets", import.meta.url))).toBe(
      false,
    );
  });
});

// --- the editing in AR in the bundle --------------------------------------------

/** What the late part of the creator's AR page adds to what the page has
 *  loaded, gzipped, unminified: `ar-edit/index.ts`'s chunk and every chunk
 *  it brings. Measured at 184.4 kB (101.4 kB minified, as a phone
 *  gets it): the sheet with the desktop's inspector 156, the fingers'
 *  gestures 28, of which 8 are the two modules of `GIZMO_FOR_AR`. The budget
 *  is 15 % over the first. */
const AR_EDIT_BUDGET_KB = 212;

/**
 * The start of the error reports runs before anything else of its page.
 *
 * Why these tests matter: `import "./monitor-start.js"` stands first in every
 * entry, but the browser runs whole chunks, and shared code lies in chunks
 * that run before the entry's own. Only the built bundle shows whether an
 * error in such a chunk is still reported, and whether a page starts its own
 * reports alone: a bundler that puts two start modules together makes one
 * page send under the name of another.
 */
describe("the start of the error reports in the app's bundle", () => {
  const STARTS: Readonly<Record<string, string>> = {
    main: "/src/monitor-start.ts",
    edit: "/src/editor/monitor-start.ts",
    characters: "/src/characters/monitor-start.ts",
    theater: "/src/theater/monitor-start.ts",
    characterTryOut: "/src/checks/character-try-out/monitor-start.ts",
    splat: "/src/splat-live/monitor-start.ts",
    splatView: "/src/splat-viewer/monitor-start.ts",
  };
  const isStart = (id: string): boolean => /\/monitor-start\.ts$/.test(id);
  let chunks: BuiltChunk[];

  beforeAll(async () => {
    chunks = await appChunks();
  }, 180_000);

  it.each(Object.entries(STARTS))(
    "%s starts its own and no other's",
    (page, start) => {
      const started = [...staticClosure(chunks, page)].filter(isStart);
      expect(started).toEqual([expect.stringMatching(new RegExp(`${start}$`))]);
    },
  );

  it.each(Object.keys(STARTS))(
    "%s runs it before any other code of the app",
    (page) => {
      const entry = chunks.find((c) => c.entry === page);
      const first =
        /^\s*import\s*(?:[^"';]*from\s*)?["']\.\/([^"']+)["']/m.exec(
          entry?.code ?? "",
        )?.[1];
      const startChunk = chunks.find((c) => c.fileName.endsWith(`/${first}`));
      expect(
        startChunk?.moduleIds.some(isStart),
        `first import: ${first}`,
      ).toBe(true);
      // Everything that chunk pulls in is the reports' own.
      const pulled = new Set<string>();
      const queue = [startChunk];
      for (let c = queue.pop(); c !== undefined; c = queue.pop()) {
        for (const id of c.moduleIds) pulled.add(id);
        for (const name of c.imports)
          queue.push(chunks.find((x) => x.fileName === name));
      }
      const foreign = [...pulled].filter(
        (id) =>
          !isStart(id) &&
          !/AppFramework\/dist\/(?:utils\/(?:app-monitor|report-switch|report-setting)|(?:.*\/)?(?:logger|sentry-options)(?:-[\w-]+)?)\.js$|\/@sentry\/|^\0/.test(
            id,
          ),
      );
      expect(foreign).toEqual([]);
    },
  );
});

describe("the editing in AR in the app's bundle", () => {
  let chunks: BuiltChunk[];
  /** The chunks an "Edit" loads beyond the page's own. */
  let late: BuiltChunk[];

  beforeAll(async () => {
    chunks = await appChunks();
    const first = new Set(
      chunksFrom(
        chunks,
        chunks.filter((c) => c.entry === "main"),
        false,
      ).map((c) => c.fileName),
    );
    late = chunksFrom(
      chunks,
      [chunkOf(chunks, "/src/ar-edit/index.ts")],
      false,
    ).filter((c) => !first.has(c.fileName));
  }, 180_000);

  // Why: one static import between the creator's page and the sheet would
  // put the desktop's inspector into every visitor's first load, and the
  // sheet would work all the same.
  it("is no part of what the visitor's and creator's page loads at its start", () => {
    const loaded = [...staticClosure(chunks, "main")];
    expect(
      loaded.filter((id) => /\/src\/(?:ar-edit|editor)\//.test(id)),
    ).toEqual([]);
    // It is reached, by an import() alone.
    expect(
      fullClosure(chunks, "main").some((id) =>
        id.endsWith("/src/ar-edit/ar-sheet.ts"),
      ),
    ).toBe(true);
  });

  // Why: it is loaded on a creator's mobile connection, in the middle of a
  // visit, and draws one item's fields.
  it("brings no map, no globe, no editor kit and no 3D editor", () => {
    const ids = late.flatMap((c) => c.moduleIds);
    expect(ids.some((id) => id.endsWith("/shell-inspector.ts"))).toBe(true);
    for (const [what, pattern] of [
      ...THREE_D_ONLY,
      ["the editor kit", KIT_MODULE],
      ["Leaflet", /\/node_modules\/leaflet\//],
    ] as const) {
      expect(
        ids.filter((id) => pattern.test(id) && !isGizmoForAr(id)),
        `it brings ${what}`,
      ).toEqual([]);
    }
  });

  it("stays within its size", () => {
    const kb = late.reduce((sum, c) => sum + gzipSync(c.code).length, 0) / 1024;
    expect(kb).toBeLessThanOrEqual(AR_EDIT_BUDGET_KB);
  });
});

// --- the splat renderer in the bundle -------------------------------------------

/** Spark, the splat renderer. */
const SPARK = /\/node_modules\/@sparkjsdev\/spark\//;

/** The pages that draw splats: each reaches Spark by `import()` alone. */
const SPLAT_PAGES = ["splat", "splatView", "splatViewCheck"];

describe("the splat renderer in the app's bundle", () => {
  let chunks: BuiltChunk[];

  beforeAll(async () => {
    chunks = await appChunks();
  }, 180_000);

  // Why: Spark is a script of 3 MB (1 MB gzipped) with WebAssembly in it.
  // One static import on a page's module graph would put it into that
  // page's first load, and one `import()` on a page without splats would
  // let it be fetched there; every other test would still pass.
  it("is loaded by no page before an import() runs", () => {
    const pages = chunks.flatMap((c) => (c.entry === null ? [] : [c.entry]));
    expect(pages).toEqual(expect.arrayContaining([...PAGES, ...SPLAT_PAGES]));
    expect(
      pages.filter((page) =>
        [...staticClosure(chunks, page)].some((id) => SPARK.test(id)),
      ),
    ).toEqual([]);
  });

  it("is reached only by the pages that draw splats", () => {
    const pages = chunks.flatMap((c) => (c.entry === null ? [] : [c.entry]));
    expect(
      pages.filter((page) =>
        fullClosure(chunks, page).some((id) => SPARK.test(id)),
      ),
    ).toEqual(SPLAT_PAGES);
  });
});

// --- the globe package as a dependency ----------------------------------------

describe("the globe package as a dependency of this Vite app", () => {
  it("resolves by its name and runs", () => {
    expect(groundReachM(1.7)).toBe(GROUND_HIT.maxDistanceM);
    expect(groundReachM(3_000) / 1000).toBeCloseTo(195.5, 0);
  });

  it("builds with one three, the globe's own source and its tile renderer in the bundle", async () => {
    const ids = await globeEntryModuleIds();
    // The globe's own source is in the build, through the package link.
    expect(
      ids.some((id) => id.endsWith("GpsPlusSlamJs_Globe/src/globe-editor.ts")),
    ).toBe(true);
    // One three: every three module from one installed copy.
    const threeDirs = new Set(
      ids
        .filter((id) => packageOf(id) === "three")
        .map((id) => id.replace(/\/node_modules\/three\/.*$/, "")),
    );
    expect([...threeDirs]).toHaveLength(1);
    expect(ids.some((id) => packageOf(id) === "3d-tiles-renderer")).toBe(true);
  }, 120_000);
});
