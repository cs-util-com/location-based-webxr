// Repo-meta test: the site-wide legal notice and privacy page
// (GpsPlusSlamJs_Landing/legal/index.html, served at /legal/).
//
// Why this test matters: the page exists for people to find it and to tell
// them the truth, and each of the ways it can fail is silent:
// - its visible text can change without anyone checking that it is still
//   true. The pin below makes any change to the visible text fail here until
//   THIS FILE is edited to match, so every change is a deliberate one;
// - the page shows no "Last updated" date: a date written by hand is easily
//   left behind by a change, and one set at build time would claim a change
//   on every deploy, so the page states none and nothing brings one back;
// - an app added to the site build without a link to the page leaves its
//   visitors with no way to reach it;
// - the site build must emit the page and let every app link it by its
//   root-absolute path, which its own base-path guard would otherwise refuse;
// - the page names the data region of the Recorder's error service; moving
//   the service to another region without changing the text would make the
//   page wrong.
//
// Coverage limits: these are source-shape checks. Whether the built page
// renders is the Landing app's e2e (playwright-tests/legal.spec.js); whether
// the text is TRUE of the code is a reading job, listed in the page's
// sidecar (legal/index.html.md), which a hash cannot do.

import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join } from 'node:path';
import { describe, it, expect } from 'vitest';

import { trackedFiles } from './tracked-tree.js';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => readFileSync(join(repoRoot, rel), 'utf-8');

const PAGE_PATH = 'GpsPlusSlamJs_Landing/legal/index.html';
const PAGE = read(PAGE_PATH);

/**
 * The page's text as a reader sees it: what is inside <main>, without
 * comments, style or tags, entities decoded, whitespace collapsed.
 * Markup and style changes therefore do not trip the hash; a word does.
 */
