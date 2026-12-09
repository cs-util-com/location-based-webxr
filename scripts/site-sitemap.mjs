// @ts-check
/**
 * The site sitemap: every page of the built site, written to
 * `dist-site/sitemap.xml` as absolute URLs on the production host.
 *
 * The list is read from the folders the site build wrote, not kept by hand:
 * the root page plus every top-level folder with an `index.html`, minus the
 * folders that are not pages for visitors. An app added to the build is
 * listed without an edit here.
 */

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** The production origin every sitemap URL is written on. */
export const SITE_ORIGIN = 'https://gps.csutil.com';

/**
 * Top-level folders of the build that are not pages for visitors: the
 * landing's bundle, the look-dev page (a developer preview, marked noindex)
 * and the globe's imagery.
 */
const NOT_PAGES = new Set(['assets', 'lookdev', 'globe-assets']);

/** A root-absolute folder path whose characters need no XML escaping. */
const FOLDER_PATH = /^\/(?:[\w.-]+\/)*$/;

/**
 * The page paths of a built site: `/` first, then every top-level folder
 * holding an `index.html`, sorted, except the ones in `NOT_PAGES`.
 *
 * @param {string} siteDir absolute path of the built site
 * @returns {string[]} root-absolute paths with a trailing slash
 * @throws Error when the site has no root `index.html`.
 */
export function sitemapPaths(siteDir) {
  if (!existsSync(join(siteDir, 'index.html'))) {
    throw new Error(`${siteDir} has no index.html: the site root page is missing`);
  }
  const folders = readdirSync(siteDir, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        !NOT_PAGES.has(entry.name) &&
        existsSync(join(siteDir, entry.name, 'index.html'))
    )
    .map((entry) => `/${entry.name}/`)
    .sort();
  return ['/', ...folders];
}

/**
 * A sitemap (sitemaps.org 0.9) listing each path on {@link SITE_ORIGIN}.
 * No `lastmod`: the build cannot tell when a page's content last changed,
 * and a date that moves with every deploy teaches crawlers to ignore it.
 *
 * @param {readonly string[]} paths root-absolute folder paths, e.g. `/osm/`
 * @returns {string} the XML document
 * @throws Error for a path that is not a root-absolute folder path of plain
 *   characters (which also keeps the output free of characters XML escapes).
 */
export function sitemapXml(paths) {
  for (const path of paths) {
    if (!FOLDER_PATH.test(path)) {
      throw new Error(`sitemap path ${path} is not a root-absolute folder path like /osm/`);
    }
  }
  const urls = paths.map((path) => `  <url><loc>${SITE_ORIGIN}${path}</loc></url>\n`);
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.join('') +
    '</urlset>\n'
  );
}

/**
 * Write `sitemap.xml` at the root of a built site, listing its pages.
 *
 * @param {{ siteDir: string }} where absolute path of the built site
 * @returns {string[]} the paths written, for the build's log
 */
export function writeSiteSitemap({ siteDir }) {
  const paths = sitemapPaths(siteDir);
  writeFileSync(join(siteDir, 'sitemap.xml'), sitemapXml(paths));
  return paths;
}

/**
 * Check that the site's `sitemap.xml` still lists exactly its pages: the
 * build's last step, so a step that writes a page folder after the sitemap
 * fails the deploy instead of shipping a page the sitemap leaves out.
 *
 * @param {{ siteDir: string }} where absolute path of the built site
 * @throws Error when `sitemap.xml` is missing or differs from the tree,
 *   naming the pages the tree has now.
 */
export function assertSitemapCurrent({ siteDir }) {
  const file = join(siteDir, 'sitemap.xml');
  if (!existsSync(file)) throw new Error(`${file} is missing: the sitemap step did not run`);
  const paths = sitemapPaths(siteDir);
  if (readFileSync(file, 'utf8') !== sitemapXml(paths)) {
    throw new Error(
      `sitemap.xml no longer matches the site (a step wrote pages after it); the site has: ${paths.join(' ')}`
    );
  }
}
