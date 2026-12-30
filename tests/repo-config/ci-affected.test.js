// Repo-meta test: the edges the CI selector (scripts/ci/affected.mjs) runs on.
//
// Why this test matters: the selector runs a package only when a change
// reaches it through an edge it knows: a manifest dependency, a served edge,
// or a root stage and a matrix entry. A package reached by an edge it does
// not know is skipped, and CI stays green over a break. Each guard below
// fails when the workspace gains such an edge, so the map is updated before
// the selection is trusted:
// - a package with no root stage or no matrix entry is never run;
// - a folder the design system serves by path is no manifest dependency;
// - a code file (tests included) reaching into `../GpsPlusSlamJs_<X>`
//   reads a package it may not declare; a read edge (CI_READ_BY) runs the
//   reader's unit-test stage only, so it counts for no file the Playwright
//   stages load: a file under playwright-tests/, a Playwright config, a
//   `*.fast.spec.*` or `*.smoke.spec.*` outside src/, the Vite config of a
//   package with a Playwright config (the web server Playwright starts), and
//   every file one of them reaches by relative import, in its own package or
//   another (a src/ helper a spec imports, or a src/dev-server/ module a Vite
//   config imports, needs a dependency or a served edge). A web server
//   started another way (the design system's `node serve.mjs`) is not
//   walked: what it imports needs its edges checked by hand.
//   Only that `..` spelling is seen: a read resolved from the repo root
//   (`new URL('GpsPlusSlamJs_X/...', rootUrl)`) is not, and needs an edge
//   added by hand; nor is an import by package
//   name or alias followed, nor a module a page loads by `<script src>` or
//   an import map (the Tour Viewer's pages load /src/main.ts and
//   /src/editor/edit-main.ts): a src/ module on such a page that reads a
//   peer needs its edge checked by hand too;
// - a reader's root stage sits in a matrix entry that runs browser stages,
//   so a read edge would run the reader's browser specs too;
// - a change to the workflows, a local action or scripts/ changes the run itself;
// - a job no single package reaches would never run once selection is on.

import { posix } from 'node:path';

import { describe, expect, it } from 'vitest';

import { defaultRoutes } from '../../GpsPlusSlamJs_DesignSystem/serve-routes.mjs';
import { CI_JOBS } from '../../scripts/ci/jobs.mjs';
import {
  CI_READ_BY,
  CI_SERVED_BY,
  SERVED_EXEMPT,
  affected,
  ciForcesWholeSet,
  packageStages,
} from '../../scripts/ci/affected.mjs';
import { workspacePackages } from '../../scripts/test-changed/workspace-tree.mjs';
import { PROJECTS } from '../../scripts/test-timing/projects.mjs';
import { readTracked, repoRoot, trackedFiles } from './tracked-tree.js';

const packages = workspacePackages(repoRoot);
const rootStages = PROJECTS.find((p) => p.dir === '.').stages;
const stageOf = packageStages(PROJECTS, packages);
const DESIGN_SYSTEM = 'GpsPlusSlamJs_DesignSystem';

/** @param {string[]} changed */
const run = (changed) => affected({ changed, packages, stageOf, jobs: CI_JOBS });

/** @param {{ scripts: string }} entry */
const scriptList = (entry) => entry.scripts.trim().split(/\s+/);

