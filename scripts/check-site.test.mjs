// Why these tests matter: a deploy goes live, or is called good, on the word
// of this check. A wrong status that passes puts a broken site online; a
// stranger's outage that fails it blocks a deploy, or a way back, for nothing.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  EXIT_BLOCKED,
  PAGES,
  PATHS,
  builtFilePaths,
  checkFiles,
  checkPath,
  checkSite,
  isChallenge,
  pageProblems,
  readSitemap,
  siteOrigin,
  sitemapPagePaths,
  withRetries,
} from './check-site.mjs';
import { sitemapXml } from './site-sitemap.mjs';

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
    // Why: the log of a red deploy is all there is to find the broken page by.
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
    // Why: one lost connection would hide the state of every other page.
    const refuse = async () => {
      throw new Error('connect refused');
    };
    expect(await checkPath(ORIGIN, '/', 200, refuse)).toEqual(['no answer: connect refused']);
  });
});

describe('pageProblems', () => {
  it('keeps uncaught errors, failed requests and error statuses', () => {
    // Why: each is how a missing or broken script shows on a page that itself
    // answers 200.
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
    // Why: a site that stays broken must end red, and with its latest reason.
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

describe('sitemapPagePaths', () => {
  it('reads back every page the build writes, whatever host it names', () => {
    // Why: the preview has another host than the sitemap; a page taken from
    // the sitemap's own host would check the old live site instead.
    expect(sitemapPagePaths(sitemapXml(['/', '/osm/', '/tour/']))).toEqual([
      '/',
      '/osm/',
      '/tour/',
    ]);
  });

  it('refuses a sitemap without pages or with an address it cannot read', () => {
    // Why: a start page served in its place would mean no page is checked.
    for (const bad of ['', '<html><body>Start</body></html>', sitemapXml([])]) {
      expect(() => sitemapPagePaths(bad), bad).toThrow('lists no page');
    }
    expect(() => sitemapPagePaths('<loc>/osm/</loc>')).toThrow('"/osm/"');
  });
});

describe('readSitemap', () => {
  const serve = (status, body, url) => async (asked) => ({
    status,
    url: url ?? asked,
    text: async () => body,
  });

  it('asks the checked copy and gives its pages', async () => {
    // Why: only the copy's own list has the pages this version was built with.
    const asked = [];
    const get = async (url) => (asked.push(url), serve(200, sitemapXml(['/', '/osm/']))(url));
    expect(await readSitemap(ORIGIN, get)).toEqual({ paths: ['/', '/osm/'], problems: [] });
    expect(asked).toEqual([`${ORIGIN}/sitemap.xml`]);
  });

  it('has a problem, not an empty list, when the sitemap cannot be read', async () => {
    // Why: no pages and no problem would call a site whole that was not looked at.
    const refuse = async () => {
      throw new Error('connect refused');
    };
    const good = sitemapXml(['/']);
    for (const [get, reason] of [
      [serve(404, good), 'HTTP 404, expected 200'],
      [serve(200, good, 'https://login.test/'), 'redirected to https://login.test/'],
      [serve(200, '<html></html>'), 'lists no page'],
      [refuse, 'no answer: connect refused'],
    ]) {
      const { paths, problems } = await readSitemap(ORIGIN, get);
      expect(paths, reason).toEqual([]);
      expect(problems.join(), reason).toContain(reason);
    }
  });
});

describe('builtFilePaths', () => {
  /** @type {string[]} */
  const folders = [];
  afterEach(() => {
    for (const folder of folders.splice(0)) rmSync(folder, { recursive: true });
  });
  const build = (...files) => {
    const folder = mkdtempSync(join(tmpdir(), 'check-site-'));
    folders.push(folder);
    for (const file of files) {
      mkdirSync(dirname(join(folder, file)), { recursive: true });
      writeFileSync(join(folder, file), '');
    }
    return folder;
  };

  it('lists every file as the address it is served at', () => {
    // Why: Cloudflare serves a page without its index.html or .html, and a
    // name with a # or % sign would otherwise ask for another file.
    const folder = build(
      'index.html',
      'tour/index.html',
      'tour/edit.html',
      'tour/assets/a.js',
      'x/a #1%.png',
    );
    expect(builtFilePaths(folder)).toEqual([
      '/',
      '/tour/',
      '/tour/assets/a.js',
      '/tour/edit',
      '/x/a%20%231%25.png',
    ]);
  });

  it('leaves out what is not served, at the root alone, and source maps', () => {
    // Why: these answer 404 on a good site and would stop every deploy.
    const folder = build(
      'a.js',
      'a.js.map',
      '_headers',
      '_redirects',
      '.assetsignore',
      'x/_headers',
    );
    expect(builtFilePaths(folder)).toEqual(['/a.js', '/x/_headers']);
  });

  it('refuses a folder that is missing or has no files', () => {
    // Why: a mistyped folder must not pass as "all files are there".
    expect(() => builtFilePaths(build())).toThrow('no built files');
    expect(() => builtFilePaths(join(build(), 'missing'))).toThrow();
  });
});

describe('checkFiles', () => {
  const noWait = async () => {};
  const paths = Array.from({ length: 30 }, (_, index) => `/${index}.js`);

  it('asks for every file, a few at a time', async () => {
    // Why: a file left out is one a visitor may find missing; all at once
    // looks like an attack to the host.
    const asked = [];
    let open = 0;
    let most = 0;
    const get = async (url, { method }) => {
      expect(method).toBe('HEAD');
      asked.push(url);
      most = Math.max(most, ++open);
      await new Promise((done) => setImmediate(done));
      open--;
      return { status: 200, url };
    };
    expect(await checkFiles(ORIGIN, paths, 3, noWait, get)).toEqual([]);
    expect(asked.toSorted()).toEqual(paths.map((path) => ORIGIN + path).toSorted());
    expect(most).toBeGreaterThan(1);
    expect(most).toBeLessThanOrEqual(8);
  });

  it('asks again only for the files that were missing, and names the rest', async () => {
    // Why: asking for all of them again, or pausing once per file, would take
    // a broken site past the time limit of its check.
    const asked = [];
    const get = async (url) => {
      asked.push(url);
      const path = url.slice(ORIGIN.length);
      const isLate = path === '/1.js' && asked.filter((other) => other === url).length < 2;
      return { status: path === '/2.js' || isLate ? 404 : 200, url };
    };
    expect(await checkFiles(ORIGIN, paths, 3, noWait, get)).toEqual([
      '/2.js: HTTP 404, expected 200',
    ]);
    expect(asked).toHaveLength(30 + 2 + 1);
  });
});

describe('what is checked', () => {
  it('has a missing page among the paths and the stations of the example tour', () => {
    // Why: both catch what a status of 200 hides, and are easily lost in an edit.
    expect(PATHS.filter(([, status]) => status === 404)).toHaveLength(1);
    expect(PAGES.find(({ path }) => path === '/tour/edit?start=example')?.shows).toBeTruthy();
  });
});

describe('bot protection in front of the site', () => {
  // Written by hand after Cloudflare's description of a challenge page: HTTP 403
  // with `cf-mitigated: challenge`, whatever was asked for.
  const reply = (status, mitigated) => (url) => ({
    status,
    url,
    headers: new Headers(mitigated ? { 'cf-mitigated': mitigated } : {}),
    text: async () => sitemapXml(['/', '/osm/']),
  });
  const challenge = reply(403, 'challenge');
  const whole = (url) => reply(url.endsWith('/no-such-page') ? 404 : 200)(url);
  const run = async (answerTo, files = []) => {
    const lines = [];
    const asked = [];
    let browsers = 0;
    let waits = 0;
    const code = await checkSite(ORIGIN, files, {
      get: async (url) => (asked.push(url), answerTo(url)),
      wait: async () => void waits++,
      log: (line) => lines.push(line),
      checkPages: async () => void browsers++,
    });
    return { code, lines, asked, browsers, waits };
  };
  const says = (lines) => lines.filter((line) => line.startsWith('Bot protection answers here'));

  it('prints the header and tells a challenge from every other 403', async () => {
    // Why: only this header separates a machine that is kept out from a page
    // that is really forbidden to every visitor.
    const [line] = await checkPath(ORIGIN, '/', 200, async (url) => challenge(url));
    expect(line).toBe('HTTP 403, expected 200, cf-mitigated: challenge');
    expect(isChallenge(line)).toBe(true);
    for (const other of [reply(403), reply(403, 'block'), reply(500)]) {
      const [problem] = await checkPath(ORIGIN, '/', 200, async (url) => other(url));
      expect(isChallenge(problem), problem).toBe(false);
    }
    expect(
      await checkPath(ORIGIN, '/', 200, async () =>
        reply(403, 'challenge')('https://login.test/'),
      ),
    ).toEqual(['redirected to https://login.test/']);
  });

  it('never takes the challenge page for the expected answer', async () => {
    // Why: a challenge says nothing about the file behind it, whatever its status.
    expect(await checkPath(ORIGIN, '/', 403, async (url) => challenge(url))).toHaveLength(1);
  });

  it('says once that it cannot check, and stops with its own exit code', async () => {
    // Why: a deploy that is red every time hides the one that is broken, and
    // asking 4600 files again and again provokes the protection further.
    const result = await run(challenge, ['/a.js']);
    expect(result.code).toBe(EXIT_BLOCKED);
    expect([0, 1]).not.toContain(EXIT_BLOCKED);
    expect(says(result.lines)).toHaveLength(1);
    expect(result).toMatchObject({ browsers: 0, waits: 0 });
    expect(result.asked).toHaveLength(1 + PATHS.length);
  });

  it('stays red for a plain 403', async () => {
    // Why: that is what visitors see when a rule shuts them out.
    const result = await run(reply(403));
    expect(result.code).toBe(1);
    expect(says(result.lines)).toEqual([]);
  });

  it('stays red for a mix of challenges and one missing page', async () => {
    // Why: the missing page is real; the challenges must not excuse it.
    const result = await run((url) =>
      url.endsWith('/tour/edit') ? reply(404)(url) : challenge(url),
    );
    expect(result.code).toBe(1);
    expect(says(result.lines)).toEqual([]);
    expect(result.lines.join('\n')).toContain('HTTP 404, expected 200');
  });

  it('keeps an earlier fault when the protection starts only at the files', async () => {
    // Why: the protection may wake up in the middle of a run.
    const late = (page) => (url) =>
      url.endsWith('.js') ? challenge(url) : url.endsWith('/osm/') ? page(url) : whole(url);
    expect((await run(late(whole), ['/a.js'])).code).toBe(EXIT_BLOCKED);
    expect((await run(late(reply(404)), ['/a.js'])).code).toBe(1);
  });

  it('keeps a fault whose next try meets the protection', async () => {
    // Why: a retry that is kept out has not seen the fault gone.
    for (const broken of ['/tour/edit', '/a.js']) {
      let tries = 0;
      const result = await run(
        (url) =>
          url.endsWith(broken) ? (tries++ === 0 ? reply(404)(url) : challenge(url)) : whole(url),
        ['/a.js'],
      );
      expect(result.code, broken).toBe(1);
      expect(result.lines.join('\n'), broken).toContain('HTTP 404, expected 200');
    }
  });

  it('never calls the files whole when a challenge cut their first round short', async () => {
    // Why: a further try asks only for the files already bad, so those never
    // asked for would pass unseen.
    const files = Array.from({ length: 100 }, (_, index) => `/${index}.js`);
    const seen = new Set();
    const { code } = await run((url) => {
      const isFirst = !seen.has(url);
      seen.add(url);
      if (isFirst && url.endsWith('/0.js')) return reply(404)(url);
      if (isFirst && url.endsWith('/1.js')) return challenge(url);
      return whole(url);
    }, files);
    expect(code).toBe(1);
  });

  it('asks for no further file once one is challenged', async () => {
    // Why: thousands of requests more would only provoke the protection.
    const files = Array.from({ length: 100 }, (_, index) => `/${index}.js`);
    const { code, asked } = await run(
      (url) => (url.endsWith('.js') ? challenge(url) : whole(url)),
      files,
    );
    expect(code).toBe(EXIT_BLOCKED);
    expect(asked.filter((url) => url.endsWith('.js')).length).toBeLessThanOrEqual(8);
  });

  it('calls a site whole without a challenge, its pages opened', async () => {
    // Why: the new way out must not be taken by a healthy site.
    expect(await run(whole, ['/a.js'])).toMatchObject({ code: 0, browsers: 1 });
  });
});
