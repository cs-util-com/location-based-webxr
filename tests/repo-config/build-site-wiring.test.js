// Repo-meta test: the multi-app site build is wired the way the deployment
// needs, checked WITHOUT running a single vite build.
//
// Why this test matters: `scripts/build-site.mjs` produces what
// `gps.csutil.com` serves, and every way it can be wrong is invisible locally.
// A local `pnpm dev` never uses a base or an outDir; the apps' committed vite
// configs stay at their `/` + `dist` defaults on purpose. So the base/outDir
// pairing exists ONLY in this script, is exercised ONLY by the deploy, and
// fails ONLY in production — as a 404 on an asset, not as a build error.
//
// The script's own header records one such break already: the OSM library build
// "was missing here and nowhere else supplied it, which broke the /osm/
// deployment while every local build passed against a stale dist left over from
// an earlier e2e run". That is the exact shape this file guards.
//
// A SOURCE-SHAPE TEST, deliberately (H11, repo-hygiene loop, owner interview
// 2026-07-20): the alternative is running eight real vite builds, which is what
// the deploy CI already does and which no unit gate can afford. This follows
// the `run-vitest-scoped` precedent — pin the wiring, let CI exercise the build.
//
// Coverage limits, stated because a source-shape test invites over-reading: it
// checks the TEXT of the script, so a refactor to a data-driven app table would
// need this file rewritten, and it cannot see whether vite actually honours the
// flags. What it does see is the class of mistake that has actually happened —
// a missing library build, and a base that disagrees with its output directory.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join } from 'node:path';
import { describe, it, expect } from 'vitest';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = readFileSync(join(repoRoot, 'scripts', 'build-site.mjs'), 'utf-8');

/**
 * Every `--base=/x/` in the script, in source order, with the index it was
 * found at — the index is what makes the ordering assertions possible.
 */
function basesInOrder() {
  return [...SCRIPT.matchAll(/--base=(\/[\w-]*\/?)/g)].map((m) => ({
    base: m[1],
    at: m.index ?? 0,
  }));
}

/**
 * The sources of a content security policy that are not this site, one of the
 * quoted keywords or a file the page made itself.
 *
 * @param {string} policy
 */
