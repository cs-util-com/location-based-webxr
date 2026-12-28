# `scripts/check-site.mjs` - is a deployed copy of the site whole?

## Purpose

Checks a copy of the site at its address: the preview of a new version before
it goes live, and `https://gps.csutil.com` after. The workflow
`.github/workflows/deploy-site.yml` runs it for both.

## Usage

```bash
node scripts/check-site.mjs https://gps.csutil.com
```

One line per check (`ok` or `BAD` with the reasons); exit 1 when one is bad.
About 30 seconds for a good site. Needs the workspace installed and
Playwright's Chromium.

## Public API

- `PATHS` - `[path, status]`: every page, plus one address that must be a 404.
- `PAGES` - `{ path, shows? }`: opened in a browser; `shows` is a selector that
  has to become visible (the stations of the example tour).
- `siteOrigin(text)` -> the origin. Error for anything but an http(s) address
  without a path, an empty one included.
- `checkPath(origin, path, expected, get = fetch)` -> the problems, `[]` when
  the status is the expected one. Follows redirects inside the site; one to
  another host is a problem, and so is no answer. Never rejects.
- `pageProblems(entries)` -> of the lines of `createPageDiagnostics`
  (`e2e/page-diagnostics.mjs`) those that make a page bad.
- `withRetries(check, tries, wait)` -> the problems of the last try.

## Invariants & assumptions

- **A page is bad** when it does not load, has an uncaught error, or a request
  to the site's own host fails or answers 400 or above.
- **Not a problem:** `console.error` (the pages log an outage of a map server
  that way, and Cloudflare's own added scripts are refused there by a page's
  content policy), a request the page cancelled itself, other hosts, and
  Cloudflare's paths under `/cdn-cgi/`.
- Each check is tried 3 times, 10 s apart: a new version reaches Cloudflare's
  locations one after the other.
- The two lists are kept by hand. A page removed from the site has to leave
  them, or the next deploy stops at its preview; a page added is checked only
  once it stands here.
- WebGL runs in software, so nothing here says how fast or how good a page
  looks.
- Playwright comes from the TourViewer package; the workspace root has none.

## Tests

`scripts/check-site.test.mjs`: statuses, redirects, no answer, what counts as a
problem of a page, the retries, the refused addresses. The browser part runs
only against a real site.
