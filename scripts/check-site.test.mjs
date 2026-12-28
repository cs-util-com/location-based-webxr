// Why these tests matter: a deploy goes live, or is called good, on the word
// of this check. A wrong status that passes puts a broken site online; a
// stranger's outage that fails it blocks a deploy, or a way back, for nothing.
import { describe, expect, it } from 'vitest';

import { PAGES, PATHS, checkPath, pageProblems, siteOrigin, withRetries } from './check-site.mjs';

const ORIGIN = 'https://site.test';
const answer = (status, url) => async (asked) => ({ status, url: url ?? asked });

describe('checkPath', () => {
  it('has no problem with the expected status, a 404 included', async () => {
    // Why: a site that answers every address with its start page looks healthy
    // on every other path.
    expect(await checkPath(ORIGIN, '/osm/', 200, answer(200))).toEqual([]);
    expect(await checkPath(ORIGIN, '/no-such-page', 404, answer(404))).toEqual([]);
  });

  it('names path, status and expectation when they differ', async () => {
    expect(await checkPath(ORIGIN, '/osm/', 200, answer(404))).toEqual(['HTTP 404, expected 200']);
    expect(await checkPath(ORIGIN, '/no-such-page', 404, answer(200))).toEqual([
      'HTTP 200, expected 404',
    ]);
  });

  it('follows a redirect inside the site and refuses one that leaves it', async () => {
    // Why: /tour/theater/ redirects to /tour/theater, which is fine; a login
    // page of another host also answers 200, which is not.
    expect(await checkPath(ORIGIN, '/a/', 200, answer(200, `${ORIGIN}/a`))).toEqual([]);
    expect(await checkPath(ORIGIN, '/a/', 200, answer(200, 'https://login.test/'))).toEqual([
      'redirected to https://login.test/',
    ]);
  });

  it('reports a request that throws instead of ending the check', async () => {
    const refuse = async () => {
      throw new Error('connect refused');
    };
    expect(await checkPath(ORIGIN, '/', 200, refuse)).toEqual(['no answer: connect refused']);
  });
});

describe('pageProblems', () => {
  it('keeps uncaught errors, failed requests and error statuses', () => {
    const entries = [
      'uncaught: x is not a function',
      `HTTP 404: ${ORIGIN}/assets/main.js`,
      `request failed: csp ${ORIGIN}/assets/main.js`,
    ];
    expect(pageProblems(entries)).toEqual(entries);
  });

  it('drops what says nothing about the deployed files', () => {
    // Why: a page logs an outage of a map server with console.error, cancels
    // requests of its own, and Cloudflare adds scripts under /cdn-cgi/.
    expect(
      pageProblems([
        'console.error: no map tiles (https://site.test/assets/main.js)',
        `request failed: net::ERR_ABORTED ${ORIGIN}/film.mp4`,
        `HTTP 403: ${ORIGIN}/cdn-cgi/challenge-platform/x.js`,
      ]),
    ).toEqual([]);
  });
});

describe('withRetries', () => {
  const noWait = async () => {};

  it('asks again until a try has no problem', async () => {
    // Why: a new version reaches every Cloudflare location only after a while.
    const results = [['old'], []];
    expect(await withRetries(async () => results.shift(), 3, noWait)).toEqual([]);
    expect(results).toEqual([]);
  });

  it('returns the last problems once the tries are used up', async () => {
    let tries = 0;
    const always = async () => [`try ${++tries}`];
    expect(await withRetries(always, 3, noWait)).toEqual(['try 3']);
  });
});

describe('siteOrigin', () => {
  it('reads the origin and refuses everything that is not a plain site address', () => {
    // Why: an empty preview address must be an error, never a check of nothing.
    expect(siteOrigin('https://site.test/')).toBe(ORIGIN);
    expect(siteOrigin('http://127.0.0.1:8787')).toBe('http://127.0.0.1:8787');
    for (const bad of [undefined, '', 'site.test', 'file:///x', 'https://site.test/tour/']) {
      expect(() => siteOrigin(bad), String(bad)).toThrow('address of the site');
    }
  });
});

describe('what is checked', () => {
  it('has a missing page among the paths and the stations of the example tour', () => {
    // Why: both catch what a status of 200 hides, and are easily lost in an edit.
    expect(PATHS.filter(([, status]) => status === 404)).toHaveLength(1);
    expect(PAGES.find(({ path }) => path === '/tour/edit?start=example')?.shows).toBeTruthy();
  });
});
