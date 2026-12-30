#!/usr/bin/env node
// @ts-check
// Is a deployed copy of the site whole? See check-site.mjs.md.
import { readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative, sep } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

import { createPageDiagnostics } from './e2e/page-diagnostics.mjs';

/**
 * What the site's own sitemap leaves out (`site-sitemap.mjs`): pages below an
 * app's folder, the page not meant for visitors, files, a missing address.
 *
 * @type {readonly (readonly [path: string, status: number])[]}
 */
export const PATHS = [
  ['/tour/edit', 200],
  ['/tour/theater/', 200],
  ['/splat/view/', 200],
  ['/splat/old/', 200],
  ['/lookdev/', 200],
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
  { path: '/splat/' },
  { path: '/splat/view/' },
];

const TRIES = 3;
const PAUSE_MS = 10_000;
const ANSWER_MS = 30_000;
/** A page in software WebGL on a small machine is slow, not broken. */
const PAGE_MS = 60_000;
/** How long a page may go on loading before it is judged by what came. */
const QUIET_MS = 20_000;
/** Built files asked for at the same time. */
const FILES_AT_ONCE = 8;
/** Read by Cloudflare at the root of the build, never served. */
const NOT_SERVED = new Set(['_headers', '_redirects', '.assetsignore']);

/** Of this script: bot protection answered, so nothing is known of the site. */
export const EXIT_BLOCKED = 20;
/** Cloudflare's mark of a challenge page. */
const MITIGATED = 'cf-mitigated';
const CHALLENGE = `, ${MITIGATED}: challenge`;

/**
 * @param {string} problem
 * @returns {boolean} whether a challenge page answered in place of the site
 */
export const isChallenge = (problem) => problem.endsWith(CHALLENGE);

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
 * @typedef {Pick<Response, 'status' | 'url'> & { headers?: Headers }} Asked
 */

/**
 * @template {Asked} Answer
 * @typedef {(url: string, init: RequestInit) => Promise<Answer>} Get
 */

/**
 * @param {string} origin
 * @param {string} path
 * @param {number} expected
 * @param {Get<Asked>} [get]
 * @returns {Promise<string[]>} the problems, none when all is well
 */
export async function checkPath(origin, path, expected, get = fetch) {
  try {
    // HEAD: only the status counts, and a build has files of many megabytes.
    const answer = await get(origin + path, {
      method: 'HEAD',
      signal: AbortSignal.timeout(ANSWER_MS),
    });
    return answerProblems(origin, answer, expected);
  } catch (error) {
    return [noAnswer(error)];
  }
}

/**
 * @param {string} origin
 * @param {Asked} answer its address is the one after redirects
 * @param {number} expected
 */
function answerProblems(origin, { status, url, headers }, expected) {
  if (new URL(url).origin !== origin) return [`redirected to ${url}`];
  const mitigated = headers?.get(MITIGATED);
  if (status === expected && mitigated !== 'challenge') return [];
  return [
    `HTTP ${status}, expected ${expected}${mitigated ? `, ${MITIGATED}: ${mitigated}` : ''}`,
  ];
}

/** @param {unknown} error */
const noAnswer = (error) => `no answer: ${error instanceof Error ? error.message : error}`;

/**
 * @param {string} xml of a sitemap
 * @returns {string[]} the path of every page it lists, without the host
 * @throws Error when it lists none, or an entry is not an address.
 */
export function sitemapPagePaths(xml) {
  const paths = Array.from(xml.matchAll(/<loc>([^<]*)<\/loc>/g), ([, address = '']) => {
    const url = URL.parse(address.trim());
    if (!url) throw new Error(`the sitemap has "${address}", which is not an address`);
    return url.pathname;
  });
  if (paths.length === 0) throw new Error('the sitemap lists no page');
  return paths;
}

/**
 * The pages a copy of the site says it has.
 *
 * @param {string} origin
 * @param {Get<Asked & Pick<Response, 'text'>>} [get]
 * @returns {Promise<{ paths: string[], problems: string[] }>} no paths when there is a problem
 */
export async function readSitemap(origin, get = fetch) {
  let xml;
  try {
    const answer = await get(`${origin}/sitemap.xml`, { signal: AbortSignal.timeout(ANSWER_MS) });
    const problems = answerProblems(origin, answer, 200);
    if (problems.length > 0) return { paths: [], problems };
    xml = await answer.text();
  } catch (error) {
    return { paths: [], problems: [noAnswer(error)] };
  }
  try {
    return { paths: sitemapPagePaths(xml), problems: [] };
  } catch (error) {
    return { paths: [], problems: [error instanceof Error ? error.message : String(error)] };
  }
}

/**
 * The address of every file of a built site that Cloudflare serves, without
 * source maps: only developer tools ask for those.
 *
 * @param {string} folder
 * @returns {string[]} sorted, each part percent-encoded
 * @throws Error when the folder is missing or has no such file.
 */
export function builtFilePaths(folder) {
  const paths = readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)).split(sep))
    .filter((parts) => !NOT_SERVED.has(parts.join('/')) && !parts.at(-1)?.endsWith('.map'))
    .map((parts) => `/${parts.map(encodeURIComponent).join('/')}`)
    // Served without these endings; asked for with them it is a redirect.
    .map((path) => path.replace(/\/index\.html$/, '/').replace(/\.html$/, ''))
    .sort();
  if (paths.length === 0) throw new Error(`${folder} has no built files`);
  return paths;
}

