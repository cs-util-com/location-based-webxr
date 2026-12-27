// Repo-meta test: a canonical helper is not re-implemented under its own name.
//
// WHY THIS EXISTS. `check:dup` already runs jscpd on every commit, and it
// cannot see any of what this guards: it is invoked per package, so it compares
// a package only against ITSELF, and its floor is 50 tokens, which every helper
// below is far under. That is not a misconfiguration — it is a reasonable
// default nobody revisited as the workspace grew to twelve packages — but it
// means the repo had a copy-paste detector and four toasts, five `clamp01`s and
// four `smoothstep`s at the same time.
//
// THE RULE IT ENFORCES (the shared-helper rule, 2026-08-24): shared BEHAVIOUR
// is unified across packages; a pure one-liner may exist once per package.
// A copy kept on purpose says so in its comment or sidecar with the marker
// "deliberate copy (shared-helper rule", so every such copy is one search away. So the
// guard has two shapes, `shared` and `perPackage`, and which one a name gets is
// the decision, not an implementation detail.
//
// WHAT IT CANNOT DO. Stated in full, because a guard whose limits are unwritten
// gets read as covering everything. A review found most of these by trying to
// construct violations that slip past — which is the right way to read a
// source-text guard, and the right way to extend this list.
//
//  - **It is blind to the same helper under a different name.** The `el(id)`
//    family exists as `el`, `requireEl` and `getRequiredElement`; a fourth
//    `smoothstep` was found by a human reviewer as an inline, unnamed
//    expression in `terrain-slope.ts`. A name-keyed guard finds neither.
//    The one exception is a helper whose body carries a constant nothing else
//    uses (`SIGNATURES` below): mulberry32 is found under any name by its
//    increment, in production sources outside test-support and test-utils.
//  - **It only guards names someone listed.** It cannot find the NEXT
//    duplicated helper, only re-duplication of a known one. That is the trade
//    accepted when the cross-package detector (which could find new ones, at an
//    unmeasured noise cost) was deliberately not adopted.
//  - **It sees ONE workspace root.** `git ls-files` runs at the webxr repo
//    root, so a sibling checkout of the core library (the largest single
//    body of code the rule covers) is invisible to it. Making
//    it cross-root would mean a test in one repository reading another by
//    hardcoded sibling path, which is the coupling the pnpm-override rule
//    exists to keep out of CI. The rule still applies there; this guard does
//    not enforce it.
//  - **It sees `<pkg>/src/**.ts` only.** A copy in `scripts/`, `config/`, at a
//    package root, or in a `.js`/`.mjs`/`.tsx` file is out of scope.
//  - **A class method or object-literal shorthand is not matched.**
//    `class Util { clamp01(v) {} }` reads as a member, and matching that shape
//    would collide with every ordinary method name.
//  - **An UNTRACKED file is invisible.** `git ls-files` lists tracked paths
//    only, so a canonical helper newly created and not yet `git add`ed is not
//    found — which surfaces as the non-vacuity check below failing rather than
//    as a missed duplicate, i.e. it fails loudly and in the safe direction.
//    Staging the file fixes it; CI is unaffected because it only ever sees
//    committed trees. Found on 2026-08-29 while adding `normalizeBearingDeg`.
//
// It is still worth having: every entry below is a unification that was paid
// for once, and this is what stops it being undone by the next session that
// does not know the helper exists.

import { resolve } from "node:path";
import { existsSync } from "node:fs";
import { beforeAll, describe, it, expect } from "vitest";

import { readTracked, repoRoot, trackedFiles } from "./tracked-tree.js";

/**
 * The canonical helpers, and the rule each one is held to.
 *
 * `shared` — exactly one definition in THIS repo, at `home`.
 * `perPackage` — at most one definition in any single package of THIS repo.
 *
 * **"This repo" is `location-based-webxr` ONLY, and the distinction is not
 * pedantic.** `sourceFiles()` runs `git ls-files` with `cwd: repoRoot`, which
 * is this checkout — so nothing in the sibling `gps-plus-slam` root is scanned,
 * ever. That root holds the core library and the investigation package, and it
 * is where the rules below were being broken without anything going red. Found
 * 2026-09-22, all in the private investigation package: five hand-rolled
 * `escapeHtml` copies (rule `shared`), seven `median` definitions in that one
 * package (rule `perPackage`), and an unacknowledged `weightedMedian`. Only the
 * escapers were folded — they carry a character class, which the shared-helper rule names as
 * shared behaviour; the medians are a separate judgement about what "the"
 * median should even mean per call site.
 *
 * This docblock used to say "the whole repo", which a reader in a two-root
 * workspace naturally reads as "the workspace". A guard that over-claims its
 * scope is worse than a narrow one, because the narrow one does not get treated
 * as the registry of what is already unified.
 */
