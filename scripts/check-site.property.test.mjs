// Why these tests matter: the unit cases pin the known inputs; these pin the
// rules for any input. An address read wrongly checks another site, a retry
// that stops early or never fails a good deploy or hangs a bad one, and a
// filter that drops an unknown line calls a broken page whole.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { pageProblems, siteOrigin, withRetries } from './check-site.mjs';

const origins = fc
  .tuple(
    fc.constantFrom('http', 'https'),
    fc.domain(),
    fc.option(fc.integer({ min: 1024, max: 65535 })),
  )
  .map(([scheme, host, port]) => `${scheme}://${host}${port === null ? '' : `:${port}`}`);

describe('siteOrigin, for any address', () => {
  it('gives the origin, with or without the slash at its end', () => {
    // Why: every checked address is this origin plus a path; a slash left at
    // its end would ask for `//tour/`.
    fc.assert(
      fc.property(origins, (origin) => {
        expect(siteOrigin(origin)).toBe(origin);
        expect(siteOrigin(`${origin}/`)).toBe(origin);
      }),
    );
  });

  it('refuses an address with anything after the host', () => {
    // Why: the part cut off silently may be the very copy that was meant.
    const rest = fc
      .tuple(fc.constantFrom('/', '/?', '/#'), fc.stringMatching(/^[a-z0-9]{1,8}$/))
      .map((parts) => parts.join(''));
    fc.assert(
      fc.property(origins, rest, (origin, tail) => {
        expect(() => siteOrigin(origin + tail)).toThrow('address of the site');
      }),
    );
  });

  it('gives a plain http(s) origin or throws its own error, for any text', () => {
    // Why: the text comes from the output of another tool.
    fc.assert(
      fc.property(fc.oneof(fc.string(), fc.webUrl()), (text) => {
        let origin;
        try {
          origin = siteOrigin(text);
        } catch (error) {
          expect(String(error)).toContain('is not the address of the site');
          return;
        }
        expect(origin).toMatch(/^https?:\/\/[^/?#]+$/);
        expect(siteOrigin(origin)).toBe(origin);
      }),
    );
  });
});

describe('withRetries, for any run of results', () => {
  it('stops at the first good try or the last one, and waits only between tries', async () => {
    // Why: a try too few fails a deploy that only needed time, one too many or
    // a wait after the end holds up the way back.
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.array(fc.string(), { maxLength: 2 }), { minLength: 1, maxLength: 6 }),
        async (results) => {
          const log = [];
          let next = 0;
          const problems = await withRetries(
            async () => {
              log.push('try');
              return results[next++];
            },
            results.length,
            async () => log.push('wait'),
          );
          const firstGood = results.findIndex((result) => result.length === 0);
          const used = firstGood === -1 ? results.length : firstGood + 1;
          expect(problems).toBe(results[used - 1]);
          expect(log.join(' ')).toBe(Array(used).fill('try').join(' wait '));
        },
      ),
    );
  });
});

describe('pageProblems, for any lines of the browser', () => {
  const harmless = fc.oneof(
    fc.string().map((text) => `console.error: ${text}`),
    fc.webPath().map((path) => `request failed: net::ERR_ABORTED https://site.test${path}`),
    fc.webPath().map((path) => `HTTP 403: https://site.test/cdn-cgi/${path}`),
  );
  const harmful = fc.oneof(
    fc.stringMatching(/^[\w .]*$/).map((text) => `uncaught: ${text}`),
    fc
      .tuple(fc.integer({ min: 400, max: 599 }), fc.stringMatching(/^[\w.]+$/))
      .map(([status, file]) => `HTTP ${status}: https://site.test/assets/${file}`),
    fc
      .stringMatching(/^[\w.]+$/)
      .map((file) => `request failed: net::ERR_FAILED https://site.test/assets/${file}`),
  );

  it('keeps every harmful line, in order, and none of the harmless ones', () => {
    // Why: one harmful line lost among map-server noise is a broken page live.
    const lines = fc.array(
      fc.oneof(
        harmless.map((line) => ({ line, isBad: false })),
        harmful.map((line) => ({ line, isBad: true })),
      ),
    );
    fc.assert(
      fc.property(lines, (entries) => {
        expect(pageProblems(entries.map(({ line }) => line))).toEqual(
          entries.filter(({ isBad }) => isBad).map(({ line }) => line),
        );
      }),
    );
  });
});