/**
 * Asks for all files, a few at a time, then again only for the bad ones.
 *
 * @param {string} origin
 * @param {readonly string[]} paths
 * @param {number} tries
 * @param {() => Promise<unknown>} wait between two tries
 * @param {Get<Asked>} [get]
 * @returns {Promise<string[]>} a line for each file that stays bad
 */
export async function checkFiles(origin, paths, tries, wait, get = fetch) {
  let left = paths;
  return withRetries(
    async () => {
      /** @type {Map<string, string[]>} */
      const bad = new Map();
      const queue = left.values();
      let isBlocked = false;
      const worker = async () => {
        for (const path of queue) {
          const problems = await checkPath(origin, path, 200, get);
          if (problems.length > 0) bad.set(path, problems);
          if (problems.some(isChallenge)) isBlocked = true;
          if (isBlocked) return; // more requests only provoke the protection
        }
      };
      await Promise.all(Array.from({ length: FILES_AT_ONCE }, worker));
      left = left.filter((path) => bad.has(path));
      return left.map((path) => `${path}: ${bad.get(path)?.join(', ')}`);
    },
    tries,
    wait,
  );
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
 * Asks a challenge page not again: it would answer the same. A try that meets
 * one has not seen the earlier problems gone, so they stay.
 *
 * @param {() => Promise<string[]>} check
 * @param {number} tries
 * @param {() => Promise<unknown>} wait between two tries
 */
export async function withRetries(check, tries, wait) {
  let problems = await check();
  for (let left = tries - 1; left > 0 && !problems.every(isChallenge); left--) {
    await wait();
    const next = await check();
    if (next.some(isChallenge)) return [...problems, ...next];
    problems = next;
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
      const answer = await page.goto(origin + path, { timeout: PAGE_MS });
      // Leaves at once: a browser that waits might solve the challenge.
      if (answer?.headers()[MITIGATED] === 'challenge') {
        return [`HTTP ${answer.status()}, expected 200${CHALLENGE}`];
      }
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

/**
 * @param {string} origin
 * @param {(name: string, check: () => Promise<string[]>) => Promise<void>} report
 */
async function checkPagesInBrowser(origin, report) {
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
}

/**
 * @param {string} origin
 * @param {readonly string[]} files of the build this copy was made from
 * @param {object} [parts] replaced by the tests
 * @param {Get<Asked & Pick<Response, 'text'>>} [parts.get]
 * @param {() => Promise<unknown>} [parts.wait] between two tries
 * @param {(line: string) => void} [parts.log]
 * @param {typeof checkPagesInBrowser} [parts.checkPages]
 * @returns {Promise<number>} the exit code: 0 whole, 1 not whole, `EXIT_BLOCKED`
 */
export async function checkSite(
  origin,
  files,
  {
    get = fetch,
    wait = () => setTimeout(PAUSE_MS),
    log = console.log,
    checkPages = checkPagesInBrowser,
  } = {},
) {
  let isBad = false;
  let isBlocked = false;
  /** @param {string} name @param {Promise<string[]>} result */
  const report = async (name, result) => {
    const problems = await result;
    const real = problems.filter((problem) => !isChallenge(problem));
    if (real.length > 0) isBad = true;
    if (real.length < problems.length) isBlocked = true;
    if (problems.length > 0 && real.length === 0) return; // said once, at the end
    const challenged = problems.length - real.length;
    log(
      [
        `${real.length > 0 ? 'BAD ' : 'ok  '} ${name}`,
        ...real,
        ...(challenged > 0 ? [`${challenged} more: ${MITIGATED}: challenge`] : []),
      ].join('\n       '),
    );
  };
  /** @param {string} name @param {() => Promise<string[]>} check */
  const retried = (name, check) => report(name, withRetries(check, TRIES, wait));
  const verdict = () => {
    if (isBad) {
      if (isBlocked) log(`Some addresses answered with a challenge page (${MITIGATED}: challenge)`);
      log(`${origin} is NOT whole`);
      return 1;
    }
    if (isBlocked) {
      log(
        `Bot protection answers here, the live address cannot be checked from this machine (${MITIGATED}: challenge)`,
      );
      return EXIT_BLOCKED;
    }
    log(`${origin} is whole`);
    return 0;
  };

  /** @type {string[]} */
  let pages = [];
  await retried('sitemap /sitemap.xml', async () => {
    const { paths, problems } = await readSitemap(origin, get);
    pages = paths;
    return problems;
  });
  /** @type {(readonly [string, number])[]} */
  const paths = [...pages.map((path) => /** @type {const} */ ([path, 200])), ...PATHS];
  await Promise.all(
    paths.map(([path, status]) =>
      retried(`${status} ${path}`, () => checkPath(origin, path, status, get)),
    ),
  );
  if (isBlocked) return verdict();
  if (files.length > 0) {
    // It asks again by itself, only for the files still bad.
    await report(`200 ${files.length} built files`, checkFiles(origin, files, TRIES, wait, get));
    if (isBlocked) return verdict();
  }
  await checkPages(origin, retried);
  return verdict();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const origin = siteOrigin(process.argv[2]);
  // Before anything else: a wrong folder is a mistake in the call.
  const folder = process.argv[3];
  process.exitCode = await checkSite(origin, folder === undefined ? [] : builtFilePaths(folder));
}
