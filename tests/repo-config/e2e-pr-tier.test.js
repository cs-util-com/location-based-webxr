// Repo-meta test: the per-PR browser tier, the Playwright tests tagged `@pr`.
//
// Why this test matters: a pull request runs only the tagged tests (the full
// set runs on the full run). A tag that drifts out of a spec takes a core
// flow out of every PR without a red, so each package's count of tagged tests
// has a floor here, and lowering it is a visible diff of this file. The floor
// is a net count: a tag moved from one test to another in the same package,
// in one change, keeps it and passes; that move is a visible edit of the
// specs, which the review reads. A tag that drifts in is not held either: it
// costs tier time rather than coverage.
//
// What earns a tag: one test per core flow a pull request could break
// (opening, editing and saving a tour, the visitor's walk, a page's boot
// without errors, a known error path), and where a 2D and a 3D test cover
// the same flow, the 3D one: the long-text test "words typed just before
// Ctrl+S are in the saved tour" stands in for editor.spec.js's "Ctrl+S
// saves, and the browser's own save never opens".
//
// What counts as a tag: a test title ending in " @pr" (Playwright reads an
// `@word` in a title as a tag, and its grep matches the title), or the one
// conditional form a loop needs, a template title ending in
// `${<condition> ? " @pr" : ""}`. A title tag rather than the `{ tag }`
// option, because the option's extra argument makes Prettier re-indent the
// whole test body, a diff that collides with every branch editing the spec.
// Any other "@pr" in a spec file (a describe title, the middle of a title, a
// helper, the tag option) fails the scan, because the scan could not name
// what it selects.
//
// Coverage limits: it reads the source, not Playwright's loader, so a
// conditional tag is counted as one test, not as the instances it
// selects; and a spec file must sit under a package's own folder (not
// `node_modules`, `dist` or `test-results`).

import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { describe, expect, it } from 'vitest';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const tourPlan = await import(
  pathToFileURL(join(ROOT, 'GpsPlusSlamJs_TourViewer/playwright-tests/e2e-plan.js')).href
);
const osmLanes = await import(
  pathToFileURL(join(ROOT, 'GpsPlusSlamJs_OsmDemo/playwright-tests/e2e-lanes.js')).href
);
const SKIP = new Set(['node_modules', 'dist', 'test-results', 'playwright-report', '.vite']);

/** @param {string} dir @returns {string[]} spec files under dir, absolute */
function specFiles(dir) {
  /** @type {string[]} */
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name) || entry.name.startsWith('.')) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...specFiles(path));
    else if (/\.spec\.m?js$/.test(entry.name)) out.push(path);
  }
  return out;
}

/** @param {string} dir @returns {string[]} Playwright configs under dir, absolute */
function configFiles(dir) {
  /** @type {string[]} */
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name) || entry.name.startsWith('.')) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...configFiles(path));
    else if (/^playwright\.config\.m?js$/.test(entry.name)) out.push(path);
  }
  return out;
}

/**
 * The index just past the string literal that starts at `i`.
 * @param {string} s @param {number} i @returns {number}
 */
function endOfLiteral(s, i) {
  const quote = s[i];
  for (let j = i + 1; j < s.length; j += 1) {
    if (s[j] === '\\') j += 1;
    else if (s[j] === quote) return j + 1;
  }
  throw new Error(`unterminated string literal at ${i}`);
}