// `../GpsPlusSlamJs_X` and `join(here, '..', 'GpsPlusSlamJs_X')`, by the whole name.
const PEER = /\.\.(?:\/|['"]\s*,\s*['"])(GpsPlusSlamJs_[A-Za-z0-9]+)/g;
/** @param {string} text */
const peersOf = (text) => [...text.matchAll(PEER)].map((m) => m[1]);

// Every tracked code file, tests included: a test that reads another
// package's files by path breaks on a change there, and runs only when
// the selector links the two.
const CODE = /\.(?:[cm]?[jt]s|json)$/;

const PLAYWRIGHT_CONFIG = /(?:^|\/)playwright\.config\.[a-z]+$/;
const VITE_CONFIG = /(?:^|\/)vite\.config\.[cm]?[jt]s$/;

/**
 * A file the Playwright stages load: anything under playwright-tests/, a
 * Playwright config, and a `*.fast.spec.*` or `*.smoke.spec.*` outside src/
 * (the design system keeps its 3d/ and labs/ specs beside their pages, and
 * its config collects those two names only). A `*.spec.*` under src/ is a
 * unit test: the AppFramework's, the Osm package's and the Recorder app's
 * vitest configs collect the `*.spec.ts` files under src/, and no Playwright
 * config collects from src/ (a real-tree case holds both sides).
 *
 * @param {string} rel - a path inside a package, or repo-relative
 */
const isPlaywright = (rel) =>
  rel.split('/').includes('playwright-tests') ||
  PLAYWRIGHT_CONFIG.test(rel) ||
  (/\.(?:fast|smoke)\.spec\.[cm]?[jt]s$/.test(rel) && !rel.split('/').includes('src'));

/**
 * The specs isPlaywright would not see were a Playwright config to collect
 * them: a `*.spec.*` outside playwright-tests/ and outside src/ that is no
 * fast or smoke spec.
 *
 * @param {readonly string[]} files - repo-relative
 * @returns {string[]}
 */
const specsOutsideConvention = (files) =>
  files.filter((f) => /\.spec\.[cm]?[jt]s$/.test(f) && !isPlaywright(f) && !f.split('/').includes('src'));

/**
 * The Playwright configs that could collect a spec under src/: one in
 * playwright-tests/ with any `testDir` (a project's included) other than
 * `"."`, and one elsewhere without a `testMatch`, with no spec glob, with a
 * spec glob that is no fast or smoke spec, or with a glob or `testDir`
 * through `src`. A text check: the globs are every quoted spec name in the
 * file, not only the value of `testMatch`, which errs toward flagging.
 *
 * @param {readonly { path: string, text: string }[]} configs - repo-relative path, source
 * @returns {string[]} one `<path>: <why>` line per problem
 */
const srcReachingConfigs = (configs) =>
  configs.flatMap(({ path, text }) => {
    const testDirs = [...text.matchAll(/\btestDir:\s*(["'])(.*?)\1/g)].map((m) => m[2]);
    if (path.split('/').includes('playwright-tests')) {
      const other = testDirs.filter((d) => d !== '.');
      return testDirs.length > 0 && other.length === 0 ? [] : [`${path}: testDir is not "." (${other.join(', ') || 'none'})`];
    }
    if (!/\btestMatch:/.test(text)) return [`${path}: no testMatch`];
    const globs = [...text.matchAll(/(["'])([^"'\n]*\.spec\.[^"'\n]*)\1/g)].map((m) => m[2]);
    if (globs.length === 0) return [`${path}: no spec glob`];
    const problems = [
      ...[...testDirs, ...globs].filter((p) => p.split('/').includes('src')).map((p) => `reaches src/ through ${p}`),
      ...globs.filter((g) => !/\.(?:fast|smoke)\.spec\.[^/]*$/.test(g)).map((g) => `collects more than fast or smoke specs: ${g}`),
    ];
    return problems.length ? [`${path}: ${problems.join('; ')}`] : [];
  });

/**
 * The files under src/ named like a fast or smoke spec: what a glob through
 * `**` or a `*` folder of a config outside playwright-tests/ could collect
 * there.
 *
 * @param {readonly string[]} files - repo-relative paths
 * @returns {string[]}
 */
const playwrightNamesUnderSrc = (files) =>
  files.filter((f) => /\.(?:fast|smoke)\.spec\.[cm]?[jt]s$/.test(f) && f.split('/').includes('src'));

// `from './x'`, `import './x'` and `import('./x')`: the relative imports only.
const RELATIVE_IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"](\.\.?\/[^'"]+)['"]/g;
// `import type ... from '...'` and `export type ... from '...'`: erased before the code runs.
const TYPE_ONLY = /\b(?:import|export)\s+type\s[^;'"]*?\bfrom\s*['"][^'"]*['"]/g;
// Comments, which load nothing: a JSDoc `{import('./x.js').T}` or a
// commented-out import. Only a comment that opens at a line's start or after
// whitespace or `;(=,[{` counts, so `'src/**/*.ts'` and `'https://...'` in a
// string survive (build-lookdev.mjs strips its sources the same way). Not
// after `.`: a `'./*'` glob string would lose the code after it, while a cast
// after a spread (`.../** @type ... */ (x)`) only names a type in vain.
const COMMENTS = /(^|[\s;(=,[{])(?:\/\*[\s\S]*?\*\/|\/\/[^\n]*)/gm;

/**
 * The file a relative import names, as TypeScript and Node resolve it: the
 * path itself, a `.js` spelling of a `.ts` file, or an extension or index
 * file added; null when none is tracked.
 *
 * @param {string} from - the importing file, repo-relative
 * @param {string} spec - the relative specifier
 * @param {ReadonlySet<string>} tracked
 * @returns {string | null}
 */
function resolveImport(from, spec, tracked) {
  const target = posix.normalize(posix.join(posix.dirname(from), spec));
  const stem = target.replace(/\.[cm]?js$/, '');
  const candidates = [
    target,
    `${stem}.ts`,
    `${stem}.mts`,
    `${stem}.cts`,
    `${target}.ts`,
    `${target}.js`,
    `${target}.mjs`,
    `${target}/index.ts`,
    `${target}/index.js`,
  ];
  return candidates.find((c) => tracked.has(c)) ?? null;
}

/**
 * The files the Playwright stages load: every Playwright file, the Vite config
 * of every package with a Playwright config (its web server, which imports
 * modules such as `src/dev-server/`), and every file they reach through
 * relative imports (not type-only ones, not in comments), at any depth and
 * across packages (the design system's specs import other packages' sources).
 *
 * @param {readonly string[]} files - every package's tracked files, repo-relative
 * @param {(file: string) => string} read
 * @returns {Set<string>}
 */
function browserFiles(files, read) {
  const tracked = new Set(files);
  const pkgOf = (/** @type {string} */ f) => f.split('/')[0];
  const withPlaywright = new Set(files.filter((f) => PLAYWRIGHT_CONFIG.test(f)).map(pkgOf));
  const reached = new Set(
    files.filter(
      (f) => CODE.test(f) && (isPlaywright(f) || (VITE_CONFIG.test(f) && withPlaywright.has(pkgOf(f))))
    )
  );
  const queue = [...reached];
  while (queue.length > 0) {
    const file = /** @type {string} */ (queue.pop());
    for (const [, spec] of read(file).replace(COMMENTS, '$1').replace(TYPE_ONLY, '').matchAll(RELATIVE_IMPORT)) {
      const target = resolveImport(file, spec, tracked);
      if (target && CODE.test(target) && !reached.has(target)) {
        reached.add(target);
        queue.push(target);
      }
    }
  }
  return reached;
}

/**
 * Each read of a peer package by path that the selector does not link: by a
 * manifest dependency, a served edge, or (for a file outside the browser
 * stages) a read edge. A file a Playwright file imports runs in those stages
 * too, so a read edge counts for it no more than for the spec.
 *
 * @param {object} input
 * @param {{ dir: string }} input.pkg
 * @param {readonly string[]} input.files - the package's tracked files, repo-relative
 * @param {(file: string) => string} input.read
 * @param {ReadonlySet<string>} input.browser - browserFiles() of the whole tree
 * @param {ReadonlySet<string>} input.known - every package dir
 * @param {ReadonlySet<string>} input.depDirs - the dirs of the package's manifest dependencies
 * @param {Readonly<Record<string, string | readonly string[]>>} input.servedBy - CI_SERVED_BY
 * @param {Readonly<Record<string, readonly string[]>>} input.readBy - CI_READ_BY
 * @returns {string[]} one line per unlinked read
 */
function unlinkedReads({ pkg, files, read, browser, known, depDirs, servedBy, readBy }) {
  /** @type {string[]} */
  const found = [];
  for (const file of files) {
    const rel = file.slice(pkg.dir.length + 1);
    if (!CODE.test(rel)) continue;
    for (const peer of peersOf(read(file))) {
      if (peer === pkg.dir || !known.has(peer)) continue;
      const linked =
        depDirs.has(peer) ||
        [servedBy[peer]].flat().includes(pkg.dir) ||
        (!browser.has(file) && (readBy[peer] ?? []).includes(pkg.dir));
      if (!linked) found.push(`${file} reads ../${peer}`);
    }
  }
  return found;
}

describe('every package is reachable by the selector', () => {
  it.each(packages.map((p) => [p.dir, p]))('%s has exactly one root stage and a matrix entry', (_dir, pkg) => {
    const stages = rootStages.filter((s) => s.command === `pnpm --filter ${pkg.name} test`);
    expect(stages.map((s) => s.name), pkg.dir).toHaveLength(1);
    const entries = CI_JOBS.filter((e) => e.dir === pkg.dir || scriptList(e).includes(stages[0].name));
    expect(entries.length, pkg.dir).toBeGreaterThan(0);
  });
});

describe('every folder the design system serves is a served edge', () => {
  it('maps each package folder in its routes to the design system, or names why not', () => {
    const served = new Set(
      defaultRoutes(repoRoot)
        .map((r) => r.dir.slice(repoRoot.length + 1).replaceAll('\\', '/').split('/')[0])
        .filter((dir) => dir !== DESIGN_SYSTEM)
    );
    expect(served.size).toBeGreaterThan(0);
    for (const dir of served) {
      if (SERVED_EXEMPT[dir]) continue;
      expect([CI_SERVED_BY[dir]].flat(), dir).toContain(DESIGN_SYSTEM);
    }
    for (const [dir, reason] of Object.entries(SERVED_EXEMPT)) {
      expect(served.has(dir), dir).toBe(true);
      expect(reason.length, dir).toBeGreaterThan(20);
    }
  });
});

describe('code files read only packages the selector links', () => {
  it('finds a peer by relative path and by path segments, by its whole name', () => {
    expect(peersOf(`import x from '../GpsPlusSlamJs_Globe/src/a.js';`)).toEqual(['GpsPlusSlamJs_Globe']);
    expect(peersOf(`join(here, "..", "GpsPlusSlamJs_Osm3D", "src")`)).toEqual(['GpsPlusSlamJs_Osm3D']);
    expect(peersOf(`path.join(root, '..' , 'GpsPlusSlamJs_Osm')`)).toEqual(['GpsPlusSlamJs_Osm']);
  });

  // Why: a spec the folder rule misses runs in the browser stages yet passed
  // as a unit-test read; the design system keeps its specs beside its pages.
  it('counts a Playwright spec outside playwright-tests/ as a Playwright file', () => {
    expect(isPlaywright('3d/pages.fast.spec.mjs')).toBe(true);
    expect(isPlaywright('labs/globe/globe-look.smoke.spec.mjs')).toBe(true);
    expect(isPlaywright('playwright-tests/helpers/x.ts')).toBe(true);
    expect(isPlaywright('playwright.config.ts')).toBe(true);
    expect(isPlaywright('src/spec-format.ts')).toBe(false);
    expect(isPlaywright('src/a.test.ts')).toBe(false);
  });

  // Why: the AppFramework's, the Osm package's and the Recorder app's vitest
  // configs collect `src/**/*.spec.ts` as unit tests, which a read edge does cover; only the
  // design system's `*.fast.spec.*` and `*.smoke.spec.*` outside src/ are
  // Playwright specs outside a playwright-tests/ folder.
  it('counts no vitest spec under src/ as a Playwright file', () => {
    expect(isPlaywright('src/geo/geo.spec.ts')).toBe(false);
    expect(isPlaywright('GpsPlusSlamJs_Osm/src/a.spec.ts')).toBe(false);
    expect(isPlaywright('src/a.smoke.spec.ts')).toBe(false);
    expect(isPlaywright('labs/a.spec.mjs')).toBe(false);
  });

  // Why: a read edge runs the reader's unit-test stage only, so a Playwright
  // file, or a src/ helper it imports, that reads a peer by path is a break no
  // run on that peer ever sees. Each case plants one such read.
  describe('a read reached from a Playwright file needs a dependency or a served edge', () => {
    /**
     * @param {Record<string, string>} files - path -> text
     * @param {Record<string, readonly string[]>} readBy
     */
    const fixture = (files, readBy) =>
      unlinkedReads({
        pkg: { dir: 'GpsPlusSlamJs_P' },
        files: Object.keys(files).filter((file) => file.startsWith('GpsPlusSlamJs_P/')),
        read: (file) => files[file],
        browser: browserFiles(Object.keys(files), (file) => files[file]),
        known: new Set(['GpsPlusSlamJs_P', 'GpsPlusSlamJs_Q', 'GpsPlusSlamJs_R']),
        depDirs: new Set(),
        servedBy: {},
        readBy,
      });
    const READ_EDGE = { GpsPlusSlamJs_Q: ['GpsPlusSlamJs_P'] };
    const HELPER = "export const dir = '../GpsPlusSlamJs_Q/fixtures';\n";

    it('accepts a read edge for a unit test', () => {
      expect(fixture({ 'GpsPlusSlamJs_P/src/a.test.ts': HELPER }, READ_EDGE)).toEqual([]);
    });

    it('rejects a read edge for a spec named *.smoke.spec.* outside playwright-tests/', () => {
      expect(fixture({ 'GpsPlusSlamJs_P/labs/a.smoke.spec.mjs': HELPER }, READ_EDGE)).toEqual([
        'GpsPlusSlamJs_P/labs/a.smoke.spec.mjs reads ../GpsPlusSlamJs_Q',
      ]);
    });

    it('rejects a read edge for a src/ helper a Playwright spec imports, through any depth of relative imports', () => {
      const files = {
        'GpsPlusSlamJs_P/playwright-tests/a.spec.ts': "import { b } from '../src/b.js';\n",
        'GpsPlusSlamJs_P/src/b.ts': "export { dir as b } from './helper';\n",
        'GpsPlusSlamJs_P/src/helper.ts': HELPER,
      };
      expect(fixture(files, READ_EDGE)).toEqual(['GpsPlusSlamJs_P/src/helper.ts reads ../GpsPlusSlamJs_Q']);
    });

    it('accepts the same helper when only unit tests import it', () => {
      const files = {
        'GpsPlusSlamJs_P/src/b.test.ts': "import { dir } from './helper.ts';\n",
        'GpsPlusSlamJs_P/src/helper.ts': HELPER,
      };
      expect(fixture(files, READ_EDGE)).toEqual([]);
    });

    // Why: the design system's specs import other packages' sources, so a
    // helper of one package can run in another package's browser stages.
    it("rejects a read edge for a helper that another package's spec imports", () => {
      const files = {
        'GpsPlusSlamJs_R/labs/a.smoke.spec.mjs': "import { dir } from '../../GpsPlusSlamJs_P/src/helper.ts';\n",
        'GpsPlusSlamJs_P/src/helper.ts': HELPER,
      };
      expect(fixture(files, READ_EDGE)).toEqual(['GpsPlusSlamJs_P/src/helper.ts reads ../GpsPlusSlamJs_Q']);
    });

    // Why: `import type` and `export type` are erased before the code runs,
    // so a helper reached only that way never loads in the browser stages.
    it('accepts a read edge for a helper a spec imports only as a type', () => {
      const files = {
        'GpsPlusSlamJs_P/playwright-tests/a.spec.ts':
          "import type { Dir } from '../src/helper.js';\nexport type { Dir as D } from '../src/helper.js';\n",
        'GpsPlusSlamJs_P/src/helper.ts': HELPER,
      };
      expect(fixture(files, READ_EDGE)).toEqual([]);
    });

    // Why: Playwright loads `.mts` modules too; a guard blind to them lets
    // a spec or a module between spec and helper hide a read.
    it('follows a spec and a module in .mts', () => {
      const files = {
        'GpsPlusSlamJs_P/playwright-tests/a.spec.mts': "import { b } from '../src/b.mjs';\n",
        'GpsPlusSlamJs_P/src/b.mts': "export { dir as b } from './helper.js';\n",
        'GpsPlusSlamJs_P/src/helper.ts': HELPER,
      };
      expect(fixture(files, READ_EDGE)).toEqual(['GpsPlusSlamJs_P/src/helper.ts reads ../GpsPlusSlamJs_Q']);
    });

    // Why: in a .js or .mjs spec a JSDoc `{import('./x.js').T}` is the only
    // way to name a type, and a commented-out import is no import: neither
    // loads the helper.
    it('accepts a read edge for a helper a spec names only in a comment', () => {
      const files = {
        'GpsPlusSlamJs_P/playwright-tests/a.spec.mjs':
          "/** @type {import('../src/helper.js').Dir} */\nconst x = /** @type {import('../src/helper.js').Dir} */ (y);\n// import { dir } from '../src/helper.js';\n" +
          "const k = MAP[/** @type {import('../src/helper.js').K} */ (key)];\nconst t = `${/** @type {import('../src/helper.js').T} */ (v)}`;\n",
        'GpsPlusSlamJs_P/src/helper.ts': HELPER,
      };
      expect(fixture(files, READ_EDGE)).toEqual([]);
    });

    // Why: comment stripping must not eat code: a glob string holds `/*`, and
    // a URL string holds `//`.
    it('still follows an import after a glob string and on a line with a URL', () => {
      const glob = {
        'GpsPlusSlamJs_P/playwright-tests/a.spec.ts':
          "const g = 'src/**/*.ts';\nimport { dir } from '../src/helper.js'; /* end */\n",
        'GpsPlusSlamJs_P/src/helper.ts': HELPER,
      };
      expect(fixture(glob, READ_EDGE)).toEqual(['GpsPlusSlamJs_P/src/helper.ts reads ../GpsPlusSlamJs_Q']);
      const url = {
        'GpsPlusSlamJs_P/playwright-tests/a.spec.ts':
          "const u = 'https://x.test'; const m = import('../src/helper.js');\n",
        'GpsPlusSlamJs_P/src/helper.ts': HELPER,
      };
      expect(fixture(url, READ_EDGE)).toEqual(['GpsPlusSlamJs_P/src/helper.ts reads ../GpsPlusSlamJs_Q']);
    });

    // Why: an import that resolves to no file ends the walk, so a read below
    // it would take a read edge.
    it.each([
      ["'../src/helper'", 'helper.mts'],
      ["'../src/helper'", 'helper.cts'],
      ["'../src/helper.cjs'", 'helper.cts'],
    ])('resolves %s to %s', (spec, name) => {
      const files = {
        'GpsPlusSlamJs_P/playwright-tests/a.spec.ts': `import { dir } from ${spec};\n`,
        [`GpsPlusSlamJs_P/src/${name}`]: HELPER,
      };
      expect(fixture(files, READ_EDGE)).toEqual([`GpsPlusSlamJs_P/src/${name} reads ../GpsPlusSlamJs_Q`]);
    });

    // Why: vitest collects a `src/**/*.spec.ts` as a unit test, so a read
    // edge covers it; counting it as a Playwright file would refuse an edge
    // that is right.
    it('accepts a read edge for a vitest spec under src/', () => {
      expect(fixture({ 'GpsPlusSlamJs_P/src/a.spec.ts': HELPER }, READ_EDGE)).toEqual([]);
    });

    // Why: Playwright starts a package's dev server through its Vite config,
    // so a dev-server module that config imports runs in the browser stages
    // although no spec imports it.
    it('rejects a read edge for a dev-server module the Vite config of a package with a Playwright config imports', () => {
      const files = {
        'GpsPlusSlamJs_P/playwright-tests/playwright.config.js': 'export default {};\n',
        'GpsPlusSlamJs_P/vite.config.ts': "import { route } from './src/dev-server/route.js';\n",
        'GpsPlusSlamJs_P/src/dev-server/route.ts': HELPER,
      };
      expect(fixture(files, READ_EDGE)).toEqual(['GpsPlusSlamJs_P/src/dev-server/route.ts reads ../GpsPlusSlamJs_Q']);
    });

    // Why: a Vite config that no Playwright run starts serves no browser
    // stage, so seeding every Vite config would refuse read edges that are
    // right (another package's Playwright config does not count).
    it('accepts the same Vite config in a package with no Playwright config', () => {
      const files = {
        'GpsPlusSlamJs_P/vite.config.ts': "import { route } from './src/dev-server/route.js';\n",
        'GpsPlusSlamJs_P/src/dev-server/route.ts': HELPER,
        'GpsPlusSlamJs_R/playwright-tests/playwright.config.js': 'export default {};\n',
      };
      expect(fixture(files, READ_EDGE)).toEqual([]);
    });

    it('rejects a read through no edge at all', () => {
      expect(fixture({ 'GpsPlusSlamJs_P/src/a.test.ts': HELPER }, {})).toEqual([
        'GpsPlusSlamJs_P/src/a.test.ts reads ../GpsPlusSlamJs_Q',
      ]);
    });
  });

  const known = new Set(packages.map((p) => p.dir));
  const dirOfName = new Map(packages.map((p) => [p.name, p.dir]));
  const browser = browserFiles(
    packages.flatMap((p) => trackedFiles(`${p.dir}/*`)),
    readTracked
  );

  // Why: every case above runs the walk on made-up files, so a walk that
  // stopped following imports on the real tree (a resolver that no longer
  // finds a `.ts` file named `.ts`, a seed list gone empty) would pass them
  // all while checking every real helper as a unit-test read. The globe's
  // atmosphere frame is a leaf module that the atmosphere smoke spec imports
  // across packages for the constants it measures against, so it stays in
  // the walk as long as that spec checks the documented range; the Tour
  // Viewer's dev-server route is what its Vite config mounts for the e2e.
  it('reaches files on the real tree that only a relative import loads in the browser stages', () => {
    for (const file of [
      'GpsPlusSlamJs_Globe/src/globe-atmosphere-frame.ts',
      'GpsPlusSlamJs_TourViewer/src/dev-server/globe-assets-route.ts',
    ]) {
      expect(isPlaywright(file), file).toBe(false);
      expect(browser.has(file), file).toBe(true);
    }
  });

  // Why: isPlaywright trusts a naming convention for the specs outside
  // playwright-tests/, so a spec a Playwright config collects under another
  // name would read as a unit test and take a read edge, unseen. Every such
  // spec on the real tree must be a fast or smoke spec, or sit under src/
  // where vitest collects it.
  it('finds a spec outside playwright-tests/ and src/ that is no fast or smoke spec', () => {
    expect(
      specsOutsideConvention([
        'GpsPlusSlamJs_DesignSystem/labs/globe/globe-x.spec.mjs',
        'GpsPlusSlamJs_DesignSystem/3d/pages.fast.spec.mjs',
        'GpsPlusSlamJs_Osm/src/a.spec.ts',
        'GpsPlusSlamJs_P/playwright-tests/a.spec.js',
      ])
    ).toEqual(['GpsPlusSlamJs_DesignSystem/labs/globe/globe-x.spec.mjs']);
  });

  // Why: the fixture above shows the check can fail; this runs it on every
  // package's tracked files, where a spec named another way would otherwise
  // take a read edge unseen. The count keeps an empty listing from passing.
  it('names every spec in every package so isPlaywright sees it', () => {
    const files = packages.flatMap((p) => trackedFiles(`${p.dir}/*`));
    expect(files.filter((f) => /\.(?:fast|smoke)\.spec\./.test(f)).length).toBeGreaterThan(0);
    expect(specsOutsideConvention(files)).toEqual([]);
  });

  // Why: isPlaywright and the check above both exempt src/, which is right
  // only while no Playwright config collects from there. A config in
  // playwright-tests/ with `testDir: "."` collects inside that folder; any
  // other config must name its specs in `testMatch`, none under src/.
  describe('no Playwright config collects from src/', () => {
    const GOOD = {
      'GpsPlusSlamJs_P/playwright-tests/playwright.config.js': 'export default defineConfig({\n  testDir: ".",\n});\n',
      'GpsPlusSlamJs_R/3d/playwright.config.mjs':
        'const FAST = ["3d/*.fast.spec.mjs"];\nexport default defineConfig({\n  testDir: "..",\n  testMatch: FAST,\n});\n',
    };
    /** @param {Record<string, string>} files */
    const configs = (files) => Object.entries(files).map(([path, text]) => ({ path, text }));

    it('accepts a config in playwright-tests/ and one whose testMatch stays out of src/', () => {
      expect(srcReachingConfigs(configs(GOOD))).toEqual([]);
    });

    it.each([
      ['a playwright-tests/ config with another testDir', 'GpsPlusSlamJs_P/playwright-tests/playwright.config.js', 'export default { testDir: "../src" };\n'],
      ['a config outside playwright-tests/ that collects from src/', 'GpsPlusSlamJs_R/3d/playwright.config.mjs', 'export default { testDir: "..", testMatch: ["src/*.smoke.spec.mjs"] };\n'],
      ['a config outside playwright-tests/ without testMatch', 'GpsPlusSlamJs_R/3d/playwright.config.mjs', 'export default { testDir: ".." };\n'],
      [
        'a playwright-tests/ config whose project moves testDir',
        'GpsPlusSlamJs_P/playwright-tests/playwright.config.js',
        'export default { testDir: ".", projects: [{ testDir: "../src" }] };\n',
      ],
      [
        'a config outside playwright-tests/ whose glob matches any spec',
        'GpsPlusSlamJs_R/3d/playwright.config.mjs',
        'export default { testDir: "..", testMatch: ["**/*.spec.ts"] };\n',
      ],
    ])('flags %s', (_name, path, text) => {
      expect(srcReachingConfigs(configs({ ...GOOD, [path]: text })).map((line) => line.split(':')[0])).toEqual([path]);
    });

    // Why: a glob through `**` or a `*` folder (`labs/*/`) can still match a
    // folder named src, so the configs alone do not keep src/ out; with no
    // fast or smoke spec under src/, those globs find nothing there.
    it('flags a fast or smoke spec under src/', () => {
      const files = ['GpsPlusSlamJs_R/src/a.smoke.spec.mjs', 'GpsPlusSlamJs_R/labs/globe/b.smoke.spec.mjs', 'GpsPlusSlamJs_P/src/c.spec.ts'];
      expect(playwrightNamesUnderSrc(files)).toEqual(['GpsPlusSlamJs_R/src/a.smoke.spec.mjs']);
    });

    it('holds on the real tree', () => {
      const files = packages.flatMap((p) => trackedFiles(`${p.dir}/*`));
      const found = files
        .filter((f) => CODE.test(f) && PLAYWRIGHT_CONFIG.test(f))
        .map((path) => ({ path, text: readTracked(path) }));
      expect(found.length).toBeGreaterThan(0);
      expect(srcReachingConfigs(found)).toEqual([]);
      expect(playwrightNamesUnderSrc(files)).toEqual([]);
    });
  });

  it.each(packages.map((p) => [p.dir, p]))('%s', (_dir, pkg) => {
    const found = unlinkedReads({
      pkg,
      files: trackedFiles(`${pkg.dir}/*`),
      read: readTracked,
      browser,
      known,
      depDirs: new Set(pkg.deps.map((name) => dirOfName.get(name)).filter(Boolean)),
      servedBy: CI_SERVED_BY,
      readBy: CI_READ_BY,
    });
    expect(found).toEqual([]);
  });
});

/**
 * The readers (CI_READ_BY) whose root stage would run browser stages too: a
 * read edge runs the reader's root stage for its unit tests, so that stage
 * must sit only in matrix entries that skip browser stages.
 *
 * @param {Readonly<Record<string, readonly string[]>>} readBy
 * @param {Readonly<Record<string, string>>} stages - package dir -> root stage
 * @param {readonly import('../../scripts/ci/jobs.mjs').CiJob[]} jobs
 * @returns {string[]} reader dirs, sorted
 */
function readersWithBrowserStages(readBy, stages, jobs) {
  const readers = [...new Set(Object.values(readBy).flat())].sort();
  return readers.filter((reader) => {
    const holders = jobs.filter((e) => !e.dir && scriptList(e).includes(stages[reader]));
    return holders.length === 0 || holders.some((e) => e.skip_browser !== '1');
  });
}

// Why: a read edge stands for a unit-test read only. Were the reader's stage
// in an entry that runs browser stages, every change to the read package
// would run the reader's browser specs as well, and the selection would cost
// what a dependency costs while promising less. Only an entry marked
// `skip_browser` counts: one that merely installs no browsers would run the
// browser stage of a package it holds the day that package gains one. Since
// ci-jobs.test.js lets only a laned package's gate skip browser stages, a
// reader is a laned package today; a reader of another kind needs its gate
// moved to an entry of its own that skips them, and the "skips browser
// stages in no other job" check of ci-jobs.test.js must admit that entry too.
describe("a reader's root stage skips browser stages", () => {
  it('holds for every read edge', () => {
    expect(Object.keys(CI_READ_BY).length).toBeGreaterThan(0);
    expect(readersWithBrowserStages(CI_READ_BY, stageOf, CI_JOBS)).toEqual([]);
  });

  // Why: the plant takes whichever reader the map names today, so the case
  // keeps testing the real matrix when a package stops or starts reading.
  it('flags a reader whose entry stops skipping browser stages', () => {
    const reader = Object.values(CI_READ_BY).flat()[0];
    expect(reader, 'CI_READ_BY names no reader to plant on').toBeDefined();
    const stage = stageOf[reader];
    expect(stage, `${reader} has no root stage`).toBeDefined();
    const planted = CI_JOBS.map((e) => (scriptList(e).includes(stage) ? { ...e, skip_browser: undefined } : e));
    expect(readersWithBrowserStages(CI_READ_BY, stageOf, planted)).toContain(reader);
  });

  it('flags a reader whose stage shares an entry with browser stages, and one with no stage in the matrix', () => {
    const jobs = [
      { job: 'unit', scripts: 'test:a', skip_browser: '1', timeout: 30 },
      { job: 'browser', scripts: 'test:b test:c', browsers: true, timeout: 30 },
      { job: 'plain', scripts: 'test:d', timeout: 30 },
      { job: 'lane', dir: 'D', scripts: 'test:e2e', lane: 'x', browsers: true, timeout: 30 },
    ];
    const stages = { A: 'test:a', B: 'test:b', D: 'test:d', E: 'test:e' };
    const readBy = { C: ['A', 'B', 'D', 'E'] };
    expect(readersWithBrowserStages(readBy, stages, jobs)).toEqual(['B', 'D', 'E']);
  });
});

describe('a change to CI itself runs everything', () => {
  // An action a workflow uses changes the run as much as the workflow does.
  it('sends every workflow, every local action and every path under scripts/ to the whole set', () => {
    for (const p of [
      '.github/workflows/ci.yml',
      '.github/workflows/new.yml',
      '.github/actions/setup/action.yml',
      'scripts/ci/jobs.mjs',
      'scripts/a/b/c.md',
      'scripts/x.mjs',
    ]) {
      expect(ciForcesWholeSet(p), p).toBe(true);
      expect(run([p]).mode, p).toBe('all');
    }
    for (const p of ['.github/claude-review-guidelines.md', 'tests/repo-config/x.test.js', 'GpsPlusSlamJs_Osm/scripts/x.mjs']) {
      expect(ciForcesWholeSet(p), p).toBe(false);
    }
  });
});

describe('no job is unreachable', () => {
  it('runs every job and script of the matrix for some single package change', () => {
    const reached = new Set();
    for (const pkg of packages) {
      for (const job of run([`${pkg.dir}/src/x.ts`]).jobs) {
        for (const script of job.scripts) reached.add(`${job.job}:${script}`);
      }
    }
    const all = [
      'deadcode:check:deadcode',
      ...CI_JOBS.flatMap((e) => scriptList(e).map((s) => `${e.job}:${s}`)),
    ];
    expect([...reached].sort()).toEqual(all.sort());
  });
});