const CANONICAL = [
  {
    name: "uniformIn",
    rule: "shared",
    home: "GpsPlusSlamJs_AppFramework/src/test-utils/uniform-arbitrary.ts",
    why: "the distribution IS the contract: two copies drifting apart (grid, rounding, noBias) would sample two different worlds while both claim uniform",
  },
  {
    name: "uniformWithSeams",
    rule: "shared",
    home: "GpsPlusSlamJs_AppFramework/src/test-utils/uniform-arbitrary.ts",
    why: "the seam weight and the seam values decide whether the poles and the antimeridian are tested at all",
  },
  {
    name: "escapeHtml",
    rule: "shared",
    home: "GpsPlusSlamJs_AppFramework/src/utils/escape-html.ts",
    why: "two escapers means two chances to miss a character class, and the second one did miss `'`",
  },
  {
    name: "formatDistance",
    rule: "shared",
    home: "GpsPlusSlamJs_AppFramework/src/utils/format-distance.ts",
    why: "the same quantity was shown to the same user under three rounding rules",
  },
  {
    name: "createToast",
    rule: "shared",
    home: "GpsPlusSlamJs_AppFramework/src/utils/toast-core.ts",
    why: "the announcement contract is subtle and invisible in finished code",
  },
  {
    name: "formatDistanceLabel",
    rule: "shared",
    home: "GpsPlusSlamJs_AppFramework/src/visualization/wayfinding-placement.ts",
    why: "the same helper under a second name — it is a thin wrapper over format-distance now, and it is the only one of the three wrappers still wearing a formatter name, because it is published API and renaming it would break consumers",
  },
  {
    name: "clamp01",
    rule: "perPackage",
    why: "five copies gave three different answers for NaN and Infinity",
  },
  {
    name: "smoothstep",
    rule: "perPackage",
    why: "three character-identical copies three files apart in one package",
  },
  // The median family. `utils/median.ts` was created by the 2026-07-10
  // quality review to replace SIX private copies carrying two silently
  // different even-length rules, which is the most expensive unification in
  // this list — and it was the one name the guard never learned, so a
  // seventh copy appeared in the same package. Named exports get the
  // `shared` rule because picking the wrong rule is the whole failure mode;
  // the generic `median` gets `perPackage` for packages that cannot reach
  // the framework.
  {
    name: "interpolatingMedian",
    rule: "shared",
    home: "GpsPlusSlamJs_AppFramework/src/utils/median.ts",
    why: "the even-length rule is a contract — averaging two middles fabricates a value that was never observed",
  },
  {
    name: "lowerMedian",
    rule: "shared",
    home: "GpsPlusSlamJs_AppFramework/src/utils/median.ts",
    why: "the counterpart rule, and the copy that came back: elevation-offset-estimator.ts had its own by 2026-08-29",
  },
  {
    name: "weightedMedian",
    rule: "shared",
    home: "GpsPlusSlamJs_AppFramework/src/utils/median.ts",
    why: "its tie-breaking matches the core library’s private solver median, cross-checked in Investigation; a second copy here would drift from a helper it cannot see",
  },
  {
    name: "cubicBezierEasing",
    rule: "shared",
    home: "GpsPlusSlamJs_AppFramework/src/utils/cubic-bezier-easing.ts",
    why: "the wayfinding HUD mirrors a CSS animation whose easing is the token `--ease-out`; a second evaluator (or a look-alike `easeOutCubic`, of which Landing already has one) would drift from the sheet in every frame between the endpoints",
  },
  {
    name: "glslFloat",
    rule: "shared",
    home: "GpsPlusSlamJs_AppFramework/src/utils/glsl-float.ts",
    why: 'a GLSL float literal is a CONTRACT (always a "." or an exponent, no NaN): the private toFixed(4) copy in occlusion-mesh.ts wrote 1e-9 as "0.0000" and passed NaN into a shader, where three only logs and the material silently stops drawing',
  },
  {
    name: "mulberry32",
    rule: "shared",
    home: "GpsPlusSlamJs_AppFramework/src/utils/mulberry32.ts",
    why: "the draw sequence is a contract: a pinned star field, the speed dust, the cloud bake's blue noise and the optimizer check's test files all depend on it, and six private copies in two packages plus three in the framework's test utilities each carried the arithmetic once more",
  },
  {
    name: "normalizeBearingDeg",
    rule: "shared",
    home: "GpsPlusSlamJs_AppFramework/src/utils/bearing-degrees.ts",
    why: "six unnamed copies of `((deg % 360) + 360) % 360` in one package, and the early return that separates the correct form from them is a CONTRACT — without it `360 − ε` snaps to 0, a full turn that never happened (core-library fast-check counterexample −2.842e−14). A guard entry cannot see the unnamed form, but it can stop the seventh NAMED one",
  },
  {
    name: "nueBearingDeg",
    rule: "shared",
    home: "GpsPlusSlamJs_AppFramework/src/utils/nue-bearing.ts",
    why: 'the NUE axis order (x north, z east) is the whole risk, and a vertical direction must read as undefined, never a confident "north": OsmDemo\'s copy was lifted when the AR sun check needed the same conversion (2026-09-24); three unnamed framework copies of atan2(east, north) remain, filed as a follow-up',
  },
  {
    name: "bearingDeltaDeg",
    rule: "shared",
    home: "GpsPlusSlamJs_AppFramework/src/utils/bearing-degrees.ts",
    why: "the recorder and the framework each had an unnamed signed-delta expression, and they disagreed at exactly 180° - two conventions for one quantity, one of them on the bare double-mod the sibling normalizer exists to replace",
  },
  {
    name: "nearestRankPercentile",
    rule: "shared",
    home: "GpsPlusSlamJs_AppFramework/src/utils/percentile.ts",
    why: "the rank rule is a contract the frame recorder's pass/fail target rests on: three private copies (the sun check, OsmDemo's frame times, QrTrackingDemo's timings) differed at p = 0 and NaN p, and all took ceil(0.07 * 100) as rank 8",
  },
  {
    name: "createFrameTimes",
    rule: "shared",
    home: "GpsPlusSlamJs_AppFramework/src/utils/frame-times.ts",
    why: "moved from OsmDemo so the AR sun shadow line and the globe lab's recorder read one ring; a second ring with its own rank rule would report a different p95 for the same frames",
  },
  {
    name: "chainShaderPatch",
    rule: "shared",
    home: "GpsPlusSlamJs_AppFramework/src/utils/chain-shader-patch.ts",
    why: "three patches chain compile hooks; the earlier hook's text must be taken at install (three's default key reads the hook's text at key time), or materials with and without an earlier hook share one program",
  },
  {
    name: "insertAfterAnchor",
    rule: "shared",
    home: "GpsPlusSlamJs_AppFramework/src/utils/chain-shader-patch.ts",
    why: "a string replacement expands `$&` or `$1` in the inserted GLSL; the shared one uses a function replacer and throws on a missing three.js anchor instead of drawing unpatched",
  },
  {
    name: "positiveMod",
    rule: "perPackage",
    why: "one named copy per package so the next caller finds it",
  },
  {
    name: "percentile",
    rule: "perPackage",
    why: "the unqualified name says nothing about the rank rule (nearest rank or interpolated), the same reason as `median` below; the framework's private one in sun-check.ts was folded into utils/percentile.ts",
  },
  {
    name: "median",
    rule: "perPackage",
    why: "the unqualified name says nothing about the even-length rule, so two of them in one package is two rules nobody chose between - which is what GpsPlusSlamJs_Osm had",
  },
];

