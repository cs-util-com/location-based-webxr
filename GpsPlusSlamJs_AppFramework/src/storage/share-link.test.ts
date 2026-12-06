import { describe, expect, it } from 'vitest';

import { normalizeShareUrl } from './share-link.js';

/**
 * Why these tests matter: users paste the share link their cloud service put
 * on the clipboard, not the provider's raw download URL. Each rewrite here is
 * the difference between a working range-read and an HTML preview page
 * reaching a zip/archive parser as "corrupt". Equally load-bearing: anything
 * that is not a recognized share page must pass through byte-identical, or
 * this layer would corrupt direct URLs and proxy URLs that already work.
 */

describe('normalizeShareUrl — Dropbox', () => {
  it('rewrites an scl share link to the content host and drops dl=', () => {
    expect(
      normalizeShareUrl(
        'https://www.dropbox.com/scl/fi/abc123/recording.zip?rlkey=k42&st=xy&dl=0'
      )
    ).toBe(
      'https://dl.dropboxusercontent.com/scl/fi/abc123/recording.zip?rlkey=k42&st=xy'
    );
  });

  it('rewrites a legacy /s/ share link', () => {
    expect(
      normalizeShareUrl('https://www.dropbox.com/s/abc/recording.zip?dl=0')
    ).toBe('https://dl.dropboxusercontent.com/s/abc/recording.zip');
  });

  it('leaves a Dropbox folder link untouched (no single-file raw form)', () => {
    const folder = 'https://www.dropbox.com/scl/fo/abc/folder?rlkey=k';
    expect(normalizeShareUrl(folder)).toBe(folder);
  });
});

describe('normalizeShareUrl — GitHub', () => {
  it('rewrites a blob page to raw.githubusercontent.com', () => {
    expect(
      normalizeShareUrl(
        'https://github.com/user/repo/blob/main/a/recording.zip'
      )
    ).toBe('https://raw.githubusercontent.com/user/repo/main/a/recording.zip');
  });

  it('rewrites a /raw/ link the same way', () => {
    expect(
      normalizeShareUrl('https://github.com/user/repo/raw/main/recording.zip')
    ).toBe('https://raw.githubusercontent.com/user/repo/main/recording.zip');
  });
});

describe('normalizeShareUrl — Google Drive', () => {
  it('uses the Range+CORS-capable drive/v3 URL when an API key is given', () => {
    expect(
      normalizeShareUrl(
        'https://drive.google.com/file/d/ID42/view?usp=sharing',
        {
          googleDriveApiKey: 'KEY',
        }
      )
    ).toBe('https://www.googleapis.com/drive/v3/files/ID42?alt=media&key=KEY');
  });

  it('uses the usercontent confirm=t form without a key (Range + CORS, no interstitial)', () => {
    expect(normalizeShareUrl('https://drive.google.com/open?id=ID42')).toBe(
      'https://drive.usercontent.google.com/download?id=ID42&export=download&confirm=t'
    );
  });

  it('extracts the id from a uc?id= link too', () => {
    expect(
      normalizeShareUrl('https://drive.google.com/uc?id=ID42&export=view')
    ).toBe(
      'https://drive.usercontent.google.com/download?id=ID42&export=download&confirm=t'
    );
  });

  // Why this test matters (PR #357 review): searchParams.get returns the
  // DECODED value, so an id carrying encoded '&'/'=' used to smuggle extra
  // query parameters into the rewritten URL. It must stay one opaque value.
  it('keeps a hostile id opaque instead of smuggling query parameters', () => {
    const out = normalizeShareUrl(
      'https://drive.google.com/uc?id=ID42%26export%3Dview'
    );
    expect(out).toBe(
      'https://drive.usercontent.google.com/download?id=ID42%26export%3Dview&export=download&confirm=t'
    );
    // The rewritten URL parses back to the SAME single id.
    expect(new URL(out).searchParams.get('id')).toBe('ID42&export=view');
  });
});

