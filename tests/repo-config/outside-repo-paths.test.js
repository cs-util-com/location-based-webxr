// Repo-meta test: no line of the tree spells out a path a reader of this
// repository cannot open.
//
// Why this test matters: comments, sidecars, test titles and docs here were
// written next to a private repository, and they pointed into it: its docs
// and investigation folders, the core library's own folder, a sibling
// checkout reached with `../`, or a path on one developer's machine. A reader
// of this repository can open none of them, and every new comment copies its
// neighbour, so without a guard the count only grows. The kinds, the
// exemptions and how to fix a hit are in `outside-repo-paths.js.md`; this file
// builds every path from parts, so it carries no hit of its own.

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  formatHits,
  isExempt,
  listFiles,
  outsidePathKinds,
  packageFolders,
  scanTree,
} from './outside-repo-paths.js';
import { readTracked, repoRoot } from './tracked-tree.js';

// Paths from parts, so these lines are not hits themselves. Every name after
// the prefix is made up.
const PRE = ['GpsPlus', 'SlamJs'].join('');
const PRIVATE = ['gps', 'plus', 'slam'].join('-');
const DRIVE = ['C', ':/'].join('');
const PACKAGES = new Set([`${PRE}_Osm`, `${PRE}_TourViewer`]);
const kinds = (text, file = 'pkg/src/a.ts') => outsidePathKinds(text, file, PACKAGES);

describe('outsidePathKinds', () => {
  // Why: each kind must fire on the shapes the tree held before the sweep.
  it.each([
    [` * see \`${PRE}_Docs/docs/2099-01-01-x-plan.md\``, 'outside folder'],
    [`// ${PRE}_Investigation reads the zips`, 'outside folder'],
    [`- \`${PRE}/src/state/x.ts\``, 'library folder'],
    [`a ${PRIVATE}/${PRE}/scripts/x.mjs copy`, 'library folder'],
    [`run \`cd ../${PRIVATE} && pnpm test\``, 'private repository'],
    [`[issue](https://github.com/cs-util-com/${PRIVATE}/issues/1)`, 'private repository'],
    [`a recording in \`../${PRIVATE}/TestDataJs-Other/x.zip\``, 'private repository'],
    [`the fixture \`${PRIVATE}/TestDataJs/2099-01-01.zip\``, 'private repository'],
    [`cd ${DRIVE}gps\\location-based-webxr`, 'machine path'],
    [`GLOBE_SHOTS_DIR=${DRIVE}gps/shots/before`, 'machine path'],
  ])('%s is a hit of kind %s', (line, kind) => {
    expect(kinds(line)).toContain(kind);
  });

  // Why: the near misses on main must stay out, or the guard is noise.
  it.each([
    [`the ${PRE}_Osm package and ${PRE}_TourViewer/src/x.ts`],
    [`the core library ${PRE} and its npm name ${PRIVATE}-js`],
    [`node_modules/${PRIVATE}-js/dist/index.js`],
    [`the app's OPFS folder \`${PRIVATE}/sessions/\``],
    [`const LOCK_PREFIX = "${PRIVATE}/tour-viewer/";`],
    [`the gate slot \`${DRIVE.replace('/', '\\')}gps\\.e2e-slots\\gate\``],
    [`a texture at \`${DRIVE}Users/artist/tex/wood.png\``],
    [`[the package](../src/index.ts)`],
    [`\`"extends": "../../../tsconfig.json"\` from a package root`],
  ])('%s is not a hit', (line) => {
    expect(kinds(line)).toEqual([]);
  });

  // Why: a link target is relative to the file's folder, so the same link is
  // fine one level down and leaves the repository at the root.
  it('counts a climbing link target against the file depth', () => {
    const link = `[x](../${PRE}_Osm/README.md)`;
    expect(kinds(link, 'docs/a.md')).toEqual([]);
    expect(kinds(link, 'a.md')).toEqual(['climbs out of the repository']);
  });

  // Why: each kind is reported once per line, so the message stays short.
  it('names each kind once per line', () => {
    expect(kinds(`${PRE}_Docs/a.md and ${PRE}_Atlas/b.md`)).toEqual(['outside folder']);
  });
});