/**
 * Permanent, justified exceptions, keyed on `(name, file)`.
 *
 * The file path is what makes staleness decidable: an entry naming a definition
 * that no longer exists FAILS the test, so an exception cannot outlive the file
 * it excuses. That is the difference between an allowlist and a graveyard.
 */
const JUSTIFIED = [
  {
    name: "uniformIn",
    file: "GpsPlusSlamJs_Osm/src/test-utils/uniform-arbitrary.ts",
    why: "the OSM package does not depend on the framework (the framework depends on it); held to the same code by uniform-arbitrary-copies.test.js",
  },
  {
    name: "uniformWithSeams",
    file: "GpsPlusSlamJs_Osm/src/test-utils/uniform-arbitrary.ts",
    why: "the same copy as uniformIn above, in the same file; held to the same code by uniform-arbitrary-copies.test.js",
  },
  {
    name: "insertAfterAnchor",
    file: "GpsPlusSlamJs_Osm/src/three/shader-anchor.ts",
    why: "the OSM package does not depend on the framework (the framework depends on it); held to the same code by shader-anchor-copies.test.js",
  },
  {
    name: "mulberry32",
    file: "GpsPlusSlamJs_Osm/src/utils/mulberry32.ts",
    why: "the OSM package does not depend on the framework (the framework depends on it); held to the same code by mulberry32-copies.test.js",
  },
  {
    name: "escapeHtml",
    file: "GpsPlusSlamJs_Landing/src/chapter-dots.ts",
    why: "the landing page does not depend on the framework, and will not gain that dependency to share ten lines; held to the same contract by escape-html-copies.test.js",
  },
  {
    name: "formatDistance",
    file: "GpsPlusSlamJs_Globe/src/globe-readout.ts",
    why: "the globe's readout wants a different contract (thousands grouping at orbit, 'unknown' for a non-finite value) that the framework's options do not express",
  },
  // No smoothstep entry, deliberately. The framework's one copy
  // (utils/smoothstep.ts, the three-argument GLSL form) and OsmDemo's and
  // Landing's one-argument easing curves are one per package, which the
  // perPackage rule already allows. An exemption keyed to the canonical copy
  // EXCUSES it before the per-package count, so a second framework copy
  // would have passed unseen (sky/atmosphere M2 review, finding 4).
];

