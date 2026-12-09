// Why these tests matter: before the site sitemap, the only sitemap listed
// the blog alone, so nothing but the landing page's links told a crawler that
// the app pages exist. The sitemap is derived from the folders the site build
// actually wrote, so an app added to the build is listed without anyone
// editing a list; these tests pin which folders count as pages and that the
// file a crawler reads is valid, absolute and on the production host.

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  SITE_ORIGIN,
  assertSitemapCurrent,
  sitemapPaths,
  sitemapXml,
  writeSiteSitemap,
} from './site-sitemap.mjs';

/** @type {string} */
let root;

/** @param {string} rel @param {string} text */
function put(rel, text = '<!doctype html>') {
  const file = join(root, ...rel.split('/'));
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, text);
}

/** A tree shaped like the real build's output. */
function siteTree() {
  put('index.html');
  put('robots.txt', 'User-agent: *');
  put('assets/main.js', '');
  for (const app of [
    'recorder',
    'starter',
    'minimal',
    'tour',
    'qr-demo',
    'physics',
    'wayfinding',
    'osm',
    'blog',
    'legal',
  ]) {
    put(`${app}/index.html`);
  }
  put('recorder/ar-hittest-test.html');
  put('lookdev/index.html');
  put('lookdev/3d/index.html');
  put('globe-assets/tiles/0.png', '');
}

/**
 * Every opening tag is closed in order: enough to show the writer's output
 * is well formed, since it has no attributes, text with markup, or comments.
 * @param {string} xml
 */
function tagsBalance(xml) {
  const body = xml.replace(/^<\?xml[^>]*\?>\s*/, '');
  /** @type {string[]} */
  const open = [];
  for (const [, closing, name] of body.matchAll(/<(\/?)([\w:]+)[^>]*>/g)) {
    if (closing) {
      if (open.pop() !== name) return false;
    } else {
      open.push(name ?? '');
    }
  }
  return open.length === 0;
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'site-sitemap-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('sitemapPaths', () => {
  it('lists the root and every page folder of the build once, and no developer folder', () => {
    siteTree();
    const paths = sitemapPaths(root);
    expect(paths[0]).toBe('/');
    expect([...paths].sort()).toEqual(
      [
        '/',
        '/blog/',
        '/legal/',
        '/minimal/',
        '/osm/',
        '/physics/',
        '/qr-demo/',
        '/recorder/',
        '/starter/',
        '/tour/',
        '/wayfinding/',
      ].sort()
    );
    expect(new Set(paths).size).toBe(paths.length);
    expect(paths).not.toContain('/lookdev/');
    expect(paths).not.toContain('/globe-assets/');
    expect(paths).not.toContain('/assets/');
  });

  it('lists a newly built app without being told about it', () => {
    // The point of deriving the list: a new app needs no sitemap edit.
    siteTree();
    put('new-app/index.html');
    expect(sitemapPaths(root)).toContain('/new-app/');
  });

  it('skips a folder that has no index page', () => {
    siteTree();
    put('downloads/file.zip', '');
    expect(sitemapPaths(root)).not.toContain('/downloads/');
  });

  it('refuses a tree without a root page, rather than writing a sitemap without it', () => {
    put('recorder/index.html');
    expect(() => sitemapPaths(root)).toThrow(/index\.html/);
  });
});

describe('sitemapXml', () => {
  it('writes a well-formed urlset of absolute https URLs on the production host', () => {
    const xml = sitemapXml(['/', '/recorder/']);
    expect(xml).toBe(
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
        '  <url><loc>https://gps.csutil.com/</loc></url>\n' +
        '  <url><loc>https://gps.csutil.com/recorder/</loc></url>\n' +
        '</urlset>\n'
    );
    expect(tagsBalance(xml)).toBe(true);
  });

  it('refuses a path that is not a root-absolute folder path', () => {
    expect(() => sitemapXml(['recorder/'])).toThrow(/recorder\//);
    expect(() => sitemapXml(['/recorder'])).toThrow(/\/recorder/);
    expect(() => sitemapXml(['/a&b/'])).toThrow(/a&b/);
  });
});

describe('writeSiteSitemap', () => {
  it('writes sitemap.xml at the site root with every page of the tree', () => {
    siteTree();
    const written = writeSiteSitemap({ siteDir: root });
    const xml = readFileSync(join(root, 'sitemap.xml'), 'utf8');
    expect(tagsBalance(xml)).toBe(true);
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1] ?? '');
    expect(locs).toHaveLength(written.length);
    expect(locs).toHaveLength(11);
    for (const loc of locs) {
      const url = new URL(loc);
      expect(url.protocol).toBe('https:');
      expect(url.origin).toBe(SITE_ORIGIN);
      expect(url.pathname.endsWith('/')).toBe(true);
    }
    expect(locs).not.toContain(`${SITE_ORIGIN}/lookdev/`);
  });
});

describe('assertSitemapCurrent', () => {
  // Why: the sitemap lists the folders that exist when it is written; a
  // build step added after it would ship a page the sitemap leaves out.
  // The build ends with this check, so that order mistake fails the deploy.
  it('passes for the sitemap just written', () => {
    siteTree();
    writeSiteSitemap({ siteDir: root });
    expect(() => assertSitemapCurrent({ siteDir: root })).not.toThrow();
  });

  it('fails when a page folder appears after the sitemap was written', () => {
    siteTree();
    writeSiteSitemap({ siteDir: root });
    put('late-app/index.html');
    expect(() => assertSitemapCurrent({ siteDir: root })).toThrow(/late-app/);
  });

  it('fails when there is no sitemap', () => {
    siteTree();
    expect(() => assertSitemapCurrent({ siteDir: root })).toThrow(/sitemap\.xml/);
  });
});
