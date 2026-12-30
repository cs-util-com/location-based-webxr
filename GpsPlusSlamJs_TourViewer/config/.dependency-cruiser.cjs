/** The splat renderer's package, wherever pnpm installs it. */
const SPARK = "/node_modules/@sparkjsdev/spark/";
const SPZ = "/node_modules/@adobe/spz/";
/** The one test that holds a file this app writes to what Spark reads in it.
 *  No page's bundle has it. */
const SPARK_READS_OURS = "^src/splat-view/spz-file\\.property\\.test\\.ts$";

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  options: {
    doNotFollow: { path: "node_modules" },
    // The app's own modules, and the editor kit's: the kit is a workspace
    // package whose `exports` point at its TypeScript source, so with the
    // resolve options below `gps-plus-slam-editor-kit/chrome` resolves to
    // `../GpsPlusSlamJs_EditorKit/src/chrome/index.ts` and the kit rule
    // further down can see it. Anchored, so the other workspace packages
    // the same options now resolve (the globe's source among them) stay
    // out of the graph, as before.
    // Spark (the splat renderer) and the SPZ writer too, as leaves, for
    // their rules below: a rule sees only what is in the graph.
    includeOnly: ["^src/", "^\\.\\./GpsPlusSlamJs_EditorKit/src/", SPARK, SPZ],
    // Without these the cruiser does not resolve a workspace package's
    // `exports` to its `.ts` source (it reported the kit's import as
    // unresolvable, and `includeOnly` hid it).
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "default"],
      extensions: [".ts", ".js"],
    },
    reporterOptions: { dot: { collapsePattern: "node_modules/[^/]*" } },
  },
  forbidden: [
    // Catch typos in import paths (unresolvable specifiers)
    {
      name: "not-to-unresolvable",
      severity: "error",
      from: {},
      to: { couldNotResolve: true },
    },

    // No circular dependencies (component dependency loops)
    {
      name: "no-circular",
      severity: "error",
      from: {},
      to: { circular: true },
    },

    // The desktop editor (`src/editor/`, its own page) imports Leaflet
    // statically; the visitor page must never reach it, or every visitor
    // downloads the map library. `summary-map-lazy.test.ts` scans only the
    // top level of `src/`, so this rule closes the gap.
    {
      name: "viewer-not-to-editor",
      severity: "error",
      from: { path: "^src/[^/]+\\.ts$", pathNot: "\\.test\\.ts$" },
      to: { path: "^src/editor/" },
    },

    // The 3D editor (`src/editor3d/`) brings the globe and the 3D tiles
    // renderer: like the desktop editor, the visitor's and the phone's
    // pages must never reach it. That no module outside the editors
    // imports those PACKAGES is held by `src/editor-only-packages.test.ts`
    // (this config reads only `src/`, so a package import is invisible
    // here).
    {
      name: "viewer-not-to-editor3d",
      severity: "error",
      from: { path: "^src/[^/]+\\.ts$", pathNot: "\\.test\\.ts$" },
      to: { path: "^src/editor3d/" },
    },

    // The creator's landing (`src/landing/`) is the start page's first
    // screen: its parts load on every creator's first visit, so they must
    // never reach either editor (Leaflet, the globe, the 3D tiles). The two
    // rules above read only the top level of `src/`, which leaves this
    // folder out.
    {
      name: "landing-not-to-editor",
      severity: "error",
      from: { path: "^src/landing/", pathNot: "\\.test\\.ts$" },
      to: { path: "^src/(editor|editor3d)/" },
    },

    // The editor kit (`gps-plus-slam-editor-kit`, a workspace package) holds
    // the editor's shell chrome and its 3D blocks; of it the visitor's and
    // the phone's pages (`src/*.ts`) and the landing may reach only the
    // touch gestures (`src/touch/`). The workspace link resolves to the
    // kit's source (`../GpsPlusSlamJs_EditorKit/src/...`), which
    // `includeOnly`'s anchored kit entry (`^\.\./GpsPlusSlamJs_EditorKit/src/`)
    // keeps in the graph, so this rule sees the kit's modules - a package
    // import the scan
    // `src/editor-only-packages.test.ts` holds too, by specifier.
    {
      name: "viewer-not-to-kit-editor",
      severity: "error",
      from: {
        path: ["^src/[^/]+\\.ts$", "^src/landing/"],
        pathNot: "\\.test\\.ts$",
      },
      to: { path: "GpsPlusSlamJs_EditorKit/src/(chrome|scene|globe)/" },
    },

    // The editing in AR (`src/ar-edit/`) draws the desktop editor's
    // inspector, so no page loads it at its start: `src/ar-edit-loader.ts`
    // imports it, dynamically, and every other module at the top of `src/`
    // takes its types from `src/ar-gesture-host.ts`.
    {
      name: "ar-edit-only-through-its-loader",
      severity: "error",
      from: {
        path: "^src/[^/]+\\.ts$",
        pathNot: ["\\.test\\.ts$", "^src/ar-edit-loader\\.ts$"],
      },
      to: { path: "^src/ar-edit/" },
    },
    {
      name: "ar-edit-only-by-dynamic-import",
      severity: "error",
      from: { path: "^src/ar-edit-loader\\.ts$" },
      to: {
        path: "^src/ar-edit/",
        dynamic: false,
        dependencyTypesNot: ["type-only"],
      },
    },
    // ...and what a creator loads then, on a mobile connection, holds no
    // 3D editor, editor page, docked layout, map or editor kit, however
    // many modules lie between. The ring and the sums that lay out the
    // controls of an item stand beside the 3D editor and load none of it.
    {
      name: "ar-edit-not-to-desktop",
      severity: "error",
      from: { path: "^src/ar-edit/", pathNot: "\\.test\\.ts$" },
      to: {
        path: [
          "^src/editor3d/(?!(editor3d-gizmo|gizmo-maths)\\.ts$)",
          "^src/editor/edit-main\\.ts$",
          "^src/editor/editor-shell/(editor-shell|dock-[^/]+)\\.ts$",
          "^src/summary-map-view\\.ts$",
          "^\\.\\./GpsPlusSlamJs_EditorKit/src/",
        ],
        reachable: true,
      },
    },

    // The walk's camera captures are debug data, shown only in the desktop
    // editor's debug layer (`src/editor/debug-capture-layer.ts`): no phone
    // or visitor module places them, so none reaches the join that does -
    // neither its entry (`debug-captures.ts`) nor the join underneath it
    // (`capture-geo-join.ts`), which only that entry imports (a phone
    // module importing the join directly passed the rule before it named
    // both).
    {
      name: "debug-captures-editor-only",
      severity: "error",
      from: {
        path: "^src/[^/]+\\.ts$",
        pathNot: ["\\.test\\.ts$", "^src/debug-captures\\.ts$"],
      },
      to: { path: "^src/(debug-captures|capture-geo-join)\\.ts$" },
    },

    // Spark, the splat renderer, is a 3 MB script with WebAssembly in it.
    // One module names it, and only through `import()`, so a page pays for
    // it when it draws its first splat and never before. Types are erased
    // and may be imported. What the built pages load is held by
    // `src/app-bundle.test.ts`.
    {
      name: "spark-only-through-splat-layer",
      severity: "error",
      from: {
        pathNot: ["^src/splat-view/splat-layer\\.ts$", SPARK_READS_OURS],
      },
      to: { path: SPARK },
    },
    {
      name: "spark-only-by-dynamic-import",
      severity: "error",
      from: { pathNot: SPARK_READS_OURS },
      to: {
        path: SPARK,
        dynamic: false,
        dependencyTypesNot: ["type-only"],
      },
    },
    // The SPZ writer (WebAssembly in a script of 0.9 MB) runs in a worker of
    // its own, so only the module behind that worker may name it.
    {
      name: "spz-only-through-spz-file",
      severity: "error",
      from: { pathNot: "^src/splat-view/spz-file(\\.property\\.test)?\\.ts$" },
      to: { path: SPZ },
    },
    {
      name: "spz-file-only-in-its-worker",
      severity: "error",
      from: {
        path: "^src/",
        pathNot: ["\\.test\\.ts$", "^src/splat-live/spz\\.worker\\.ts$"],
      },
      to: { path: "^src/splat-view/spz-file\\.ts$" },
    },
    // ...and the module that names it stays with the pages that draw
    // splats: the splat page and the check page.
    {
      name: "splat-layer-only-from-splat-pages",
      severity: "error",
      from: {
        path: "^src/",
        pathNot: [
          "\\.test\\.ts$",
          "^src/test-support/spark-worker\\.ts$",
          "^src/splat-view/",
          "^src/splat-viewer/",
          "^src/checks/splat-view/",
        ],
      },
      to: { path: "^src/splat-view/splat-layer\\.ts$" },
    },

    // The tour a creator edits has ONE copy: the tour document
    // (`tour-document.ts`). Its rules - the object edits, the Finish's
    // manifest, the stations' content, the objects a written file holds and
    // how a change applies to them (`authoring-draft.ts`'s `hostedObjects`,
    // `applyObjectChanges`; a rule is per module, so the draft's other
    // rules are protected with them and the draft's own modules are named)
    // - are applied by its reducers, so a page that imported them directly
    // could keep a second copy that means something else (the split that
    // earned the root rule "App state lives in the Redux store"). Only the
    // document, the shared pure modules themselves and tests may import
    // them; every other importer is named below with its reason.
    {
      name: "document-rules-through-tour-document",
      severity: "error",
      from: {
        path: "^src/",
        pathNot: [
          "\\.test\\.ts$",
          "^src/test-support/",
          // The document and the shared pure modules (each other's peers),
          // named one by one: a new `tour-document-*` module is not exempt
          // until it is listed here. `tour-document-draft.ts` is the draft's
          // follower; `tour-document-save.ts` is the document's save - I/O,
          // the rebuild - whose snapshot and landing read the rules.
          "^src/tour-document\\.ts$",
          "^src/tour-document-draft\\.ts$",
          "^src/tour-document-save\\.ts$",
          "^src/(object-edits|finish-rebuild|tour-content|authoring-draft)\\.ts$",
          // Read-only helper, permanent: the AR placement's world view
          // (`tourObjectsOf`).
          "^src/creator-placement\\.ts$",
          // The draft's own modules, permanent: its storage (`withBaseKey`,
          // the draft's types) and the desktop's draft store (the offer
          // rules, and `hostedObjects` to tell what the opened file holds).
          "^src/draft-persistence\\.ts$",
          "^src/editor/editor-draft\\.ts$",
          // ...and the phone's draft store, its peer (the offer rules,
          // `hostedObjects`); it reads the tour only through the document.
          "^src/creator-draft\\.ts$",
        ],
      },
      to: {
        // `code-book.ts` since the codes moved into the store (debug-captures
        // plan M3a): the document's codes reducers apply its rules, and the
        // creator's codes module is a facade over them.
        path: "^src/(object-edits|finish-rebuild|tour-content|authoring-draft|code-book)\\.ts$",
      },
    },
  ],
};