/**
 * Source files this guard reads: every package's production `src/`.
 *
 * **Test files are excluded**, and that is a decision rather than an oversight.
 * A test-local stub — `const clamp01 = vi.fn()`, or a differential test
 * re-implementing an old body under its real name — is not duplication of
 * production behaviour, but it IS a second definition in the package, so
 * including tests would fail the gate for a legitimate technique.
 */
function sourceFiles() {
  return (
    trackedFiles("*/src/**.ts")
      .filter((file) => !file.endsWith(".d.ts"))
      .filter((file) => !/\.(test|spec)\.ts$/.test(file))
      // The mirror of "an untracked file is invisible": a tracked file DELETED
      // but not yet staged is still listed, and reading it threw ENOENT, so the
      // gate crashed on every deletion until the deletion was staged (found
      // 2026-09-04 deleting `ref-point-importer.ts`). A missing file defines
      // nothing; skip it. CI is unaffected — it only sees committed trees.
      .filter((file) => existsSync(resolve(repoRoot, file)))
  );
}

/**
 * Does `source` DEFINE `name` at the top level?
 *
 * Deliberately narrow. It matches a declaration — `function name(`,
 * `const name = `, `let name = ` — and nothing else, so a call, an import, a
 * property, or a mention in prose does not count. A wider match is how a
 * source-text guard starts reporting comments: the overlay-contract guard did
 * exactly that on 2026-08-24, and a comment saying a package does NOT depend on
 * the framework failed the gate.
 */
export function definesHelper(source, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(
    // `export default async function name(` and every shorter form of it. A
    // review found `export default` and `var` slipping past the first version:
    // both are working ways to re-duplicate a canonical helper.
    `(?:^|\\n)\\s*(?:export\\s+(?:default\\s+)?)?(?:async\\s+)?function\\s+${escaped}\\s*[(<]` +
      `|(?:^|\\n)\\s*(?:export\\s+)?(?:const|let|var)\\s+${escaped}\\s*[:=]`,
  ).test(source);
}

/** The workspace package a repo-relative path belongs to. */
function packageOf(file) {
  return file.split("/")[0];
}

