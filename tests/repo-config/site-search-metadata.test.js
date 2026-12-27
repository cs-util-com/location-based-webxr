// Repo-meta test: every page the site build ships tells a search engine and a
// link preview what it is, and the site root carries the files crawlers ask
// for first.
//
// Why this test matters: a page without a description gets a snippet the
// search engine cuts from whatever text it finds (for an AR app, usually a
// button label), a page without a canonical link can be indexed under a
// preview host's address, and a missing robots.txt, sitemap or llms.txt line
// is invisible to every other gate: the site works, it just is not found.
// The list of pages is read from scripts/build-site.mjs itself, so an app
// added to the build is checked without anyone editing this file.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join } from 'node:path';
import { describe, it, expect } from 'vitest';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ORIGIN = 'https://gps.csutil.com';
const SCRIPT = readFileSync(join(repoRoot, 'scripts', 'build-site.mjs'), 'utf-8');
const LANDING = join(repoRoot, 'GpsPlusSlamJs_Landing');
const PUBLIC = join(LANDING, 'public');

/** Workspace package name -> its folder, for every top-level package. */
function packageDirs() {
  /** @type {Map<string, string>} */
  const byName = new Map();
  for (const entry of readdirSync(repoRoot, { withFileTypes: true })) {
    const manifest = join(repoRoot, entry.name, 'package.json');
    if (!entry.isDirectory() || !existsSync(manifest)) continue;
    const { name } = JSON.parse(readFileSync(manifest, 'utf-8'));
    if (typeof name === 'string') byName.set(name, join(repoRoot, entry.name));
  }
  return byName;
}

/**
 * Pages one app builds and the site build then serves at an address of their
 * own: no `vite build` call names that address, so they are listed here.
 */
const MOVED_PAGES = [
  { base: '/splat/', file: join(repoRoot, 'GpsPlusSlamJs_TourViewer', 'splat', 'index.html') },
];

/**
 * Every page the site build ships from a Vite app, with the URL it is served
 * at: each `vite build` of the script by its `--filter` package and
 * `--base`, plus the site-wide pages, which the landing app builds as extra
 * entries (`legal/index.html` for `/legal/`), plus the pages served outside
 * the address of the app that builds them (MOVED_PAGES).
 */
function shippedPages() {
  const dirs = packageDirs();
  const pages = [
    ...SCRIPT.matchAll(
      /'--filter',\s*'([\w-]+)',\s*'exec',\s*'vite',\s*'build',[\s\S]{0,120}?'--base=(\/[\w-]*\/?)'/g
    ),
  ].map(([, pkg, base]) => {
    const dir = dirs.get(pkg ?? '');
    if (dir === undefined) throw new Error(`no workspace package named ${pkg}`);
    return { base: base ?? '', file: join(dir, 'index.html') };
  });
  const siteWide = SCRIPT.match(/const SITE_WIDE_PAGES = \[([^\]]*)\]/)?.[1] ?? '';
  for (const [, page] of siteWide.matchAll(/'(\/[\w-]+\/)'/g)) {
    pages.push({ base: page ?? '', file: join(LANDING, (page ?? '').slice(1), 'index.html') });
  }
  return [...pages, ...MOVED_PAGES];
}

/**
 * The attributes of every `<meta>` and `<link>` tag in a page.
 * @param {string} html
 * @param {'meta' | 'link'} tag
 */
function tags(html, tag) {
  return [...html.matchAll(new RegExp(`<${tag}\\b[^>]*>`, 'gi'))].map(([el]) =>
    Object.fromEntries(
      [...el.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)].map(([, k, v]) => [
        (k ?? '').toLowerCase(),
        (v ?? '').replace(/\s+/g, ' ').trim(),
      ])
    )
  );
}

/** @param {string} html @param {string} key name or property */
function metaContent(html, key) {
  return tags(html, 'meta')
    .filter((m) => m.name === key || m.property === key)
    .map((m) => m.content ?? '');
}

const PAGES = shippedPages();

/** Every `vite build` call of the script, matched or not by shippedPages. */
const VITE_BUILDS = [...SCRIPT.matchAll(/'vite',\s*'build',/g)].length;
const SITE_WIDE = [
  ...(SCRIPT.match(/const SITE_WIDE_PAGES = \[([^\]]*)\]/)?.[1] ?? '').matchAll(/'\/[\w-]+\/'/g),
].length;

/**
 * Pages whose state lives in the query string (`/starter/?show=...`,
 * `/tour/?qr=...`, `/splat/?trainer=...`). They carry no og:url: a link preview treats og:url as
 * the object it links to, so a shared link with its state would open the
 * bare app. Their canonical link stays, for search.
 */
const NO_OG_URL = new Set(['/starter/', '/tour/', '/splat/']);

