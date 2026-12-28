#!/usr/bin/env node
// @ts-check
// Is a deployed copy of the site whole? See check-site.mjs.md.
import { createRequire } from 'node:module';
import { setTimeout } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

import { createPageDiagnostics } from './e2e/page-diagnostics.mjs';

/** @type {readonly (readonly [path: string, status: number])[]} */
export const PATHS = [
  ['/', 200],
  ['/recorder/', 200],
  ['/starter/', 200],
  ['/minimal/', 200],
  ['/tour/', 200],
  ['/tour/edit', 200],
  ['/splat/', 200],
  ['/splat/view/', 200],
  ['/tour/theater/', 200],
  ['/osm/', 200],
  ['/physics/', 200],
  ['/wayfinding/', 200],
  ['/qr-demo/', 200],
  ['/lookdev/', 200],
  ['/legal/', 200],
  ['/blog/', 200],
  ['/sitemap.xml', 200],
  ['/llms.txt', 200],
  ['/no-such-page', 404],
];

/**
 * Opened in a browser; `shows` is a selector that has to become visible.
 *
 * @type {readonly { path: string, shows?: string }[]}
 */
export const PAGES = [
  { path: '/' },
  { path: '/recorder/' },
  // A station's card in the editor's list.
  { path: '/tour/edit?start=example', shows: '#tree-body [data-station]' },
  { path: '/osm/' },
  { path: '/splat/view/' },
];

const TRIES = 3;
const PAUSE_MS = 10_000;
const ANSWER_MS = 30_000;
/** A page in software WebGL on a small machine is slow, not broken. */
const PAGE_MS = 60_000;
/** How long a page may go on loading before it is judged by what came. */
const QUIET_MS = 20_000;

/**
 * @param {string | undefined} text
 * @returns {string} without a slash at its end
 */
export function siteOrigin(text) {
  const url = URL.parse(text ?? '');
  if (!url || !/^https?:$/.test(url.protocol) || url.href !== `${url.origin}/`) {
    throw new Error(`"${text ?? ''}" is not the address of the site, such as https://example.com`);
  }
  return url.origin;
}

/**
 * @param {string} origin
 * @param {string} path
 * @param {number} expected
 * @param {(url: string, init: RequestInit) => Promise<Pick<Response, 'status' | 'url'>>} [get]
 * @returns {Promise<string[]>} the problems, none when all is well
 */
export async function checkPath(origin, path, expected, get = fetch) {
  try {
    const { status, url } = await get(origin + path, { signal: AbortSignal.timeout(ANSWER_MS) });
    if (new URL(url).origin !== origin) return [`redirected to ${url}`];
    return status === expected ? [] : [`HTTP ${status}, expected ${expected}`];
  } catch (error) {
    return [`no answer: ${error instanceof Error ? error.message : error}`];
  }
}

/**
 * Of what the browser reported about the site's own host, the part that says
 * a deployed file is missing or broken.
 *
 * @param {readonly string[]} entries of `createPageDiagnostics`
 */
export function pageProblems(entries) {
  return entries.filter(
    (entry) => !/^console\.error:|^request failed: net::ERR_ABORTED |\/cdn-cgi\//.test(entry),
  );
}

/**
 * @param {() => Promise<string[]>} check
 * @param {number} tries
 * @param {() => Promise<unknown>} wait between two tries
 */
export async function withRetries(check, tries, wait) {
  let problems = await check();
  for (let left = tries - 1; left > 0 && problems.length > 0; left--) {
    await wait();
    problems = await check();
  }
  return problems;
}

/**
 * @param {{ newContext: () => Promise<any> }} browser Playwright's
 * @param {string} origin
 * @param {{ path: string, shows?: string }} page
 * @returns {Promise<string[]>}
 */
async function checkPage(browser, origin, { path, shows }) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const { entries } = createPageDiagnostics(page, { baseUrl: origin });
    /** @type {string[]} */
    const problems = [];
    try {
      await page.goto(origin + path, { timeout: PAGE_MS });
      if (shows) await page.locator(shows).first().waitFor({ timeout: PAGE_MS });
    } catch (error) {
      problems.push(String(error).split('\n')[0] ?? '');
    }
    // Late modules and workers. A map may never stop loading: not a problem.
    await page.waitForLoadState('networkidle', { timeout: QUIET_MS }).catch(() => {});
    return [...problems, ...pageProblems(entries)];
  } finally {
    await context.close();
  }
}

/** @param {string} origin */
async function checkSite(origin) {
  const wait = () => setTimeout(PAUSE_MS);
  let isGood = true;
  /** @param {string} name @param {() => Promise<string[]>} check */
  const report = async (name, check) => {
    const problems = await withRetries(check, TRIES, wait);
    if (problems.length > 0) isGood = false;
    console.log([`${problems.length > 0 ? 'BAD ' : 'ok  '} ${name}`, ...problems].join('\n       '));
  };

  await Promise.all(
    PATHS.map(([path, status]) =>
      report(`${status} ${path}`, () => checkPath(origin, path, status)),
    ),
  );
  // Only the packages have Playwright, the workspace root has not.
  const { chromium } = createRequire(
    new URL('../GpsPlusSlamJs_TourViewer/package.json', import.meta.url),
  )('@playwright/test');
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  try {
    for (const page of PAGES) {
      await report(`page ${page.path}`, () => checkPage(browser, origin, page));
    }
  } finally {
    await browser.close();
  }
  return isGood;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const origin = siteOrigin(process.argv[2]);
  const isGood = await checkSite(origin);
  console.log(isGood ? `${origin} is whole` : `${origin} is NOT whole`);
  process.exitCode = isGood ? 0 : 1;
}