/** Every `(name, file)` where a canonical helper is defined. */
function definitions(files, read) {
  const found = [];
  for (const file of files) {
    const source = read(file);
    for (const { name } of CANONICAL) {
      if (definesHelper(source, name)) found.push({ name, file });
    }
  }
  return found;
}

/** Definitions that break the rule, as human-readable strings. */
export function violations(found, canonical, justified) {
  const excused = new Set(justified.map((e) => `${e.name} @ ${e.file}`));
  const problems = [];

  for (const entry of canonical) {
    const mine = found
      .filter((d) => d.name === entry.name)
      .filter((d) => !excused.has(`${d.name} @ ${d.file}`));

    if (entry.rule === "shared") {
      for (const d of mine) {
        if (d.file !== entry.home) {
          problems.push(
            `${entry.name} is defined at ${d.file}; its one home is ${entry.home}`,
          );
        }
      }
    } else {
      const byPackage = new Map();
      for (const d of mine) {
        const pkg = packageOf(d.file);
        byPackage.set(pkg, [...(byPackage.get(pkg) ?? []), d.file]);
      }
      for (const [pkg, paths] of byPackage) {
        if (paths.length > 1) {
          problems.push(
            `${entry.name} is defined ${paths.length} times in ${pkg}: ${paths.join(", ")}`,
          );
        }
      }
    }
  }

  return problems.sort();
}

/**
 * Canonical helpers recognisable by their BODY, whatever their name.
 *
 * The name-keyed check above is blind to a renamed copy (see "WHAT IT CANNOT
 * DO"). Where a helper's body carries a constant nothing else uses, that
 * constant finds a copy under any name: the six removed mulberry32 copies were
 * called `mulberry`, `seeded` and the like, and every one added 0x6d2b79f5.
 * Comments are ignored, so prose naming the constant does not count.
 */
const SIGNATURES = [
  {
    name: "mulberry32",
    pattern: /0x6d2b79f5|\b1831565813\b/i,
    home: "GpsPlusSlamJs_AppFramework/src/utils/mulberry32.ts",
  },
];

/**
 * The files the signature check reads: production sources only. Test helpers
 * under `test-support/` and `test-utils/` are left out like test files, since
 * several test-only copies of the generator remain there by choice (listed in
 * the canonical file's sidecar).
 */
function signatureFiles() {
  return sourceFiles().filter(
    (file) => !/\/(test-support|test-utils)\//.test(file),
  );
}

/** Drops block and line comments, so prose never counts as a copy. */
function withoutComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

/**
 * Files carrying a signature away from its home, as human-readable strings.
 * A copy excused by name in `justified` is excused here too, in that file only.
 */
export function signatureCopies(files, read, signatures, justified = []) {
  const problems = [];
  const excused = new Set(justified.map((e) => `${e.name} @ ${e.file}`));
  for (const file of files) {
    const source = withoutComments(read(file));
    for (const entry of signatures) {
      if (file === entry.home) continue;
      if (excused.has(`${entry.name} @ ${file}`)) continue;
      if (entry.pattern.test(source)) {
        problems.push(
          `${entry.name}'s constant appears in ${file}; its one home is ${entry.home}`,
        );
      }
    }
  }
  return problems.sort();
}

/** Justified entries whose definition no longer exists. */
export function staleExceptions(found, justified) {
  const live = new Set(found.map((d) => `${d.name} @ ${d.file}`));
  return justified
    .filter((e) => !live.has(`${e.name} @ ${e.file}`))
    .map((e) => `${e.name} @ ${e.file}`)
    .sort();
}