const PLAIN_TAG = / @pr$/;
const CONDITIONAL_TAG = /\$\{\s*([^{}?]+?)\s*\?\s*(["'])\s?@pr\2\s*:\s*(["'])\3\s*\}$/;

/**
 * Whether the line holding `at` is a comment line: one that starts, after
 * its indentation, with "//", "/*" or "*" (a line of a block comment). A
 * test commented out is written so; a full parser for the rest (a test
 * after code on its line) is not worth its own failure modes here.
 * @param {string} text @param {number} at @returns {boolean}
 */
function onCommentLine(text, at) {
  const start = text.lastIndexOf('\n', at - 1) + 1;
  return /^\s*(\/\/|\/\*|\*)/.test(text.slice(start, at));
}

/**
 * The tagged tests of one spec file, and how many "@pr" the file holds.
 * @param {string} text
 * @returns {{ tagged: string[], mentions: number }}
 */
function scanSpec(text) {
  /** @type {string[]} */
  const tagged = [];
  const call = /\btest\(\s*/g;
  let match;
  while ((match = call.exec(text))) {
    // A commented-out test is no test: its tag must not count. Its "@pr"
    // still counts among the mentions below, so the guard says so.
    if (onCommentLine(text, match.index)) continue;
    const at = match.index + match[0].length;
    if (!'"\'`'.includes(text[at] ?? '')) continue;
    const end = endOfLiteral(text, at);
    const title = text.slice(at + 1, end - 1);
    if (PLAIN_TAG.test(title)) {
      tagged.push(title.slice(0, -' @pr'.length));
      continue;
    }
    const conditional = text[at] === '`' ? CONDITIONAL_TAG.exec(title) : null;
    if (conditional) {
      const base = title.slice(0, conditional.index);
      tagged.push(`${base} [if ${conditional[1].replace(/\s+/g, ' ')}]`);
    }
  }
  return { tagged, mentions: (text.match(/@pr\b/g) ?? []).length };
}

/** package folder -> its tagged tests, as "spec file: title" */
function scanPackages() {
  /** @type {Record<string, string[]>} */
  const byPackage = {};
  /** @type {string[]} */
  const unreadable = [];
  for (const pkg of readdirSync(ROOT)
    .filter((d) => d.startsWith('GpsPlusSlamJs_'))
    .sort()) {
    for (const file of specFiles(join(ROOT, pkg)).sort()) {
      const { tagged, mentions } = scanSpec(readFileSync(file, 'utf8'));
      const name = relative(join(ROOT, pkg), file).replaceAll('\\', '/');
      if (mentions !== tagged.length) {
        unreadable.push(`${pkg}/${name}: ${mentions} "@pr" but ${tagged.length} tagged tests`);
      }
      if (tagged.length > 0) {
        byPackage[pkg] = [...(byPackage[pkg] ?? []), ...tagged.map((t) => `${name}: ${t}`)];
      }
    }
  }
  return { byPackage, unreadable };
}

/**
 * The fewest tagged tests each package may hold. A tag removed below the
 * floor fails, so the per-PR set cannot shrink without a visible edit of this
 * file; raise a floor when a package gains tags. A package with tagged tests
 * must be listed, so a new package's tier is held too.
 */
const MIN_TAGGED = {
  GpsPlusSlamJs_AnchorStarter: 10,
  GpsPlusSlamJs_DesignSystem: 7,
  GpsPlusSlamJs_Landing: 4,
  GpsPlusSlamJs_OsmDemo: 8,
  GpsPlusSlamJs_PhysicsDemo: 2,
  GpsPlusSlamJs_QrTrackingDemo: 3,
  GpsPlusSlamJs_RecorderApp: 16,
  GpsPlusSlamJs_TourViewer: 41,
  GpsPlusSlamJs_WayfindingHudDemo: 5,
};

describe('the per-PR browser tier', () => {
  const { byPackage, unreadable } = scanPackages();

  it('reads every "@pr" in a spec file as a test tag it can name', () => {
    expect(unreadable).toEqual([]);
  });

  // Why: a tag that drifts out of a spec takes a core flow out of every PR
  // without a red; the floor turns that into a failure here, unless a tag
  // added in the same package makes up the count (see the header).
  it('holds at least the floor of tagged tests per package, and lists every package with tags', () => {
    const counts = Object.fromEntries(Object.entries(byPackage).map(([p, t]) => [p, t.length]));
    expect(Object.keys(counts).sort()).toEqual(Object.keys(MIN_TAGGED).sort());
    for (const [pkg, floor] of Object.entries(MIN_TAGGED)) {
      expect(counts[pkg] ?? 0, pkg).toBeGreaterThanOrEqual(floor);
    }
  });

  // Each Tour Viewer and OsmDemo lane is its own CI job, and a tier job that
  // selects no test fails ("No tests found"): so every lane must hold a
  // tagged test. A spec that moves lanes, or a lane whose last tag goes,
  // fails here first.
  it.each([
    ['GpsPlusSlamJs_TourViewer', tourPlan],
    ['GpsPlusSlamJs_OsmDemo', osmLanes],
  ])('gives every %s CI lane at least one tier test', (pkg, plan) => {
    const taggedSpecs = new Set(
      (byPackage[pkg] ?? []).map((entry) => entry.slice(0, entry.indexOf(':')).split('/').pop()),
    );
    for (const lane of plan.LANES) {
      const held = plan.specsOfLane(lane).filter((name) => taggedSpecs.has(name));
      expect(held.length, `lane ${lane}`).toBeGreaterThan(0);
    }
  });

  // Why: each OsmDemo lane's config matches only its own spec files, so a
  // file the lane table does not name runs in no CI job, and the run stays
  // green. Read recursively: a spec in a subfolder is named by its path
  // there, which no lane names, so it fails here instead of running nowhere.
  it('names every OsmDemo spec file in exactly one lane', () => {
    const dir = join(ROOT, 'GpsPlusSlamJs_OsmDemo/playwright-tests');
    const onDisk = specFiles(dir)
      .map((file) => relative(dir, file).split('\\').join('/'))
      .sort();
    expect(Object.keys(osmLanes.SPECS).sort()).toEqual(onDisk);
    expect(osmLanes.LANES.flatMap((lane) => osmLanes.specsOfLane(lane)).sort()).toEqual(onDisk);
  });

  // Why: the test above reads only *.spec.(m)js files. Without a lane the
  // config must run exactly those, not Playwright's default (which also takes
  // *.spec.ts and *.test.js), or a file of another name would run locally and
  // in no CI lane.
  it('runs only *.spec.(m)js files in the OsmDemo when no lane is set', () => {
    const match = osmLanes.laneTestMatch({});
    expect(match).toHaveLength(1);
    const [pattern] = match;
    expect(pattern.test('a.spec.js')).toBe(true);
    expect(pattern.test('sub/a.spec.mjs')).toBe(true);
    expect(pattern.test('a.spec.ts')).toBe(false);
    expect(pattern.test('a.test.js')).toBe(false);
  });

  // A config that does not read the tier runs its whole suite on every PR
  // (or, without the retries rule, retries a flake twice where the tier
  // allows one): the floor would count tags nobody selects.
  it('has every Playwright config select the tier and its retries', () => {
    const configs = readdirSync(ROOT)
      .filter((d) => d.startsWith('GpsPlusSlamJs_'))
      .flatMap((pkg) => configFiles(join(ROOT, pkg)));
    expect(configs.length).toBeGreaterThanOrEqual(9);
    for (const file of configs) {
      const text = readFileSync(file, 'utf8');
      const name = relative(ROOT, file);
      expect(text, name).toMatch(/grep: playwrightGrep\(import\.meta\.url\)/);
      expect(text, name).toMatch(/retries: tierRetries\(process\.env/);
      // Without it the job's limit in ci.yml means nothing for this package:
      // a hang runs into the job's timeout and leaves no log.
      expect(text, name).toMatch(/globalTimeout: tierGlobalTimeout\(process\.env\)/);
    }
  });
});

describe('scanSpec', () => {
  // Why: the guard above is only as honest as its scanner; these pin the
  // forms it accepts and the ones it must refuse to read.
  it('reads a plain tag and a conditional one, and ignores an untagged test', () => {
    const text = [
      'test("a @pr", async () => {});',
      "test('b', async () => {});",
      'test(`c ${v.w}${v.w === 640 ? " @pr" : ""}`, async () => {});',
      "test(`d${x === 'y' ? ' @pr' : ''}`, async () => {});",
    ].join('\n');
    expect(scanSpec(text)).toEqual({
      tagged: ['a', 'c ${v.w} [if v.w === 640]', "d [if x === 'y']"],
      mentions: 3,
    });
  });

  it('counts an "@pr" it cannot read as a tag, so the guard fails on it', () => {
    for (const text of [
      'test.describe("d @pr", () => {});',
      'test("title with @pr in it", async () => {});',
      'test("e", { tag: "@pr" }, async () => {});',
      'test(`g${x ? " @pr" : ""} tail`, async () => {});',
      'test("h", async () => {}); // @pr',
      '// test("i @pr", async () => {});',
      '/* test("j @pr", async () => {}); */',
    ]) {
      const { tagged, mentions } = scanSpec(text);
      expect(mentions, text).toBeGreaterThan(tagged.length);
    }
  });

  // Why: a commented-out tagged test once counted as a tier test, so the
  // floor could count a test that never runs.
  it('reads no tag from a commented-out test, and keeps a "//" inside a title', () => {
    const text = [
      '  // test("gone @pr", async () => {});',
      '/* test("also gone @pr", async () => {}); */',
      ' * test("in a doc comment @pr", async () => {});',
      'test("kept // not a comment @pr", async () => {});',
    ].join('\n');
    expect(scanSpec(text).tagged).toEqual(['kept // not a comment']);
  });
});