describe('the pages the site build ships', () => {
  it('are found in the build script, so the checks below are not vacuous', () => {
    // One page per `vite build` of the script plus the site-wide and the
    // moved pages:
    // a build call the pattern above misses fails here instead of going
    // unchecked.
    expect(VITE_BUILDS).toBeGreaterThan(0);
    expect(PAGES.length).toBe(VITE_BUILDS + SITE_WIDE + MOVED_PAGES.length);
    expect(PAGES.map((p) => p.base)).toContain('/');
    expect(PAGES.map((p) => p.base)).toContain('/legal/');
    for (const { file } of PAGES) expect(existsSync(file), file).toBe(true);
  });

  for (const { base, file } of PAGES) {
    describe(base, () => {
      const html = readFileSync(file, 'utf-8');
      const url = `${ORIGIN}${base}`;

      it('has a title and a description a search result can show', () => {
        const title = html.match(/<title>([^<]*)<\/title>/)?.[1]?.trim() ?? '';
        expect(title.length, 'title').toBeGreaterThan(0);
        const descriptions = metaContent(html, 'description');
        expect(descriptions, 'exactly one description').toHaveLength(1);
        const description = descriptions[0] ?? '';
        expect(description.length, description).toBeGreaterThanOrEqual(50);
        expect(description.length, description).toBeLessThanOrEqual(200);
      });

      it('names its production address as canonical, with the trailing slash the site serves', () => {
        const canonical = tags(html, 'link').filter((l) => l.rel === 'canonical');
        expect(canonical).toHaveLength(1);
        expect(canonical[0]?.href).toBe(url);
      });

      it('carries the Open Graph tags a link preview reads', () => {
        expect(metaContent(html, 'og:title')[0] ?? '').not.toBe('');
        expect(metaContent(html, 'og:description')[0] ?? '').not.toBe('');
        // og:url, when present, is the canonical address; the pages that
        // keep their state in the query string have none (NO_OG_URL).
        const ogUrl = metaContent(html, 'og:url');
        expect(ogUrl).toEqual(NO_OG_URL.has(base) ? [] : [url]);
      });
    });
  }
});

describe('the landing page structured data', () => {
  it('uses only properties schema.org defines for SoftwareSourceCode', () => {
    // A property of another type (relatedLink is WebPage's) is dropped by
    // the parsers that read this block, so the link it carries is lost.
    const html = readFileSync(join(LANDING, 'index.html'), 'utf-8');
    const block = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
    expect(block, 'the landing page has a JSON-LD block').toBeDefined();
    const data = JSON.parse(block ?? '{}');
    expect(data['@type']).toBe('SoftwareSourceCode');
    const known = new Set([
      '@context',
      '@type',
      'name',
      'description',
      'url',
      'codeRepository',
      'license',
      'programmingLanguage',
      'sameAs',
      'author',
      'keywords',
      'runtimePlatform',
    ]);
    for (const key of Object.keys(data)) expect(known.has(key), key).toBe(true);
    expect(data.sameAs).toContain('https://www.npmjs.com/package/gps-plus-slam-app-framework');
  });
});

describe('the files at the site root', () => {
  it('robots.txt allows everything and names both sitemaps', () => {
    const robots = readFileSync(join(PUBLIC, 'robots.txt'), 'utf-8');
    expect(robots).toMatch(/^Allow: \/$/m);
    expect(robots).not.toMatch(/^\s*Disallow/im);
    expect(robots).toMatch(/^Sitemap: https:\/\/gps\.csutil\.com\/sitemap\.xml$/m);
    expect(robots).toMatch(/^Sitemap: https:\/\/gps\.csutil\.com\/blog\/sitemap\.xml$/m);
  });

  it('llms.txt follows the format and links every shipped page', () => {
    const llms = readFileSync(join(PUBLIC, 'llms.txt'), 'utf-8');
    const lines = llms.split('\n');
    expect(lines[0]).toMatch(/^# \S/);
    expect(llms).toMatch(/^> \S/m);
    for (const { base } of PAGES) {
      expect(llms, base).toContain(`](${ORIGIN}${base})`);
    }
    expect(llms).toContain(`](${ORIGIN}/blog/)`);
    expect(llms).toContain('](https://github.com/cs-util-com/location-based-webxr)');
    expect(llms).toContain('](https://www.npmjs.com/package/gps-plus-slam-app-framework)');
  });

  it('favicon.ico is an icon file, for crawlers and browsers that ask for it by name', () => {
    const icon = readFileSync(join(PUBLIC, 'favicon.ico'));
    // ICONDIR: reserved 0, type 1 (icon), at least one image.
    expect(icon.readUInt16LE(0)).toBe(0);
    expect(icon.readUInt16LE(2)).toBe(1);
    const count = icon.readUInt16LE(4);
    expect(count).toBeGreaterThan(0);
    // Google asks for a square icon of at least 48 px; 0 in the byte means 256.
    const sizes = Array.from({ length: count }, (_, i) => icon[6 + i * 16] || 256);
    expect(Math.max(...sizes)).toBeGreaterThanOrEqual(48);
  });
});