const foreignSources = (policy) =>
  policy
    .split(';')
    .flatMap((directive) => directive.trim().split(/\s+/).slice(1))
    .filter((source) => !/^('[^']*'|data:|blob:)$/.test(source));

describe('the multi-app site build', () => {
  it('builds the landing app FIRST, into the dist-site root', () => {
    // ORDER IS LOAD-BEARING and the script says so: the landing app builds into
    // the SHARED root, so building it after the subpath apps would risk wiping
    // their subdirectories. A reorder is silent — the deploy still succeeds and
    // simply serves less than it should.
    const bases = basesInOrder();
    expect(bases.length).toBeGreaterThan(1);
    expect(bases[0]?.base).toBe('/');
    // …and nothing else claims the root.
    expect(bases.filter((b) => b.base === '/')).toHaveLength(1);
  });

  it('builds BOTH workspace libraries before any app that consumes them', () => {
    // The recorded production break: `build:osm` was missing, and every local
    // build passed against a stale `dist` from an earlier e2e run. Consumers
    // resolve these through package `exports`, i.e. through dist, so a missing
    // library build surfaces as the APP's typecheck failing with "cannot find
    // module" — a cascade that reads like the app's own bug.
    const framework = SCRIPT.indexOf("run', 'build:framework'");
    const osm = SCRIPT.indexOf("run', 'build:osm'");
    expect(framework, 'the framework build is missing').toBeGreaterThan(-1);
    expect(osm, 'the OSM package build is missing').toBeGreaterThan(-1);

    // Before every subpath app — the first non-root base is the earliest
    // consumer, and both libraries must precede it.
    const firstSubpath = basesInOrder().find((b) => b.base !== '/');
    expect(firstSubpath).toBeDefined();
    expect(framework).toBeLessThan(firstSubpath?.at ?? 0);
    expect(osm).toBeLessThan(firstSubpath?.at ?? 0);
  });

  it('gives every subpath app an --outDir that MATCHES its --base', () => {
    // THE ASSERTION THAT WOULD CATCH A REAL DEPLOY BREAK. `--base=/osm/` with
    // an output directory of `starter` produces a tree that builds cleanly,
    // deploys cleanly, and 404s every asset — because vite rewrites URLs to the
    // base while the files sit somewhere else. Nothing local reproduces it.
    const pairs = [
      ...SCRIPT.matchAll(
        /--base=(\/[\w-]+\/)[\s\S]{0,200}?join\(distSite, '([\w-]+)'\)/g
      ),
    ].map((m) => ({ base: m[1], dir: m[2] }));

    // Guard the guard: if the script's shape changes so nothing matches, this
    // test must fail rather than pass vacuously on an empty list.
    expect(pairs.length).toBeGreaterThanOrEqual(7);
    for (const { base, dir } of pairs) {
      expect(base, `base ${base} does not match outDir ${dir}`).toBe(`/${dir}/`);
    }
  });

  it('follows every subpath build with the bare-absolute-URL guard for the SAME base', () => {
    // The deployment check the script exists to enforce. A new app added
    // without its guard line loses it silently — the build is green and the
    // 404s appear only in production, which is precisely the failure mode the
    // guard was written for.
    const guarded = [
      ...SCRIPT.matchAll(
        /assertNoBareAbsoluteUrlsInDir\(\s*join\(distSite, '([\w-]+)'\),\s*'(\/[\w-]+\/)'/g
      ),
    ].map((m) => ({ dir: m[1], base: m[2] }));

    const built = [
      ...SCRIPT.matchAll(/--base=(\/[\w-]+\/)[\s\S]{0,200}?join\(distSite, '([\w-]+)'\)/g),
    ].map((m) => m[2]);

    expect(guarded.length).toBeGreaterThanOrEqual(7);
    // Every built subpath directory is guarded…
    for (const dir of built) {
      expect(
        guarded.some((g) => g.dir === dir),
        `${dir}/ is built but never checked for bare absolute URLs`
      ).toBe(true);
    }
    // …and every guard names the base its directory was built at: its own, but
    // for the splat pages, which are moved out of the tour's build and keep
    // loading their scripts from there.
    for (const { dir, base } of guarded) {
      const builtAt = dir === 'splat' ? 'tour' : dir;
      expect(base, `guard for ${dir}/ names base ${base}`).toBe(`/${builtAt}/`);
    }
  });

  it('ships the globe imagery once at the root, after every build that names it, and checks it', () => {
    // The deployed globe editor got 404s for its imagery while every
    // dev-server run was green: the dev server answers /globe-assets/, the
    // deploy had no copy. One copy at the root (the look-dev build told not
    // to make its own), and the guard after both builds whose chunks name it.
    const copy = SCRIPT.indexOf('copyGlobeAssets({');
    const guard = SCRIPT.indexOf('assertGlobeAssetsShipped({');
    const tour = SCRIPT.indexOf("--base=/tour/");
    const lookdev = SCRIPT.indexOf('buildLookdev({');
    for (const [name, at] of Object.entries({ copy, guard, tour, lookdev })) {
      expect(at, `${name} is missing`).toBeGreaterThan(-1);
    }
    expect(copy).toBeLessThan(guard);
    expect(tour).toBeLessThan(guard);
    expect(lookdev).toBeLessThan(guard);
    expect(SCRIPT.slice(lookdev, copy)).toMatch(
      /siteRootPrefixes:\s*\[GLOBE_ASSETS_PREFIX\]/
    );
    // Every app folder, so an app added later is scanned unasked.
    expect(SCRIPT.slice(guard)).toMatch(/appDirs:\s*siteAppDirs\(distSite\)/);
  });

  it('checks for left-over source maps after both apps that upload them', () => {
    // The upload plugin only logs a failed delete, so without this call a
    // build with the token deploys the maps behind a green build.
    const check = SCRIPT.indexOf('assertNoSourceMapsDeployed({ siteDir: distSite })');
    const tour = SCRIPT.indexOf('--base=/tour/');
    const osm = SCRIPT.indexOf('--base=/osm/');
    for (const [name, at] of Object.entries({ check, tour, osm })) {
      expect(at, `${name} is missing`).toBeGreaterThan(-1);
    }
    expect(tour).toBeLessThan(check);
    expect(osm).toBeLessThan(check);
  });

  it('puts the splat pages at /splat/, checks them there and requires each', () => {
    // Why: they are built with the Tour Viewer and served elsewhere. Checked
    // before the move, the policy check would read a page nobody gets; without
    // the tree check a page that did not arrive deploys as a 404.
    const tour = SCRIPT.indexOf("'--base=/tour/'");
    const move = SCRIPT.indexOf('moveSplatPages({ siteDir: distSite })');
    const urls = SCRIPT.indexOf("assertNoBareAbsoluteUrlsInDir(join(distSite, 'splat'), '/tour/')");
    const policy = SCRIPT.indexOf('assertSplatPolicyShipped({');
    for (const [name, at] of Object.entries({ tour, move, urls, policy })) {
      expect(at, `${name} is missing`).toBeGreaterThan(-1);
    }
    expect(tour).toBeLessThan(move);
    expect(move).toBeLessThan(urls);
    expect(move).toBeLessThan(policy);
    const tree = SCRIPT.slice(
      SCRIPT.indexOf('function assertSiteTree()'),
      SCRIPT.indexOf('const missing', SCRIPT.indexOf('function assertSiteTree()'))
    );
    for (const file of ['splat/index.html', 'splat/view/index.html', 'splat/old/index.html']) {
      expect(tree, `assertSiteTree does not require ${file}`).toContain(`'${file}'`);
    }
  });

  it('lets search engines show the page that makes splats, and no other splat page', () => {
    // Why: the sitemap lists every top-level page folder, so /splat/ is in it;
    // a listed page that says noindex is an error to a crawler. The viewer is
    // empty without a file, and the older maker would compete with the new one.
    const page = (/** @type {string[]} */ ...rel) =>
      readFileSync(join(repoRoot, 'GpsPlusSlamJs_TourViewer', 'splat', ...rel), 'utf-8');
    const noindex = /<meta\s+name="robots"\s+content="noindex"/;
    const maker = page('index.html');
    expect(maker).not.toMatch(noindex);
    const description = /<meta\s+name="description"\s+content="([^"]+)"/.exec(maker)?.[1] ?? '';
    expect(description.length).toBeGreaterThan(50);
    expect(description.length).toBeLessThan(170);
    // The legal page says that these pages contact no other service than the
    // one that takes the error reports; without it none would arrive.
    const options = readFileSync(
      join(repoRoot, 'GpsPlusSlamJs_AppFramework/src/utils/sentry-options.ts'),
      'utf-8',
    );
    const reportsTo = /'https:\/\/\w+@([\w.]+)\/\d+'/.exec(options)?.[1];
    expect(reportsTo).toBeDefined();
    for (const html of [maker, page('view', 'index.html')]) {
      expect(html).toMatch(/http-equiv="Content-Security-Policy"/);
      const policy = /content="(default-src[^"]*)"/.exec(html)?.[1] ?? '';
      expect(policy).toContain(`connect-src 'self' https://${reportsTo};`);
      expect(foreignSources(policy)).toEqual([`https://${reportsTo}`]);
    }
    expect(page('view', 'index.html')).toMatch(noindex);
    expect(page('old', 'index.html')).toMatch(noindex);
  });

  it('sees every way in which a policy lets another host in', () => {
    // Why: a policy names a host without a scheme too, or all of them by a
    // star. A check that only looks for "https:" would pass each of these.
    for (const open of [
      '*',
      'example.com',
      '*.example.com',
      'https:',
      'wss://a.example',
      'https://a.example/x',
    ])
      expect(foreignSources(`default-src 'self'; connect-src 'self' ${open}`), open).toEqual([
        open,
      ]);
    expect(foreignSources("default-src 'self'; worker-src blob: 'self'; img-src data:")).toEqual(
      []
    );
  });

  it('writes the site sitemap after the last build and requires the crawler files', () => {
    // The sitemap is derived from the folders in dist-site, so it must be
    // written after every build that adds one (the blog and look-dev steps
    // come last), or a page is silently left out. The tree check then makes
    // a missing robots.txt, llms.txt, sitemap or favicon fail the deploy.
    const sitemap = SCRIPT.indexOf('writeSiteSitemap({ siteDir: distSite })');
    const blog = SCRIPT.indexOf("'build-blog.mjs'");
    const lookdev = SCRIPT.indexOf('buildLookdev({');
    const globeCopy = SCRIPT.indexOf('copyGlobeAssets({');
    const treeCheck = SCRIPT.lastIndexOf('assertSiteTree();');
    for (const [name, at] of Object.entries({ sitemap, blog, lookdev, globeCopy, treeCheck })) {
      expect(at, `${name} is missing`).toBeGreaterThan(-1);
    }
    expect(blog).toBeLessThan(sitemap);
    expect(lookdev).toBeLessThan(sitemap);
    expect(globeCopy).toBeLessThan(sitemap);
    expect(sitemap).toBeLessThan(treeCheck);

    const tree = SCRIPT.slice(
      SCRIPT.indexOf('function assertSiteTree()'),
      SCRIPT.indexOf('const missing', SCRIPT.indexOf('function assertSiteTree()'))
    );
    for (const file of ['sitemap.xml', 'robots.txt', 'llms.txt', 'favicon.ico']) {
      expect(tree, `assertSiteTree does not require ${file}`).toContain(`'${file}'`);
    }
  });

  it('ends with the sitemap check, after every step that writes into the site', () => {
    // Why: a step added after the sitemap would ship a folder the sitemap
    // leaves out. assertSitemapCurrent compares the written file with the
    // final tree; it only catches that if nothing runs after it.
    const call = 'assertSitemapCurrent({ siteDir: distSite });';
    const check = SCRIPT.lastIndexOf(call);
    const done = SCRIPT.lastIndexOf("console.log('✓ dist-site/ built and verified');");
    expect(check, 'the sitemap check is missing').toBeGreaterThan(-1);
    expect(done).toBeGreaterThan(check);
    for (const step of ['run(', 'buildLookdev({', 'copyGlobeAssets({', 'writeSiteSitemap(', 'assertSiteTree();']) {
      expect(SCRIPT.lastIndexOf(step), step).toBeLessThan(check);
    }
    expect(SCRIPT.slice(check + call.length, done).trim()).toBe('');
    // And nothing after the final log line either.
    expect(SCRIPT.slice(done).trim()).toBe("console.log('✓ dist-site/ built and verified');");
  });

  it('keeps the header comment honest about which apps it deploys', () => {
    // The header draws the output tree, and it is the only place a reader
    // learns what the deployed site contains. A new app whose build is added
    // without a line in that tree makes the file's own map wrong — the drift
    // this repo has been bitten by in docs repeatedly.
    const header = SCRIPT.slice(0, SCRIPT.indexOf('*/'));
    const built = [
      ...SCRIPT.matchAll(/--base=(\/[\w-]+\/)[\s\S]{0,200}?join\(distSite, '([\w-]+)'\)/g),
    ].map((m) => m[2]);

    for (const dir of built) {
      expect(header, `the header tree omits ${dir}/`).toContain(`${dir}/`);
    }
  });
});
