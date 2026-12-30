#!/usr/bin/env node
// @ts-check
/**
 * build-site.mjs — orchestrates the multi-app subpath deployment.
 *
 * Builds the Landing app FIRST at base `/` into the `dist-site/` root (it
 * must come first: a Vite build into the shared root after the apps would
 * risk clobbering their subdirs), then builds the framework once, then the
 * RecorderApp under base `/recorder/`, the AnchorStarter under base
 * `/starter/`, the MinimalExample under base `/minimal/`, the
 * QrTrackingDemo under base `/qr-demo/`, the PhysicsDemo under base
 * `/physics/`, the WayfindingHudDemo under base `/wayfinding/` and the OsmDemo
 * under base `/osm/` into the same combined output directory. The resulting tree is what Cloudflare
 * serves from `gps.csutil.com`:
 *
 *   dist-site/
 *     index.html        ← Landing app (Vite build, base=/)
 *     legal/            ← site-wide legal notice and privacy page (Landing entry)
 *     assets/           ← Landing bundle
 *     recorder/         ← RecorderApp, base=/recorder/
 *     starter/          ← AnchorStarter, base=/starter/
 *     minimal/          ← MinimalExample, base=/minimal/
 *     qr-demo/          ← QrTrackingDemo, base=/qr-demo/
 *     physics/          ← PhysicsDemo, base=/physics/
 *     wayfinding/       ← WayfindingHudDemo, base=/wayfinding/
 *     osm/              ← OsmDemo, base=/osm/
 *     tour/             ← TourViewer, base=/tour/
 *     splat/            ← three pages of the TourViewer build, make a splat, look
 *                         at one and the older maker; their scripts are in tour/assets/ and
 *                         their licences in tour/third-party-licenses/
 *     third-party-licenses/ ← the licences of the Landing's libraries; every
 *                         app built above has its own (third-party-licences.mjs)
 *     blog/             ← rendered from the project WIKI repo (not a Vite app)
 *     lookdev/          ← the design system's 3D look-dev page (not a Vite app)
 *     globe-assets/     ← the Globe's imagery, ONE copy for every page that
 *                         loads the globe (the editor's globe view, lookdev)
 *     sitemap.xml       ← every page above, written last (site-sitemap.mjs)
 *     robots.txt, llms.txt, favicon.ico ← the Landing app's public/ files
 *
 * `base` and `outDir` are passed as build-time CLI flags so the committed app
 * vite configs stay at their `/` + `dist` defaults (dev/USB-debugging unchanged).
 *
 * After each subpath app build it asserts the emitted HTML contains no
 * root-absolute (`/...`) URL outside the app's own base, so a future
 * runtime-absolute URL that Vite cannot rewrite fails the deploy instead of
 * 404-ing in production.
 * That guard is vacuous for the landing app (every root-absolute URL starts
 * with its base `/`), so the landing gets its own guards instead: every
 * demo link must be present in the built HTML (the "demos remain
 * launchable" requirement) and every local asset URL it references must
 * exist in the tree. Once the splat pages are in place, `assertSplatPolicyShipped`
 * (`splat-csp-deploy.mjs`) checks that the older splat trainer page ships with
 * its source's content security policy and that every Splat.js address its
 * worker names is one that policy lets through.
 */

import { execFileSync } from 'node:child_process';
import {
  rmSync,
  mkdirSync,
  existsSync,
  readFileSync,
  readdirSync,
} from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join } from 'node:path';

import { buildLookdev } from '../GpsPlusSlamJs_DesignSystem/build-lookdev.mjs';
import {
  GLOBE_ASSETS_PREFIX,
  assertGlobeAssetsShipped,
  siteAppDirs,
  copyGlobeAssets,
} from './globe-assets-deploy.mjs';
import { assertSitemapCurrent, writeSiteSitemap } from './site-sitemap.mjs';
import { assertNoSourceMapsDeployed } from './source-maps-deploy.mjs';
import { assertSplatPolicyShipped } from './splat-csp-deploy.mjs';
import { moveSplatPages } from './splat-pages-deploy.mjs';
import { unbundledEntries } from './third-party-licences.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const distSite = join(repoRoot, 'dist-site');

/** Run a command, inheriting stdio, from the repo root. Throws on non-zero. */
function run(cmd, args) {
  execFileSync(cmd, args, {
    cwd: repoRoot,
    stdio: 'inherit',
    // pnpm resolves to pnpm.cmd on Windows; a shell makes that lookup work.
    shell: process.platform === 'win32',
  });
}

