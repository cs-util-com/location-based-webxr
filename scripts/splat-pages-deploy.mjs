// @ts-check
/**
 * The site build's step that serves the splat pages at `/splat/`,
 * `/splat/view/` and `/splat/live/`. They are part of the Tour Viewer's one build (they share its
 * code), but have nothing to do with tours, so only their HTML files move:
 * their scripts keep loading from `/tour/assets/`.
 *
 * @see splat-pages-deploy.mjs.md
 */

import { existsSync, readdirSync, renameSync } from 'node:fs';
import { join, relative } from 'node:path';

/** What the Tour Viewer build writes into its `splat/` folder. */
const PAGES = ['index.html', 'view/index.html', 'live/index.html'];

/**
 * Moves `tour/splat/` of the built site to `splat/`, so that nothing is left
 * at the old address, which the site worker forwards.
 *
 * @param {{ siteDir: string }} where the combined deploy folder, `dist-site`
 * @throws Error when a page is missing, when the folder holds anything else
 *   (it would be asked for at its old address), or when `splat/` exists.
 */
export function moveSplatPages({ siteDir }) {
  const from = join(siteDir, 'tour', 'splat');
  const to = join(siteDir, 'splat');
  const missing = PAGES.filter((page) => !existsSync(join(from, page)));
  if (missing.length > 0) {
    throw new Error(
      `The Tour Viewer build wrote no ${missing.map((page) => `tour/splat/${page}`).join(', ')}.`
    );
  }
  const others = readdirSync(from, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map((entry) => relative(from, join(entry.parentPath, entry.name)).replaceAll('\\', '/'))
    .filter((file) => !PAGES.includes(file));
  if (others.length > 0) {
    throw new Error(`tour/splat/ holds more than its pages: ${others.join(', ')}.`);
  }
  if (existsSync(to)) throw new Error(`${to} exists already.`);
  renameSync(from, to);
}
