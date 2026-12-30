// Repo-meta test: every page of the site that visitors use reports its errors,
// and so does every worker such a page starts.
//
// Why this test matters: a page without reports looks like one without errors.
// A new page or a new worker is written without a thought of it, and nothing
// else ever says that its faults are never heard of. So each page the site
// build makes either starts the reports first or stands below with a reason.
//
// Coverage limit: this reads sources. That a start runs before all other code
// of a built page is held by the apps' bundle tests.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';

import { describe, expect, it } from 'vitest';

import { readTracked, repoRoot, trackedFiles } from './tracked-tree.js';

const read = (path) => readFileSync(join(repoRoot, path), 'utf8');

const TEST_PAGE = 'a test page no app links to: whoever opens it sees the error';

/** Built pages that need not report, each with the reason. */
const SILENT_PAGES = {
  'GpsPlusSlamJs_Landing/legal/index.html': 'text and the switch itself',
  'GpsPlusSlamJs_TourViewer/legal.html': 'only leads to the page above',
  'GpsPlusSlamJs_TourViewer/splat/old/index.html': 'the older maker, kept to compare with',
  'GpsPlusSlamJs_TourViewer/character-try-out.html': 'a test page; its module starts reports',
  ...Object.fromEntries(
    [
      'RecorderApp/ar-hittest-test',
      'RecorderApp/alignment-timing',
      'RecorderApp/ar-anchors-check',
      'RecorderApp/experimental-burst-photo-lab',
      'RecorderApp/zip-write-check',
      'OsmDemo/gallery',
      'TourViewer/check',
      'TourViewer/item-lab',
      'TourViewer/feature-match-check',
      'TourViewer/splat-scene-check',
      'TourViewer/splat-view-check',
      'TourViewer/theater-puppet',
      'TourViewer/theater-skeleton',
      'TourViewer/soft-cut',
      'TourViewer/two-phones-check',
      'TourViewer/voice-in-place',
      'TourViewer/ar-gestures',
      'TourViewer/asset-optimizer-check',
    ].map((page) => [`GpsPlusSlamJs_${page}.html`, TEST_PAGE]),
  ),
};

/** The one page that starts its reports after it has loaded, to load fast. */
const LATE_PAGE = 'GpsPlusSlamJs_Landing/index.html';

/** Files that start a worker which reports nothing, each with the reason. */
const SILENT_WORKERS = {
  'GpsPlusSlamJs_TourViewer/src/checks/feature-match/feature-match-check.ts': TEST_PAGE,
  'GpsPlusSlamJs_TourViewer/src/checks/feature-match/worker-spike.ts': TEST_PAGE,
  'GpsPlusSlamJs_TourViewer/src/splat-trainer/trainer-worker-spawn.ts':
    'the trainer of the older maker, whose page is silent too',
};

/** The folders of the packages the site build runs `vite build` for. */
function deployedFolders() {
  const names = Array.from(
    read('scripts/build-site.mjs').matchAll(
      /'--filter',\s*'([\w-]+)',\s*'exec',\s*'vite',\s*'build'/g,
    ),
    ([, name]) => name,
  );
  return readdirSync(repoRoot).filter((folder) => {
    const manifest = join(repoRoot, folder, 'package.json');
    return (
      folder.startsWith('GpsPlusSlamJs_') &&
      existsSync(manifest) &&
      names.includes(JSON.parse(readFileSync(manifest, 'utf8')).name)
    );
  });
}