describe('normalizeShareUrl — Google Drive via the CORS proxy', () => {
  // Why these tests matter (drive-proxy plan Rev 2, 2026-08-26): the
  // usercontent form 403s every real browser fetch (Sec-Fetch-Site
  // sniffing, verified 2026-08-25), so the proxy is the first Drive path
  // that actually works keyless in a browser. The precedence and the
  // URL-building rules here each answer a named review finding.
  const proxy = 'https://gps.csutil.com/api/drive-proxy';

  it('rewrites a share link to the proxy when corsProxyBaseUrl is set', () => {
    expect(
      normalizeShareUrl('https://drive.google.com/file/d/ID42/view', {
        corsProxyBaseUrl: proxy,
      })
    ).toBe(`${proxy}?id=ID42`);
  });

  it('prefers the proxy over an API key when both are configured', () => {
    // Review finding 7: an explicitly configured proxy is the deliberate,
    // observable choice — a later-added key must not silently switch Drive
    // onto the never-live-verified drive/v3 endpoint.
    expect(
      normalizeShareUrl('https://drive.google.com/file/d/ID42/view', {
        corsProxyBaseUrl: proxy,
        googleDriveApiKey: 'KEY',
      })
    ).toBe(`${proxy}?id=ID42`);
  });

  it('keeps a hostile id one opaque value in the proxy URL too', () => {
    const out = normalizeShareUrl(
      'https://drive.google.com/uc?id=ID42%26export%3Dview',
      { corsProxyBaseUrl: proxy }
    );
    expect(new URL(out).searchParams.get('id')).toBe('ID42&export=view');
  });

  it('survives a proxy base that already carries a query', () => {
    // Review finding 12: string concatenation would produce "…?v=1?id=…".
    expect(
      normalizeShareUrl('https://drive.google.com/file/d/ID42/view', {
        corsProxyBaseUrl: 'https://proxy.example/p?v=1',
      })
    ).toBe('https://proxy.example/p?v=1&id=ID42');
  });

  it('accepts a RELATIVE proxy base, the form its own JSDoc documents', () => {
    // Why this test matters: `corsProxyBaseUrl`'s doc names `/api/drive-proxy`
    // — a same-origin path — and `new URL('/api/drive-proxy')` THROWS. The
    // TypeError escaped this module and `openRemoteArchive` with it, against
    // a sidecar promising "never throws" (PR #375 review). The result must
    // stay relative too: rewriting it to some absolute origin would send the
    // fetch somewhere the caller never configured.
    expect(
      normalizeShareUrl('https://drive.google.com/file/d/ID42/view', {
        corsProxyBaseUrl: '/api/drive-proxy',
      })
    ).toBe('/api/drive-proxy?id=ID42');
  });

  it('keeps a relative proxy base relative even when it carries a query', () => {
    expect(
      normalizeShareUrl('https://drive.google.com/file/d/ID42/view', {
        corsProxyBaseUrl: '/api/drive-proxy?v=2',
      })
    ).toBe('/api/drive-proxy?v=2&id=ID42');
  });

  it('falls through instead of throwing when the proxy base is unparseable', () => {
    // The documented contract is "never throws". A misconfigured proxy must
    // degrade to the next precedence tier, not take share-link normalisation
    // down with it.
    expect(() =>
      normalizeShareUrl('https://drive.google.com/file/d/ID42/view', {
        corsProxyBaseUrl: 'http://',
      })
    ).not.toThrow();
  });

  it('rewrites a directly-pasted usercontent link to the proxy', () => {
    // Review finding 8: this is the exact URL this app itself produced for
    // keyless Drive — and the one proven browser-blocked. Bookmarked or
    // re-shared copies must benefit from the proxy too.
    expect(
      normalizeShareUrl(
        'https://drive.usercontent.google.com/download?id=ID42&export=download&confirm=t',
        { corsProxyBaseUrl: proxy }
      )
    ).toBe(`${proxy}?id=ID42`);
  });

  it('passes a usercontent link through untouched when no proxy is set', () => {
    const raw =
      'https://drive.usercontent.google.com/download?id=ID42&export=download&confirm=t';
    expect(normalizeShareUrl(raw)).toBe(raw);
  });

  it('passes a usercontent link through BYTE-identical: odd param order and extras survive', () => {
    // Milestone review finding 6: routing usercontent through the Drive
    // normalizer re-canonicalized it (fixed param order, extras like
    // authuser dropped) — silently changing the local-cache key for a URL
    // that already worked. Without a proxy this host must be untouchable.
    const odd =
      'https://drive.usercontent.google.com/download?export=download&id=ID42&authuser=0';
    expect(normalizeShareUrl(odd)).toBe(odd);
  });

  it('does NOT let an API key alone switch a usercontent link onto drive/v3', () => {
    // Same finding: the inverted precedence protects SHARE links from a
    // later-added key, and a pasted usercontent link deserves the same —
    // drive/v3 is the endpoint the 0757 doc records as never live-verified.
    const raw =
      'https://drive.usercontent.google.com/download?id=ID42&export=download&confirm=t';
    expect(normalizeShareUrl(raw, { googleDriveApiKey: 'KEY' })).toBe(raw);
  });

  it('passes an id-less usercontent URL through untouched', () => {
    const noId =
      'https://drive.usercontent.google.com/download?export=download';
    expect(normalizeShareUrl(noId, { corsProxyBaseUrl: proxy })).toBe(noId);
  });
});