function visibleText(html) {
  const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'));
  return main
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * The pinned hash of the visible text. When the text changes, check that it
 * is still true of the code, then paste the new hash the failure prints.
 */
const PINNED_SHA256 = '0363e5a62f0392888ae17fe8a989e7c1278ae7ff0b8a06d1ab2ac724a3b44f41';

describe('the legal page text', () => {
  it('has the pinned visible text', () => {
    const hash = createHash('sha256').update(visibleText(PAGE)).digest('hex');
    expect(
      hash,
      `${PAGE_PATH} text changed: check it is still true of the code, then ` +
        `set PINNED_SHA256 in this file to ${hash}`
    ).toBe(PINNED_SHA256);
  });

  it('shows no "Last updated" date', () => {
    // A hand-written date is easily left behind by a change and then tells
    // the reader something false; the page states none.
    expect(visibleText(PAGE)).not.toMatch(/last updated|\b\d{4}-\d{2}-\d{2}\b/i);
    expect(PAGE).not.toContain('data-testid="last-updated"');
  });

  it('does not make the reader responsible for checking it for changes', () => {
    // Such a clause moves no duty and is called unfair by the guidance on
    // transparency; the page promises the order of events instead.
    expect(visibleText(PAGE)).not.toMatch(/responsible for checking|check this page (regularly|for changes)/i);
    expect(visibleText(PAGE)).toMatch(/We change this page before we change/);
  });

  it('names the survey point service the Recorder asks, and what it learns', () => {
    // Why: with ?surveyPoints=1 the Recorder tells a state's server roughly
    // where the user is. The page must name each such service, so the host is
    // read from the source: a second one fails here until the page has it.
    const source = read('GpsPlusSlamJs_RecorderApp/src/survey-points/alkis-wfs-source.ts');
    const hosts = [...source.matchAll(/https:\/\/([\w.-]+)\//g)].map((m) => m[1]);
    expect(hosts).toEqual(['www.wfs.nrw.de']);
    const text = visibleText(PAGE);
    expect(text).toContain('your location leaves your device in four ways only');
    expect(text).toContain('only when its link turns survey points on');
    const recorder = text.slice(text.indexOf('Recorder (/recorder/)'), text.indexOf('Anchor starter (/starter/)'));
    for (const host of hosts) expect(recorder).toContain(host);
    expect(recorder).toMatch(/your IP address, the address of this website and the box/);
  });

  it('names every weather service the map demo can ask, and what stays on the device', () => {
    // Why: with ?weather=live the demo tells a weather service roughly where
    // the scene is. The hosts are read from the framework's services, so a
    // further one fails here until the page has it.
    const dir = 'GpsPlusSlamJs_AppFramework/src/weather';
    const hosts = readdirSync(join(repoRoot, dir))
      .filter((name) => name.endsWith('.ts') && !name.includes('test'))
      .flatMap((name) => [...read(`${dir}/${name}`).matchAll(/https:\/\/([\w.-]+)/g)].map((m) => m[1]))
      // Links in the credit, opened by a click and never asked by the page.
      .filter((host) => !['brightsky.dev', 'creativecommons.org'].includes(host));
    expect([...new Set(hosts)].sort()).toEqual(['api.brightsky.dev', 'api.met.no']);
    const text = visibleText(PAGE);
    const map = text.slice(text.indexOf('Map demo (/osm/)'), text.indexOf('Developer test pages'));
    for (const host of hosts) expect(map).toContain(host);
    expect(map).toMatch(/keeps the weather of the last 50 rounded positions/);
    expect(read(`${dir}/weather-memory.ts`)).toContain('MAX_PLACES = 50;');
  });

  it('keeps a ready usage-statistics paragraph in a comment, marked not in effect, and out of the visible text', () => {
    // Why: the paragraph (what a statistics tool collects, why, how to
    // object) stays ready but unpublished, in an HTML comment, which the
    // reader never sees and the visible-text hash above ignores. Page views
    // may be counted by the site's host, so the visible text must neither
    // claim there are no usage statistics nor promise to name them before
    // they start.
    const comment = PAGE.match(/<!--\s*NOT IN EFFECT[^]*?-->/)?.[0];
    expect(comment, 'the ready usage-statistics paragraph is missing').toBeDefined();
    expect(comment).toMatch(/publish it only in the commit\s+that adds/i);
    expect(comment).toMatch(/id="privacy-statistics"/);
    expect(comment).toMatch(/it receives/);
    expect(comment).toMatch(/legitimate interest/);
    expect(comment).toMatch(/object/);
    // A comment ends at "-->" (or "--!>") and must not nest "<!--"; keeping
    // every "--" out of its body keeps it unambiguous for any parser.
    const body = comment?.slice(4, -3) ?? '';
    expect(body).not.toContain('--');
    expect(body).not.toContain('<!');
    expect(visibleText(PAGE)).not.toMatch(/counts page views/);
    expect(visibleText(PAGE)).not.toMatch(/usage statistics/i);
  });

  it('keeps both sections and the contact address, and shows no placeholder', () => {
    // Why: the page is live, so any bracketed marker such as "[Operator: ...]"
    // tells every visitor the text is unfinished, and the contact address
    // must be the one on the csutil.com domain the site runs on (cs-util.com
    // is not a domain of this site). The operator's name and postal address
    // are given on request instead of on the page.
    expect(PAGE).toContain('id="notice"');
    expect(PAGE).toContain('id="privacy"');
    const text = visibleText(PAGE);
    expect(text).toContain('support@csutil.com');
    expect(PAGE).not.toContain('cs-util.com');
    expect(PAGE).not.toMatch(/class="placeholder"|data-testid="(operator|retention)-placeholder"/);
    expect(text).not.toMatch(/\[[^\]]*\]/);
    expect(text).toContain("The operator's name and postal address are given on request");
    // The notice gives a contact, not a name, so no sentence may say it names
    // the operator.
    expect(text).toContain('are run by its operator, reachable at:');
    expect(text).toContain('the operator reachable through the legal notice above');
  });

  // Why this matters: the page promises that a picture file a creator adds
  // is stored without its location and other metadata, also when the
  // editor keeps the original. That holds only while the read strips every
  // image before anything stores it, and while the cases the sidecar names
  // as kept originals still exist under those names.
  it('promises an added picture without its metadata, and the editor strips it on the read', () => {
    const files = read('GpsPlusSlamJs_TourViewer/src/editor/tour-files.ts');
    const strip = read('GpsPlusSlamJs_TourViewer/src/editor/picture-metadata.ts');
    const step = read('GpsPlusSlamJs_TourViewer/src/editor/asset-shelf/picture-step.ts');
    const shelf = read('GpsPlusSlamJs_TourViewer/src/editor/asset-shelf/asset-shelf.ts');
    const optimizers = read('GpsPlusSlamJs_TourViewer/src/editor/asset-shelf/asset-optimizers.ts');
    const repack = read('GpsPlusSlamJs_TourViewer/src/editor/model-convert/gltf-repack.ts');
    expect(repack).toMatch(
      /stripPictureMetadata\(fetched\.bytes\);\s*if \(!stripped\.ok\)[\s{]*return leaveOut\(note\.uncheckedPicture\(label\)/
    );
    expect(strip).toContain('export function stripPictureMetadata(');
    expect(files).toMatch(
      /stripPictureMetadata\(data\);\s*if \(!stripped\.ok\) return refused\(UNCHECKED_PICTURE\);\s*data = stripped\.bytes;/
    );
    expect(files).toContain('export const UNCHECKED_PICTURE');
    expect(step).toContain('export const GIF_KEPT');
    expect(step).toContain('it could not be read as a picture');
    expect(step).toContain('this browser cannot write WebP pictures');
    expect(optimizers).toContain('export class OptimizerCrashed');
    for (const word of ['NOT_SMALLER', 'RESULT_TOO_LARGE', 'CHARACTER_KEPT', 'useOriginal(', 'OptimizerCrashed']) {
      expect(shelf).toContain(word);
    }
    const text = visibleText(PAGE);
    for (const phrase of [
      'is stored without where and when it was taken and without its other metadata',
      'also when the editor keeps it as it is',
      'only a note of which way up a photo stands is kept',
      'A picture file the editor cannot read to its end is not added',
      'not data hidden in its pixels',
      'A 3D model file you add is kept as it is',
      'the pictures a .gltf model names beside it go in without their metadata, and one the editor cannot read is left out',
      "A new item is titled with its file's name, which can carry the date a photo was taken",
      'A tour saved, or unsaved changes kept, by an earlier version of the editor can still hold pictures with their metadata',
    ]) {
      expect(text, `the page no longer says "${phrase}"`).toContain(phrase);
    }
    expect(text).not.toContain('keeps whatever it holds');
  });
});

/** Every package the site build runs `vite build` for, by package name. */
function deployedPackageNames() {
  const script = read('scripts/build-site.mjs');
  return [
    ...script.matchAll(/'--filter',\s*'([\w-]+)',\s*'exec',\s*'vite',\s*'build'/g),
  ].map((m) => m[1]);
}

/** Package name -> workspace folder, from every GpsPlusSlamJs_* package.json. */
function packageFolders() {
  const folders = new Map();
  for (const entry of readdirSync(repoRoot, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith('GpsPlusSlamJs_')) continue;
    const manifest = join(repoRoot, entry.name, 'package.json');
    if (!existsSync(manifest)) continue;
    folders.set(JSON.parse(readFileSync(manifest, 'utf-8')).name, entry.name);
  }
  return folders;
}

/**
 * Pages beyond an app's index.html that a visitor lands on directly.
 *
 * Exempt, on purpose: the developer test pages the site also deploys but no
 * app links to - /lookdev/ and every page under it (the design system's
 * look-dev build, including /lookdev/3d/ and the lab pages), and the
 * Recorder's secondary entries /recorder/ar-hittest-test.html and
 * /recorder/alignment-timing.html. The legal page names them in its
 * "Developer test pages" part instead.
 */
const EXTRA_PAGES = [
  'GpsPlusSlamJs_TourViewer/edit.html',
  'GpsPlusSlamJs_TourViewer/splat/index.html',
  'GpsPlusSlamJs_TourViewer/splat/view/index.html',
  'GpsPlusSlamJs_TourViewer/splat/old/index.html',
];

const LINK = /href="\/legal\/(#[\w-]+)?"/;

describe('every app on the site links the legal page', () => {
  const names = deployedPackageNames();
  const folders = packageFolders();

  it('finds the apps the site build deploys', () => {
    // Guard the guard: the landing page and the eight subpath apps today. A
    // change to the script's shape that matches nothing must fail here, not
    // pass on an empty list.
    expect(names.length).toBeGreaterThanOrEqual(9);
    expect(names).toContain('gps-plus-slam-landing');
  });

  it.each(deployedPackageNames())('%s links /legal/ from its first page', (name) => {
    const folder = folders.get(name);
    expect(folder, `no workspace folder for ${name}`).toBeDefined();
    const html = read(`${folder}/index.html`);
    expect(html, `${folder}/index.html has no link to /legal/`).toMatch(LINK);
  });

  it.each(EXTRA_PAGES)('%s links /legal/', (page) => {
    expect(read(page)).toMatch(LINK);
  });

  it('the page names the exempt developer test pages', () => {
    expect(visibleText(PAGE)).toContain('/lookdev/');
    expect(visibleText(PAGE)).toContain('/recorder/ar-hittest-test.html');
  });

  it("the blog's shared layout links /legal/", () => {
    expect(read('GpsPlusSlamJs_Landing/scripts/blog/render.mjs')).toMatch(LINK);
  });
});

describe('the site build serves the legal page', () => {
  const script = read('scripts/build-site.mjs');

  it('builds it as a second entry of the landing app', () => {
    expect(read('GpsPlusSlamJs_Landing/vite.config.ts')).toMatch(
      /legal:\s*fileURLToPath\(new URL\("legal\/index\.html"/
    );
  });

  it('exempts it, and only it, from the bare-absolute-URL guard, and requires it in the tree', () => {
    expect(script).toMatch(/const SITE_WIDE_PAGES = \['\/legal\/'\];/);
    expect(script).toContain('!isSiteWidePage(url)');
    expect(script).toContain('...SITE_WIDE_PAGES.map(');
    expect(script).toContain('...SITE_WIDE_PAGES,');
  });
});

describe("the page's error-report paragraphs match the configuration", () => {
  it('names the data region the apps send error reports to', () => {
    const sentry = read('GpsPlusSlamJs_AppFramework/src/utils/sentry-options.ts');
    const region = sentry.match(/\.ingest\.([a-z]+)\.sentry\.io\//)?.[1];
    expect(region, 'the DSN names no data region').toBeDefined();
    expect(visibleText(PAGE)).toContain(`Sentry's ${region?.toUpperCase()} data region`);
  });

  // Why this matters: the error service deletes reports when the storage
  // period of the account runs out, not when an error is fixed, so the page
  // must state that rule rather than a purpose the service does not apply.
  // The framework's sentry-options.ts.md records that the retention is an
  // account setting, not code. The Tour Viewer's and the map demo's
  // paragraphs point at this sentence.
  it('says reports are kept for the storage period set in the error service account', () => {
    expect(read('GpsPlusSlamJs_AppFramework/src/utils/sentry-options.ts.md')).toContain(
      'Retention is set in the Sentry account'
    );
    const text = visibleText(PAGE);
    expect(text).toContain('Reports are deleted automatically after the storage period set in our Sentry account.');
  });

  // Why this matters: an app that starts error reports without the page saying
  // so would send reports nobody was told about. The apps are found in the
  // sources, by their one start call, so a new one fails here until the page
  // has it and this list says which words describe it.
  it('describes the error reports of every app that starts them', () => {
    const DESCRIBED = {
      recorder: ['the Recorder (/recorder/)', 'When the Recorder runs into an error'],
      'tour-viewer': ['the Tour Viewer (/tour/)', 'When the Tour Viewer, its editor'],
      'tour-editor': ['its editor (/tour/edit)', 'When the Tour Viewer, its editor'],
      characters: ['character maker (/tour/characters)', 'the character maker'],
      'character-try-out': ['(/tour/character-try-out)', 'the character try-out page'],
      theater: ['theater (/tour/theater)', 'or the theater runs into an error'],
      'start-page': ['the start page (/)', 'The blog contacts none'],
      'anchor-starter': ['the anchor starter (/starter/)', 'the position and the name in the address are removed'],
      'minimal-example': ['the minimal example (/minimal/)', 'apart from error reports , contact no service'],
      'qr-tracking-demo': ['the QR-tracking demo (/qr-demo/)', 'apart from error reports , contact no service'],
      'physics-demo': ['the physics demo (/physics/)', 'apart from error reports , contact no service'],
      'wayfinding-demo': ['the wayfinding demo (/wayfinding/)', 'apart from error reports , contact no service'],
      'splat-maker': ['the Splat Maker (/splat/)', 'Apart from error reports , the Splat Maker and the splat viewer'],
      'splat-viewer': ['the splat viewer (/splat/view/)', 'Apart from error reports , the Splat Maker and the splat viewer'],
      'osm-demo': ['the map demo (/osm/)', 'The map demo sends error reports'],
    };
    const started = trackedFiles('GpsPlusSlamJs_*/src/*.ts', 'GpsPlusSlamJs_*/src/**/*.ts')
      .filter((file) => !file.startsWith('GpsPlusSlamJs_AppFramework/'))
      .flatMap((file) => [...read(file).matchAll(/\bstart(?:Worker)?Monitor\(\{\s*app: ['"]([\w-]+)['"]/g)])
      .map((match) => match[1]);
    expect([...new Set(started)].sort()).toEqual(Object.keys(DESCRIBED).sort());
    const text = visibleText(PAGE);
    for (const [app, phrases] of Object.entries(DESCRIBED)) {
      for (const phrase of phrases) expect(text, app).toContain(phrase);
    }
  });

  // Why this matters: the switch is the visitor's way to object. The page
  // promises where it stands and what it keeps, so each place must have it.
  it('has the switch where the text says it is, and nowhere claims more', () => {
    for (const page of [
      PAGE_PATH,
      'GpsPlusSlamJs_RecorderApp/index.html',
      'GpsPlusSlamJs_OsmDemo/index.html',
      'GpsPlusSlamJs_TourViewer/index.html',
      'GpsPlusSlamJs_TourViewer/edit.html',
      'GpsPlusSlamJs_TourViewer/characters.html',
      'GpsPlusSlamJs_TourViewer/splat/index.html',
      'GpsPlusSlamJs_TourViewer/splat/view/index.html',
      'GpsPlusSlamJs_Landing/index.html',
      'GpsPlusSlamJs_AnchorStarter/index.html',
      'GpsPlusSlamJs_MinimalExample/index.html',
      'GpsPlusSlamJs_QrTrackingDemo/index.html',
      'GpsPlusSlamJs_PhysicsDemo/index.html',
      'GpsPlusSlamJs_WayfindingHudDemo/index.html',
    ]) {
      expect(read(page), page).toMatch(/\bdata-report-switch\b/);
    }
    expect(read('GpsPlusSlamJs_AppFramework/src/utils/report-switch.ts')).toContain(
      "const LABEL = 'Send error reports';"
    );
    const text = visibleText(PAGE);
    expect(text).toContain('with "Send error reports"');
    expect(text).toContain('nothing but your "off"');
    expect(text).not.toContain('Error reporting stores nothing on your device');
    // The link of the switch leads here.
    expect(PAGE).toContain('id="privacy-reports"');
  });

  // Why this matters: a worker can read neither the switch nor whether a
  // program drives the browser. One started without the name stays silent,
  // and nobody would notice that its errors are missing.
  it('names every worker that reports by itself after what its page may do', () => {
    for (const file of [
      'GpsPlusSlamJs_OsmDemo/src/main.ts',
      'GpsPlusSlamJs_TourViewer/src/editor3d/editor3d-globe.ts',
    ]) {
      expect(read(file), file).toMatch(
        /new Worker\([^{]*\{\s*type: "module",\s*name: workerReportName\(\),?\s*\}/
      );
    }
    const reporting = trackedFiles('GpsPlusSlamJs_*/src/**/*.ts').filter(
      (file) => /^import .*worker-monitor-start/m.test(read(file))
    );
    expect(reporting.sort()).toEqual([
      'GpsPlusSlamJs_OsmDemo/src/worker/demo-worker.ts',
      'GpsPlusSlamJs_TourViewer/src/editor3d/globe-city-worker.ts',
    ]);
  });

  it('states the limit the code keeps', () => {
    // Why: "at most ten" is a promise about what leaves the device.
    expect(read('GpsPlusSlamJs_AppFramework/src/utils/report-limit.ts')).toContain('MAX_REPORTS = 10;');
    expect(visibleText(PAGE)).toContain('one page load sends at most ten reports');
  });
});

// Why this matters: copies drift. A key or a word changed in the framework
// alone would leave the privacy page with a switch that switches nothing.
describe("the landing's copy of the switch", () => {
  /** The code without comments, `export` and what the two formatters differ in. */
  const codeOf = (source) =>
    source
      .replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '')
      .replace(/\bexport\s+/g, '')
      .replaceAll('"', "'")
      .replace(/\s+/g, '')
      .replace(/,(?=[)\]}>])/g, '');

  it.each(['report-setting', 'report-switch'])('%s has the same code as the framework', (name) => {
    const landing = read(`GpsPlusSlamJs_Landing/src/${name}.ts`);
    const framework = codeOf(read(`GpsPlusSlamJs_AppFramework/src/utils/${name}.ts`));
    expect(framework.length).toBeGreaterThan(200);
    expect(codeOf(landing)).toBe(framework);
    expect(codeOf(landing.replace('const ', 'let '))).not.toBe(framework);
  });
});