/** Every page those builds make: `index.html` and each their configs name. */
function builtPages() {
  return deployedFolders().flatMap((folder) => {
    const config = ['vite.config.ts', 'config/vite.config.ts'].find((path) =>
      existsSync(join(repoRoot, folder, path)),
    );
    const named = Array.from(
      read(`${folder}/${config}`)
        .replace(/^\s*\/\/.*$|\/\*[\s\S]*?\*\//gm, '')
        .matchAll(/["']([\w./-]+\.html)["']/g),
      ([, page]) => posix.normalize(page.replace(/^(?:\.\.\/)+/, '')),
    );
    return [...new Set(['index.html', ...named])].map((page) => `${folder}/${page}`);
  });
}

/** The page's one module: the file to resolve its imports from, its code. */
function entryOf(page) {
  const html = read(page);
  const src = html.match(/<script\s+type="module"\s+src="([^"]+)"/)?.[1];
  if (src === undefined) {
    const inline = html.match(/<script\s+type="module">([\s\S]*?)<\/script>/)?.[1];
    return { entry: page, code: inline ?? '' };
  }
  const entry = src.startsWith('/')
    ? `${page.split('/')[0]}${src}`
    : posix.join(posix.dirname(page), src);
  return { entry, code: read(entry) };
}

/** The path of the module `spec` that `file` imports. */
const beside = (file, spec) =>
  posix.join(posix.dirname(file), spec.replace(/(?:\.[jt]s)?$/, '.ts'));

/** The file with the page's start, or what is wrong. */
function startOf(page) {
  const { entry, code } = entryOf(page);
  const spec =
    page === LATE_PAGE
      ? code.match(/\bimport\(["'](\.[^"']*monitor-start[^"']*)["']\)/)?.[1]
      : code.match(/^\s*import\s[^;]*?["']([^"']+)["'];/m)?.[1];
  if (!spec?.includes('monitor-start')) return `${entry} does not import its monitor-start first`;
  return beside(entry, spec);
}

const visitorPages = builtPages().filter((page) => !(page in SILENT_PAGES));

describe('the pages visitors use', () => {
  it('finds the pages the site builds', () => {
    // Why: a changed config or script that matches nothing must fail here.
    expect(visitorPages.length).toBeGreaterThanOrEqual(14);
    expect(visitorPages).toEqual(
      expect.arrayContaining([LATE_PAGE, 'GpsPlusSlamJs_TourViewer/splat/view/index.html']),
    );
    for (const page of builtPages()) expect(existsSync(join(repoRoot, page)), page).toBe(true);
  });

  it.each(visitorPages)('%s starts its error reports', (page) => {
    const start = startOf(page);
    expect(start).toMatch(/monitor-start\.ts$/);
    expect(read(start)).toMatch(/\bstartMonitor\(\{\s*app: ["'][\w-]+["']/);
  });

  it('each under a name of its own', () => {
    // Why: two pages of one name cannot be told apart in a report.
    const names = visitorPages.map(
      (page) => read(startOf(page)).match(/\bapp: ["']([\w-]+)["']/)?.[1],
    );
    expect(new Set(names).size).toBe(names.length);
  });

  it('lists no exception that is gone or reports after all', () => {
    // Why: a stale exception would let a page of that name pass unseen.
    const built = builtPages();
    for (const page of Object.keys(SILENT_PAGES)) {
      expect(built, page).toContain(page);
      expect(startOf(page), page).not.toMatch(/monitor-start\.ts$/);
    }
  });

  it.each(visitorPages)('%s has the switch or leads to it', (page) => {
    // Why: the switch is the visitor's way to object.
    expect(read(page)).toMatch(/\bdata-report-switch\b|href="\/legal\/#privacy-reports"/);
  });
});

/** Every `new Worker(` of the deployed apps: its file and the code around. */
const startedWorkers = trackedFiles(...deployedFolders().map((folder) => `${folder}/src/**/*.ts`))
  .filter((file) => !/\.(?:test|spec)\.ts$|\/test-support\/|\/prototypes\//.test(file))
  .flatMap((file) => {
    const code = readTracked(file).replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
    return Array.from(code.matchAll(/\bnew Worker\(/g), ({ index }) => ({
      file,
      before: code.slice(0, index),
      call: code.slice(index, index + 300),
    }));
  });

describe('the workers those pages start', () => {
  it('finds them', () => {
    expect(startedWorkers.length).toBeGreaterThanOrEqual(15);
    const files = startedWorkers.map(({ file }) => file);
    for (const file of Object.keys(SILENT_WORKERS)) expect(files).toContain(file);
  });

  it.each(startedWorkers.filter(({ file }) => !(file in SILENT_WORKERS)))(
    '$file starts one whose errors are reported',
    ({ file, before, call }) => {
      const reportsItself = /^[^;]*?\bname: workerReportName\(\)/.test(call);
      if (reportsItself) return;
      expect(before, 'wrap it: reportWorkerErrors(new Worker(...))').toMatch(
        /\breportWorkerErrors\(\s*$/,
      );
      const spec = call.match(/^new Worker\(\s*new URL\(\s*["']([^"']+)["']/)?.[1];
      expect(spec, 'the worker is named in place').toBeDefined();
      const worker = posix.join(dirname(file), spec);
      // Else the page waits for errors nobody hands over.
      expect(read(worker), worker).toMatch(/^forwardWorkerErrors\(\);$/m);
    },
  );
});