/**
 * Site-wide pages every app links by their root-absolute path, whatever its
 * own base: the legal notice and privacy page lives once, at /legal/ (built
 * as a second entry of the Landing app), and each app's footer points there.
 * They are the ONLY root-absolute links outside an app's base that the guard
 * below accepts, and assertSiteTree requires each of them to exist.
 */
const SITE_WIDE_PAGES = ['/legal/'];

/** @param {string} url */
function isSiteWidePage(url) {
  return SITE_WIDE_PAGES.includes(url.split('#')[0] ?? '');
}

/**
 * Assert that every root-absolute `href`/`src` in the built HTML begins with
 * the expected base. Vite rewrites root-absolute URLs in processed `index.html`
 * to be base-prefixed; anything still pointing at bare `/...` would 404 once the
 * app is mounted under a subpath. Data URIs and external (`http(s)://`,
 * protocol-relative `//`) URLs are ignored.
 *
 * @param {string} htmlPath absolute path to a built HTML file
 * @param {string} base expected base prefix, e.g. '/recorder/'
 */
function assertNoBareAbsoluteUrls(htmlPath, base) {
  const html = readFileSync(htmlPath, 'utf-8');
  const attrRe = /(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  const violations = [];
  let match;
  while ((match = attrRe.exec(html)) !== null) {
    const url = match[1] ?? match[2] ?? '';
    // Only root-absolute, single-slash URLs are deployment paths. Skip
    // protocol-relative (`//cdn`) and external/data URLs.
    if (!url.startsWith('/') || url.startsWith('//')) continue;
    if (!url.startsWith(base) && !isSiteWidePage(url)) violations.push(url);
  }
  if (violations.length > 0) {
    throw new Error(
      `Built HTML ${htmlPath} contains root-absolute URL(s) not under base ` +
        `${base}: ${[...new Set(violations)].join(', ')}. Make them ` +
        `base-relative (drop the leading '/') or use import.meta.env.BASE_URL.`
    );
  }
}

/**
 * Run {@link assertNoBareAbsoluteUrls} on *every* `*.html` file under an app's
 * output dir, not just `index.html`. Apps can emit secondary pages (e.g. the
 * RecorderApp's `ar-hittest-test.html`); a bare `/...` URL in any of them would
 * otherwise pass the deploy guard and 404 once mounted under a subpath.
 *
 * @param {string} dir absolute path to an app's built output dir
 * @param {string} base expected base prefix, e.g. '/recorder/'
 */
function assertNoBareAbsoluteUrlsInDir(dir, base) {
  const htmlFiles = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.html'))
    .map((entry) => join(entry.parentPath, entry.name));
  for (const htmlPath of htmlFiles) {
    assertNoBareAbsoluteUrls(htmlPath, base);
  }
}

/**
 * Landing-specific guards (the bare-URL assertion is vacuous at base `/`):
 * the built landing HTML must still link every demo app, and every
 * local (root-absolute, non-demo) href/src it references must exist as a
 * file in dist-site — a missing bundle asset would otherwise 404 silently.
 *
 * @param {string} htmlPath absolute path to the built landing index.html
 */
function assertLandingHtml(htmlPath) {
  const html = readFileSync(htmlPath, 'utf-8');
  const requiredDemoLinks = [
    '/starter/',
    '/minimal/',
    '/qr-demo/',
    '/recorder/',
    '/physics/',
    '/wayfinding/',
    '/osm/',
    '/tour/',
    '/tour/edit?start=example',
    '/splat/',
    // Not a demo, but required for the same reason: this footer link is the
    // only inbound path a crawler has to /blog/, and the canonical-copy
    // argument (the blog should outrank the GitHub wiki copy of the same
    // article) rests entirely on it.
    '/blog/',
    // The site-wide legal notice and privacy page: every app links it, and
    // the landing page is where a visitor to the site root finds it.
    ...SITE_WIDE_PAGES,
  ];
  const missingLinks = requiredDemoLinks.filter(
    (link) => !html.includes(`href="${link}"`)
  );
  if (missingLinks.length > 0) {
    throw new Error(
      `Landing ${htmlPath} lost demo link(s): ${missingLinks.join(', ')}. ` +
        `Every demo app must stay launchable from the landing page.`
    );
  }
  const attrRe = /(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  const missingAssets = [];
  let match;
  while ((match = attrRe.exec(html)) !== null) {
    const url = match[1] ?? match[2] ?? '';
    if (!url.startsWith('/') || url.startsWith('//')) continue;
    if (requiredDemoLinks.includes(url)) continue;
    const assetPath = join(distSite, url.replace(/^\//, '').split('?')[0] ?? '');
    if (!existsSync(assetPath)) missingAssets.push(url);
  }
  if (missingAssets.length > 0) {
    throw new Error(
      `Landing ${htmlPath} references missing asset file(s): ` +
        `${[...new Set(missingAssets)].join(', ')}.`
    );
  }
}

/**
 * The base of every app built below. Each serves the licences of the
 * libraries it bundles from its own `third-party-licenses/` folder
 * (`third-party-licences.mjs`), so the tree check asks each for it.
 */
const LICENCE_SERVING_APPS = [
  '/',
  '/recorder/',
  '/starter/',
  '/minimal/',
  '/qr-demo/',
  '/physics/',
  '/wayfinding/',
  '/osm/',
  '/tour/',
];

/**
 * Assert that every package on the hand-kept list of code inside packages is
 * still bundled by a page: a forgotten entry is checked by no build.
 */
function assertEmbeddedCodeListCurrent() {
  const notices = readdirSync(distSite, { recursive: true, encoding: 'utf8' })
    .filter((path) => /third-party-licenses[\\/]NOTICE\.txt$/.test(path))
    .map((path) => readFileSync(join(distSite, path), 'utf8'));
  const unbundled = unbundledEntries(notices);
  if (unbundled.length > 0) {
    throw new Error(
      `No page bundles ${unbundled.join(', ')} any more: remove the entry from ` +
        `EMBEDDED in scripts/third-party-licences.mjs, with the texts only it uses.`
    );
  }
}

/** Assert the combined deploy tree matches the documented target layout. */
function assertSiteTree() {
  const required = [
    'index.html',
    // The site-wide pages every app links (SITE_WIDE_PAGES).
    ...SITE_WIDE_PAGES.map((page) => `${page.slice(1)}index.html`),
    'recorder/index.html',
    'recorder/ar-hittest-test.html',
    'starter/index.html',
    'minimal/index.html',
    'qr-demo/index.html',
    'physics/index.html',
    'wayfinding/index.html',
    'osm/index.html',
    'tour/index.html',
    'tour/edit.html',
    'splat/index.html',
    'splat/view/index.html',
    'splat/old/index.html',
    // The blog index exists even with nothing published (it renders "No posts
    // published yet"), so its absence means the blog step did not run at all.
    'blog/index.html',
    'blog/sitemap.xml',
    // The 3D look-dev page and the index that forwards /lookdev/ to it.
    'lookdev/index.html',
    'lookdev/3d/index.html',
    // Names both sitemaps (this one and blog/sitemap.xml) for crawlers.
    'robots.txt',
    // The site's own sitemap, written from the folders above
    // (writeSiteSitemap), and the files crawlers and browsers ask the site
    // root for by name (from the Landing app's public/ folder).
    'sitemap.xml',
    'llms.txt',
    'favicon.ico',
    ...LICENCE_SERVING_APPS.map(
      (base) => `${base.slice(1)}third-party-licenses/NOTICE.txt`
    ),
  ];
  const missing = required.filter((rel) => !existsSync(join(distSite, rel)));
  if (missing.length > 0) {
    throw new Error(
      `dist-site is missing required file(s): ${missing.join(', ')}`
    );
  }
}

console.log('• Cleaning dist-site/');
rmSync(distSite, { recursive: true, force: true });
mkdirSync(distSite, { recursive: true });

// The landing app builds FIRST, straight into the dist-site ROOT. Order is
// load-bearing: building into the shared root after the subpath apps would
// risk wiping their subdirs (e.g. via --emptyOutDir). The just-cleaned root
// is empty, so no --emptyOutDir is needed here.
console.log('• Building Landing (base=/)');
run('pnpm', ['--filter', 'gps-plus-slam-landing', 'run', 'typecheck']);
run('pnpm', [
  '--filter',
  'gps-plus-slam-landing',
  'exec',
  'vite',
  'build',
  '--base=/',
  '--outDir',
  distSite,
]);

// The two workspace LIBRARIES, built once before any app that consumes them.
// Consumers resolve both through their package `exports`, i.e. through dist, so
// an app's `typecheck` fails outright if its library has not been built yet —
// "Cannot find module 'X' or its corresponding type declarations", followed by
// a cascade of implicit-any errors that read like the app's own bug.
//
// The OSM build was missing here and nowhere else supplied it, which broke the
// /osm/ deployment while every local build passed against a stale dist left
// over from an earlier e2e run.
console.log('• Building framework (once)');
run('pnpm', ['run', 'build:framework']);

console.log('• Building OSM package (once)');
run('pnpm', ['run', 'build:osm']);

console.log('• Building RecorderApp (base=/recorder/)');
run('pnpm', ['--filter', 'gps-plus-slam-recorder', 'run', 'typecheck']);
run('pnpm', [
  '--filter',
  'gps-plus-slam-recorder',
  'exec',
  'vite',
  'build',
  '--config',
  'config/vite.config.ts',
  '--base=/recorder/',
  '--outDir',
  join(distSite, 'recorder'),
  '--emptyOutDir',
]);
assertNoBareAbsoluteUrlsInDir(join(distSite, 'recorder'), '/recorder/');

console.log('• Building AnchorStarter (base=/starter/)');
run('pnpm', ['--filter', 'gps-plus-slam-anchor-starter', 'run', 'typecheck']);
run('pnpm', [
  '--filter',
  'gps-plus-slam-anchor-starter',
  'exec',
  'vite',
  'build',
  '--base=/starter/',
  '--outDir',
  join(distSite, 'starter'),
  '--emptyOutDir',
]);
assertNoBareAbsoluteUrlsInDir(join(distSite, 'starter'), '/starter/');

console.log('• Building TourViewer (base=/tour/)');
run('pnpm', ['--filter', 'gps-plus-slam-tour-viewer', 'run', 'typecheck']);
run('pnpm', [
  '--filter',
  'gps-plus-slam-tour-viewer',
  'exec',
  'vite',
  'build',
  '--base=/tour/',
  '--outDir',
  join(distSite, 'tour'),
  '--emptyOutDir',
]);
assertNoBareAbsoluteUrlsInDir(join(distSite, 'tour'), '/tour/');
// The splat pages come out of this build but are not about tours: served
// at /splat/, with their scripts still under /tour/.
moveSplatPages({ siteDir: distSite });
assertNoBareAbsoluteUrlsInDir(join(distSite, 'splat'), '/tour/');
assertSplatPolicyShipped({
  siteDir: distSite,
  sourceHtml: readFileSync(
    join(repoRoot, 'GpsPlusSlamJs_TourViewer', 'splat', 'old', 'index.html'),
    'utf8'
  ),
});

console.log('• Building MinimalExample (base=/minimal/)');
run('pnpm', ['--filter', 'gps-plus-slam-minimal-example', 'run', 'typecheck']);
run('pnpm', [
  '--filter',
  'gps-plus-slam-minimal-example',
  'exec',
  'vite',
  'build',
  '--base=/minimal/',
  '--outDir',
  join(distSite, 'minimal'),
  '--emptyOutDir',
]);
assertNoBareAbsoluteUrlsInDir(join(distSite, 'minimal'), '/minimal/');

console.log('• Building QrTrackingDemo (base=/qr-demo/)');
run('pnpm', ['--filter', 'gps-plus-slam-qr-tracking-demo', 'run', 'typecheck']);
run('pnpm', [
  '--filter',
  'gps-plus-slam-qr-tracking-demo',
  'exec',
  'vite',
  'build',
  '--base=/qr-demo/',
  '--outDir',
  join(distSite, 'qr-demo'),
  '--emptyOutDir',
]);
assertNoBareAbsoluteUrlsInDir(join(distSite, 'qr-demo'), '/qr-demo/');

console.log('• Building PhysicsDemo (base=/physics/)');
run('pnpm', ['--filter', 'gps-plus-slam-physics-demo', 'run', 'typecheck']);
run('pnpm', [
  '--filter',
  'gps-plus-slam-physics-demo',
  'exec',
  'vite',
  'build',
  '--base=/physics/',
  '--outDir',
  join(distSite, 'physics'),
  '--emptyOutDir',
]);
assertNoBareAbsoluteUrlsInDir(join(distSite, 'physics'), '/physics/');

console.log('• Building WayfindingHudDemo (base=/wayfinding/)');
run('pnpm', ['--filter', 'gps-plus-slam-wayfinding-hud-demo', 'run', 'typecheck']);
run('pnpm', [
  '--filter',
  'gps-plus-slam-wayfinding-hud-demo',
  'exec',
  'vite',
  'build',
  '--base=/wayfinding/',
  '--outDir',
  join(distSite, 'wayfinding'),
  '--emptyOutDir',
]);
assertNoBareAbsoluteUrlsInDir(join(distSite, 'wayfinding'), '/wayfinding/');

// The OSM demo is not an AR app — it is a Leaflet map beside a three.js scene —
// but it is published with the others because judging the affordance grid by eye
// is the one thing no test can do, and that needs a URL rather than a checkout.
console.log('• Building OsmDemo (base=/osm/)');
run('pnpm', ['--filter', 'gps-plus-slam-osm-demo', 'run', 'typecheck']);
run('pnpm', [
  '--filter',
  'gps-plus-slam-osm-demo',
  'exec',
  'vite',
  'build',
  '--base=/osm/',
  '--outDir',
  join(distSite, 'osm'),
  '--emptyOutDir',
]);
assertNoBareAbsoluteUrlsInDir(join(distSite, 'osm'), '/osm/');

// The Recorder, the Tour Viewer and the map demo build source maps only to
// upload them (with SENTRY_AUTH_TOKEN) and delete them afterwards; a failed
// delete is only logged by the upload plugin, so this is what fails such a
// build. Without the token there must be none at all.
assertNoSourceMapsDeployed({ siteDir: distSite });

// The blog is not a Vite app: it is markdown from the project WIKI repository
// (a separate repo — see GpsPlusSlamJs_Landing/scripts/blog/) rendered to
// static HTML. It builds last because it depends on nothing else in the tree.
//
// Deliberately NOT wrapped in a try/catch: a missing or unreachable wiki must
// fail the build rather than deploy an empty /blog/ over a working one, which
// would unpublish every article at once behind a green build.
console.log('• Building blog (base=/blog/)');
run('node', [
  join('GpsPlusSlamJs_Landing', 'scripts', 'blog', 'build-blog.mjs'),
  '--out',
  distSite,
]);

// The 3D look-dev page is not a Vite app either: it is the design system's
// no-build page, assembled by following its import graph through the same
// route table its dev server uses. Deployed so a PR preview can be opened on
// a phone; not linked from the landing page, because it is a developer tool,
// not a demo.
//
// The globe's imagery is NOT copied into lookdev/: its pages ask for it at the
// site root (`siteRootPrefixes`), where the copy below serves them and the
// Tour Viewer's editor alike.
console.log('• Building 3D look-dev page (base=/lookdev/)');
buildLookdev({
  outDir: join(distSite, 'lookdev'),
  base: '/lookdev/',
  siteRootPrefixes: [GLOBE_ASSETS_PREFIX],
});
assertNoBareAbsoluteUrlsInDir(join(distSite, 'lookdev'), '/lookdev/');

// The globe's imagery, once, at the site root (the Globe asks for it by
// root-absolute paths, `/globe-assets/...`). Only the creator's editor on the
// globe view, the look-dev labs and the map demo load it; no
// other page does (GpsPlusSlamJs_TourViewer/src/app-bundle.test.ts holds that
// for the tour). The guard
// fails the build when any app's chunk names the folder and it is not there
// (every app folder of the site is scanned, not a list of the known ones).
console.log('• Copying the globe assets (once, /globe-assets/)');
const globeAssets = copyGlobeAssets({
  from: join(repoRoot, 'GpsPlusSlamJs_Globe', 'assets'),
  to: join(distSite, 'globe-assets'),
});
console.log(
  `  ${globeAssets.files} files, ${(globeAssets.bytes / 1e6).toFixed(2)} MB`
);
const namingGlobeAssets = assertGlobeAssetsShipped({
  siteDir: distSite,
  appDirs: siteAppDirs(distSite),
});
console.log(`  named by ${namingGlobeAssets.length} chunk(s), all served`);

// The site sitemap lists the folders the steps above wrote, so it comes after
// the last of them: an app added to this script is listed without an edit,
// and the look-dev page and the globe's imagery are left out by name.
console.log('• Writing the site sitemap (/sitemap.xml)');
const sitemapPages = writeSiteSitemap({ siteDir: distSite });
console.log(`  ${sitemapPages.length} pages: ${sitemapPages.join(' ')}`);

assertLandingHtml(join(distSite, 'index.html'));

assertSiteTree();
assertEmbeddedCodeListCurrent();
// Last: a step added after the sitemap would ship a page it leaves out.
assertSitemapCurrent({ siteDir: distSite });
console.log('✓ dist-site/ built and verified');