describe("duplicate-helper guard", () => {
  // The tree's definitions, read ONCE, in setup: the scan reads every
  // package's src/**.ts, and run inside a test it was charged to that test's
  // 5 s (three times, unmemoised) and timed out on a loaded machine five
  // times on 2026-10-11, never on an assertion. A hook has its own limit;
  // each test below then measures only its own check.
  /** @type {ReturnType<typeof definitions>} */
  let found;
  beforeAll(() => {
    found = definitions(sourceFiles(), readTracked);
  });
  describe("definesHelper", () => {
    // The matcher is the whole guard, so it is tested against the shapes that
    // must and must not count — a source-text rule that matches nothing passes
    // silently, and one that matches too much fails on prose.
    it("matches real definitions", () => {
      for (const source of [
        "export function clamp01(value: number): number {",
        "function clamp01(x) {",
        "const clamp01 = (v) => v;",
        "export const smoothstep = (t: number): number => t;",
        "export async function createToast(root) {",
        "export function escapeHtml<T>(v: T) {",
      ]) {
        const name = /clamp01|smoothstep|createToast|escapeHtml/.exec(
          source,
        )[0];
        expect(definesHelper(source, name)).toBe(true);
      }
    });

    it("matches the shapes the repo really writes", () => {
      // NOT hand-written one-liners: these are the actual bodies that existed
      // before unification, JSDoc and all: one-line snippets
      // cannot tell you whether the regex survives a doc comment above the
      // declaration, a generic parameter, or a multi-line signature.
      const historical = [
        [
          "clamp01",
          `/**\n * Pure compute helpers\n */\n\nfunction clamp01(x: number): number {\n  if (!Number.isFinite(x)) return 0;\n  if (x < 0) return 0;\n  if (x > 1) return 1;\n  return x;\n}`,
        ],
        [
          "clamp01",
          `function clamp01(x: number): number {\n  return Math.min(1, Math.max(0, x));\n}`,
        ],
        [
          "clamp01",
          `function clamp01(v: number): number {\n  return v < 0 ? 0 : v > 1 ? 1 : v;\n}`,
        ],
        [
          "smoothstep",
          `/** Smoothstep - zero slope at both ends. */\nconst smoothstep = (t: number): number => t * t * (3 - 2 * t);`,
        ],
        [
          "smoothstep",
          `function smoothstep(edge0: number, edge1: number, x: number): number {\n  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));\n  return t * t * (3 - 2 * t);\n}`,
        ],
        [
          "escapeHtml",
          `function escapeHtml(text: string): string {\n  return text\n    .replaceAll("&", "&amp;");\n}`,
        ],
        [
          "createToast",
          `export function createToast(\n  root: HTMLElement,\n  options: ToastOptions = {}\n): Toast {`,
        ],
      ];

      for (const [name, source] of historical) {
        expect(definesHelper(source, name)).toBe(true);
      }
    });

    it("matches the forms that used to slip past", () => {
      // Each of these was a working way to re-duplicate a canonical helper
      // until a review pointed them out.
      expect(
        definesHelper("export default function clamp01(v) {}", "clamp01"),
      ).toBe(true);
      expect(
        definesHelper(
          "export default async function createToast(r) {}",
          "createToast",
        ),
      ).toBe(true);
      expect(definesHelper("var clamp01 = (v) => v;", "clamp01")).toBe(true);
    });

    it("does not match calls, imports, properties or prose", () => {
      for (const source of [
        "return clamp01(value);",
        "import { clamp01 } from './clamp01.js';",
        "const x = { clamp01: 1 };",
        "// clamp01 lives in the framework now",
        'export { clamp01 } from "./clamp01.js";',
        "const clamped = clamp01(v);",
      ]) {
        expect(definesHelper(source, "clamp01")).toBe(false);
      }
    });
  });

  it("finds the canonical helpers where they live (so the guard is not vacuous)", () => {
    // Without this, a matcher that matched NOTHING would leave every assertion
    // below permanently green.
    const paths = found.map((d) => `${d.name} @ ${d.file}`);

    for (const entry of CANONICAL.filter((e) => e.rule === "shared")) {
      expect(paths).toContain(`${entry.name} @ ${entry.home}`);
    }
    expect(paths).toContain(
      "clamp01 @ GpsPlusSlamJs_AppFramework/src/utils/clamp01.ts",
    );
    expect(paths).toContain("smoothstep @ GpsPlusSlamJs_OsmDemo/src/easing.ts");
  });

  describe("violations", () => {
    it("flags a shared helper defined away from its home", () => {
      const canonical = [
        { name: "escapeHtml", rule: "shared", home: "a/x.ts" },
      ];
      const found = [
        { name: "escapeHtml", file: "a/x.ts" },
        { name: "escapeHtml", file: "b/y.ts" },
      ];

      expect(violations(found, canonical, [])).toEqual([
        "escapeHtml is defined at b/y.ts; its one home is a/x.ts",
      ]);
    });

    it("allows one per package but not two", () => {
      const canonical = [{ name: "clamp01", rule: "perPackage" }];
      const oneEach = [
        { name: "clamp01", file: "a/x.ts" },
        { name: "clamp01", file: "b/y.ts" },
      ];
      const twoInOne = [...oneEach, { name: "clamp01", file: "a/z.ts" }];

      expect(violations(oneEach, canonical, [])).toEqual([]);
      expect(violations(twoInOne, canonical, [])).toHaveLength(1);
    });

    it("excuses a justified definition", () => {
      const canonical = [
        { name: "escapeHtml", rule: "shared", home: "a/x.ts" },
      ];
      const found = [
        { name: "escapeHtml", file: "a/x.ts" },
        { name: "escapeHtml", file: "b/y.ts" },
      ];
      const justified = [{ name: "escapeHtml", file: "b/y.ts", why: "reason" }];

      expect(violations(found, canonical, justified)).toEqual([]);
    });
  });

  it("every justified exception still names a real definition", () => {
    // An exception that outlives its file is a claim nobody checked. Failing on
    // it is what keeps the list from becoming a graveyard.
    expect(staleExceptions(found, JUSTIFIED)).toEqual([]);
  });

  describe("signatureCopies", () => {
    // Why: the six removed mulberry32 copies were named `mulberry`, `seeded`
    // and the like, so the name-keyed entry above would miss a seventh under a
    // new name. Every copy carries the generator's increment constant whatever
    // it is called, so the constant is the key that survives a rename.
    const signatures = [
      {
        name: "mulberry32",
        pattern: /0x6d2b79f5|\b1831565813\b/i,
        home: "a/src/utils/mulberry32.ts",
      },
    ];
    const tree = {
      "a/src/utils/mulberry32.ts": "a = (a + 0x6d2b79f5) >>> 0;",
      "b/src/noise.ts":
        "function seeded(s) { return () => { s = (s + 0x6D2B79F5) | 0; }; }",
      "c/src/stars.ts": "let a = seed;\n a = (a + 1831565813) >>> 0;",
      "d/src/notes.ts":
        "// a copy of mulberry32 (0x6d2b79f5) once lived here\n/* 0x6d2b79f5 */",
    };
    const read = (file) => tree[file];

    it("flags a renamed copy, in any spelling of the constant, away from its home", () => {
      expect(signatureCopies(Object.keys(tree), read, signatures)).toEqual([
        "mulberry32's constant appears in b/src/noise.ts; its one home is a/src/utils/mulberry32.ts",
        "mulberry32's constant appears in c/src/stars.ts; its one home is a/src/utils/mulberry32.ts",
      ]);
    });

    it("excuses a justified copy in its own file and nowhere else", () => {
      // Why: an exception for one file must not open the door for the next.
      const justified = [{ name: "mulberry32", file: "b/src/noise.ts" }];
      expect(
        signatureCopies(Object.keys(tree), read, signatures, justified),
      ).toEqual([
        "mulberry32's constant appears in c/src/stars.ts; its one home is a/src/utils/mulberry32.ts",
      ]);
    });
  });

  it("finds each signature in its home (so the constant check is not vacuous)", () => {
    for (const entry of SIGNATURES) {
      expect(
        signatureCopies([entry.home], readTracked, [
          { ...entry, home: "elsewhere" },
        ]),
      ).toHaveLength(1);
    }
  });

  it("no canonical helper is copied under another name", () => {
    // A non-empty result names the file: import the canonical helper instead.
    expect(
      signatureCopies(signatureFiles(), readTracked, SIGNATURES, JUSTIFIED),
    ).toEqual([]);
  });

  it("every justified exception carries a reason", () => {
    for (const entry of JUSTIFIED) {
      expect(entry.why.length).toBeGreaterThan(20);
    }
  });

  it("no canonical helper is re-implemented", () => {
    // A non-empty result names the offending file: import the canonical helper,
    // or add a JUSTIFIED entry saying why this one cannot.
    expect(violations(found, CANONICAL, JUSTIFIED)).toEqual([]);
  });
});