describe('normalizeShareUrl - the production proxy spelled absolutely', () => {
  // Why these tests matter: a printed code may carry the production proxy
  // as a full address (`https://gps.csutil.com/api/drive-proxy?id=X`). On a
  // branch or commit preview the configured base is the page's own relative
  // proxy, and production's proxy refuses a preview origin by its CORS rule,
  // so fetching that address as printed fails there while production and dev
  // hosts read it. Rewriting it onto the configured base makes the same code
  // work everywhere; every other address must keep passing through.
  const ownProxy = '/api/drive-proxy';
  const production = 'https://gps.csutil.com/api/drive-proxy';

  it.each([
    `${production}?id=ID42`,
    `${production}?id=ID42&v=2`,
    `${production}?v=2&id=ID42`,
    'https://GPS.CSUTIL.COM/api/drive-proxy?id=ID42',
    'https://gps.csutil.com:443/api/drive-proxy?id=ID42',
  ])('rewrites %s onto a relative proxy base', (printed) => {
    expect(normalizeShareUrl(printed, { corsProxyBaseUrl: ownProxy })).toBe(
      '/api/drive-proxy?id=ID42'
    );
  });

  it('rewrites onto an absolute proxy base too (a dev host)', () => {
    // The proxy reads `id` alone, so extra keys are dropped on the way.
    expect(
      normalizeShareUrl(`${production}?v=2&id=ID42`, {
        corsProxyBaseUrl: production,
      })
    ).toBe(`${production}?id=ID42`);
  });

  it('keeps a hostile id one opaque value', () => {
    const printed = `${production}?id=${encodeURIComponent('ID42&export=view')}`;
    const out = normalizeShareUrl(printed, { corsProxyBaseUrl: ownProxy });
    expect(out.startsWith('/api/drive-proxy?id=')).toBe(true);
    expect(new URL(out, 'https://page.example').searchParams.get('id')).toBe(
      'ID42&export=view'
    );
  });

  it.each([
    // The site worker routes the exact path only, so these are not proxy
    // addresses anywhere and must not start working on previews alone.
    `${production}/?id=ID42`,
    'https://gps.csutil.com/API/drive-proxy?id=ID42',
    'https://gps.csutil.com/api/drive-proxy/x?id=ID42',
    // No id: nothing to rewrite.
    production,
    `${production}?id=`,
    `${production}?v=2`,
    // Another origin on the production host name.
    'http://gps.csutil.com/api/drive-proxy?id=ID42',
    'https://gps.csutil.com:8443/api/drive-proxy?id=ID42',
    // Other hosts serving the same path are strangers, previews included.
    'https://evil.example/api/drive-proxy?id=ID42',
    'https://gps.csutil.com.evil.example/api/drive-proxy?id=ID42',
    'https://my-branch-gps-plus-slam.csutil.workers.dev/api/drive-proxy?id=ID42',
  ])('passes %s through byte-identical', (printed) => {
    expect(normalizeShareUrl(printed, { corsProxyBaseUrl: ownProxy })).toBe(
      printed
    );
  });

  it('passes it through byte-identical when no proxy is configured', () => {
    for (const base of [undefined, '']) {
      expect(
        normalizeShareUrl(`${production}?v=2&id=ID42`, {
          corsProxyBaseUrl: base,
        })
      ).toBe(`${production}?v=2&id=ID42`);
    }
  });
});