describe('isExempt', () => {
  // Why: the exemptions are narrow; each must cover only its own case.
  it('exempts recorded tool output for every kind', () => {
    expect(isExempt('scripts/x/__test-fixtures__/run.json', 'outside folder')).toBe(true);
    expect(isExempt('pkg/docs/perf-baselines/bench-results.json', 'machine path')).toBe(true);
  });

  // Why: a test's prose is read like any comment, so only the named fixture
  // files may hold these paths, and only for their own kind.
  it('exempts the named fixture tests only, each for its own kind', () => {
    expect(isExempt('scripts/e2e/dev-server-freshness.test.mjs', 'machine path')).toBe(true);
    expect(isExempt('scripts/test-timing/machine-slot.queue.test.mjs', 'machine path')).toBe(true);
    expect(isExempt('scripts/test-timing/wait-gate.test.mjs', 'machine path')).toBe(true);
    expect(isExempt('scripts/test-timing/machine-slot.queue.test.mjs', 'private repository')).toBe(false);
    const recordings = `${PRE}_TourViewer/src/qr-hold-replay.recordings.test.ts`;
    expect(isExempt(recordings, 'private repository')).toBe(true);
    expect(isExempt(recordings, 'machine path')).toBe(false);
    expect(isExempt(`${PRE}_TourViewer/src/new.recordings.test.ts`, 'private repository')).toBe(false);
    expect(isExempt('pkg/src/a.test.ts', 'machine path')).toBe(false);
    expect(isExempt('pkg/labs/a.spec.mjs', 'private repository')).toBe(false);
    expect(isExempt('pkg/src/a.test.ts', 'outside folder')).toBe(false);
  });

  it('exempts the sibling-checkout tooling for the private repository only', () => {
    expect(isExempt('.pnpmfile.cjs', 'private repository')).toBe(true);
    expect(isExempt('.githooks/pre-commit', 'private repository')).toBe(true);
    expect(isExempt('.githooks/pre-commit', 'outside folder')).toBe(false);
    // The lockfile records the setup file's checksum, so its one pointer stays.
    expect(isExempt('.pnpmfile.cjs', 'outside folder')).toBe(true);
    expect(isExempt('.pnpmfile.cjs', 'machine path')).toBe(false);
    expect(isExempt('.githooks/pre-commit', 'library folder')).toBe(false);
  });

  it('exempts the made-up folder names of the peer-folder test only', () => {
    expect(isExempt('tests/repo-config/ci-affected.test.js', 'outside folder')).toBe(true);
    expect(isExempt('tests/repo-config/other.test.js', 'outside folder')).toBe(false);
  });
});

describe('packageFolders', () => {
  // Why: the allowed names come from the tree, so a new package needs no edit here.
  it('lists the prefixed root folders and nothing else', () => {
    const files = [`${PRE}_Osm/a.ts`, `${PRE}_Osm/b.ts`, `docs/${PRE}_X/a.md`, `${PRE}_Y.md`];
    expect([...packageFolders(files)]).toEqual([`${PRE}_Osm`]);
  });
});

describe('scanTree', () => {
  // Why: a NEW file is read before it is staged, and the failure names the
  // file, the line and the kind. Proven on a throwaway repository, so the
  // real tree is never written to.
  it('finds a planted line in an untracked file and formats it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'outside-repo-paths-'));
    try {
      execFileSync('git', ['init', '-q'], { cwd: dir });
      mkdirSync(join(dir, `${PRE}_Osm`));
      writeFileSync(join(dir, `${PRE}_Osm`, 'a.ts'), `// fine\n// see ${PRE}_Docs/docs/x.md\n`);
      writeFileSync(join(dir, '.gitignore'), 'ignored.md\n');
      writeFileSync(join(dir, 'ignored.md'), `see ${PRE}_Docs/docs/x.md\n`);

      const hits = scanTree(listFiles(dir), dir);
      expect(formatHits(hits)).toBe(`${PRE}_Osm/a.ts:2  outside folder`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // Why: git lists an untracked nested repository (an agent worktree, a
  // scratch clone) as one folder entry. Reading it as a file threw and took
  // the whole repo-config gate down for anyone gating in that checkout.
  it('skips an untracked nested repository instead of crashing', () => {
    const dir = mkdtempSync(join(tmpdir(), 'outside-repo-paths-'));
    try {
      execFileSync('git', ['init', '-q'], { cwd: dir });
      mkdirSync(join(dir, 'inner'));
      execFileSync('git', ['init', '-q'], { cwd: join(dir, 'inner') });
      writeFileSync(join(dir, 'inner', 'a.md'), `see ${PRE}_Docs/docs/x.md\n`);
      writeFileSync(join(dir, 'b.md'), 'fine\n');

      const files = listFiles(dir);
      expect(files).toContain('inner/');
      expect(scanTree(files, dir)).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('the tree', () => {
  /** @type {ReturnType<typeof scanTree>} */
  let hits;
  /** @type {Set<string>} */
  let packages;
  // Reads every text file of the tree: seconds on a quiet machine, so the
  // default hook timeout is too tight for one under gate load.
  beforeAll(() => {
    const files = listFiles(repoRoot);
    packages = packageFolders(files);
    hits = scanTree(files, repoRoot, readTracked);
  }, 30_000);

  it('spells out no path into another repository or onto a machine', () => {
    // A hit names the file, the line and the kind: keep the fact the line
    // states in plain words and drop the path (`outside-repo-paths.js.md`).
    expect(formatHits(hits)).toBe('');
  });

  // Why: the setup file is exempt for outside folder only because the
  // lockfile records its checksum, so its one pointer cannot be edited away.
  // The exemption is per file, not per line: a second pointer added there,
  // even on the same line, must still fail, so this counts folder names.
  it('lets the setup file keep exactly one pointer at an outside folder', () => {
    const folder = new RegExp(`\\b${PRE}_[A-Za-z0-9]+`, 'g');
    const pointers = [...readTracked('.pnpmfile.cjs').matchAll(folder)]
      .map(([name]) => name)
      .filter((name) => !packages.has(name));
    expect(pointers).toHaveLength(1);
  });
});