describe('normalizeShareUrl — OneDrive', () => {
  it('maps a new-style (SPO-migrated) link to the personal-content download form', () => {
    expect(
      normalizeShareUrl(
        'https://1drv.ms/u/c/339942fd8b9cbd18/IQCDKvutg2sUSrRXTHO738kbAQTMt--zQW5kalp0hBIEYwA?e=TIPQpU'
      )
    ).toBe(
      'https://my.microsoftpersonalcontent.com/personal/339942fd8b9cbd18/_layouts/15/download.aspx?share=IQCDKvutg2sUSrRXTHO738kbAQTMt--zQW5kalp0hBIEYwA'
    );
  });

  it('wraps a legacy share link in the shares-API content URL', () => {
    const share = 'https://1drv.ms/u/s!AbCdEf';
    const out = normalizeShareUrl(share);
    expect(out).toMatch(
      /^https:\/\/api\.onedrive\.com\/v1\.0\/shares\/u![A-Za-z0-9_-]+\/root\/content$/
    );
    // The token is base64url of the original link — decode and verify.
    const token = /u!([A-Za-z0-9_-]+)\//.exec(out)![1]!;
    expect(atob(token.replaceAll('-', '+').replaceAll('_', '/'))).toBe(share);
  });

  // Why this test matters (D4): `btoa` throws InvalidCharacterError on any
  // character outside Latin-1, so a share link carrying Unicode (a filename in
  // a query, an IDN written out) crashed normalization outright. The shares-API
  // token must be base64url over the UTF-8 BYTES of the link.
  it('encodes a Unicode legacy link as UTF-8 without throwing, round-trip intact', () => {
    const share = 'https://1drv.ms/u/s!AbCdEf?name=T%C3%BCr-Straße';
    const out = normalizeShareUrl(share);

    const token = /u!([A-Za-z0-9_-]+)\//.exec(out)![1]!;
    const padded = token.replaceAll('-', '+').replaceAll('_', '/');
    const bytes = Uint8Array.from(atob(padded), (c) => c.codePointAt(0)!);
    expect(new TextDecoder().decode(bytes)).toBe(share);
  });

  // Why these tests matter (D5): the OneDrive branch used to wrap EVERY URL on
  // its hosts in the shares-API form — including pages that are not share
  // links at all, corrupting URLs the passthrough contract promises to leave
  // byte-identical.
  it.each(['https://1drv.ms/', 'https://onedrive.live.com/about/en-us/'])(
    'passes through the non-share OneDrive URL %s byte-identical',
    (url) => {
      expect(normalizeShareUrl(url)).toBe(url);
    }
  );

  it('wraps an onedrive.live.com redir share link in the shares-API content URL', () => {
    const share = 'https://onedrive.live.com/redir?resid=ABC123!456&authkey=xy';
    const out = normalizeShareUrl(share);
    expect(out).toMatch(
      /^https:\/\/api\.onedrive\.com\/v1\.0\/shares\/u![A-Za-z0-9_-]+\/root\/content$/
    );
  });
});

describe('normalizeShareUrl — passthrough', () => {
  it.each([
    'https://raw.githubusercontent.com/u/r/main/recording.zip',
    'https://dl.dropboxusercontent.com/scl/fi/abc/recording.zip?rlkey=k',
    'https://my-worker.workers.dev/?u=https%3A%2F%2Fexample.com%2Frecording.zip',
    '/recording-proxy?u=https%3A%2F%2Fexample.com%2Frecording.zip',
    'http://127.0.0.1:4173/ranges-ok/recording.zip',
    'not a url at all',
  ])('returns %s byte-identical', (url) => {
    expect(normalizeShareUrl(url)).toBe(url);
  });
});
