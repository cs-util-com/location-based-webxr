# `scripts/check-site.mjs` - is a deployed copy of the site whole?

## Purpose

Checks a copy of the site at its address: the preview of a new version before
it goes live, and `https://gps.csutil.com` after. The workflow
`.github/workflows/deploy-site.yml` runs it for both.

## Usage

```bash
node scripts/check-site.mjs https://gps.csutil.com            # its pages
node scripts/check-site.mjs https://gps.csutil.com dist-site  # and every file of that build
```

The second argument is the folder of the build the checked copy was made from.
A copy of another build is red there, since file names carry a hash of their
content. The workflow passes it for a build, and has none for a rollback.

One line per check (`ok` or `BAD` with the reasons). Exit 0: whole; 1: one is
bad; 20: bot protection kept this machine out, so nothing is known.

About 30 seconds for a good site, and 1 to 7 minutes more for the about 4600
files of a build, the longer the fewer of them Cloudflare has cached. Needs the workspace installed and
Playwright's Chromium.

## Public API

- `PATHS` - `[path, status]`: what the sitemap leaves out (pages below an app's
  folder, `/lookdev/`, `/llms.txt`), plus one address that must be a 404.
- `PAGES` - `{ path, shows? }`: opened in a browser; `shows` is a selector that
  has to become visible (the stations of the example tour).
- `siteOrigin(text)` -> the origin. Error for anything but an http(s) address
  without a path, an empty one included.
- `EXIT_BLOCKED` - 20, the exit code when bot protection answered.
- `isChallenge(problem)` -> whether a challenge page answered in place of the
  site: the answer carried the header `cf-mitigated: challenge`.
- `checkSite(origin, files, parts?)` -> the exit code. `parts` (`get`, `wait`,
  `log`, `checkPages`) are replaced by the tests.
- `checkPath(origin, path, expected, get = fetch)` -> the problems, `[]` when
  the status is the expected one. Follows redirects inside the site; one to
  another host is a problem, and so is no answer. Never rejects. Asks with
  `HEAD`, so no file is downloaded.
- `sitemapPagePaths(xml)` -> the path of every `<loc>`, without its host. Error
  when there is none, or one is not an address.
- `readSitemap(origin, get = fetch)` -> `{ paths, problems }` of the copy's own
  `/sitemap.xml`; no paths when there is a problem. Never rejects.
- `builtFilePaths(folder)` -> the address of every file of a build. Error when
  the folder is missing or has no files.
- `checkFiles(origin, paths, tries, wait, get = fetch)` -> a line for each file
  that does not answer 200, 8 requests at a time; each further try asks only for
  the files still bad.
- `pageProblems(entries)` -> of the lines of `createPageDiagnostics`
  (`e2e/page-diagnostics.mjs`) those that make a page bad.
- `withRetries(check, tries, wait)` -> the problems of the last try.
  When a further try meets a challenge page, the problems before it stay.

## Invariants & assumptions

- **A page is bad** when it does not load, has an uncaught error, or a request
  to the site's own host fails or answers 400 or above.
- **Not a problem:** `console.error` (the pages log an outage of a map server
  that way, and Cloudflare's own added scripts are refused there by a page's
  content policy), a request the page cancelled itself, other hosts, and
  Cloudflare's paths under `/cdn-cgi/`.
- **A challenge page is no verdict on the site.** Cloudflare marks each with the
  header `cf-mitigated: challenge`
  ([docs](https://developers.cloudflare.com/cloudflare-challenges/challenge-types/challenge-pages/detect-response/)),
  and its bot protection may answer so to every machine of a data centre. The
  check then retries nothing, leaves out the browser and the files (or the
  rest of them), and says it once. When the challenge starts only in the
  browser, the other pages are still opened, once each. The price: scripts and
  styles may answer normally behind the protection, and a fault in one of them
  is then not seen; the check of the preview has to cover it. A fault seen before the protection
  started stays a fault. Any other problem beside it, a plain 403 included, is still
  exit 1, and the header is printed with any other value. The check never tries
  to get past the challenge.
- Each check is tried 3 times, 10 s apart: a new version reaches Cloudflare's
  locations one after the other.
- **The pages come from the sitemap of the checked copy,** with its host
  replaced by the one checked, so an added or removed app needs no edit here. A
  sitemap that cannot be read or lists no page is a problem.
- `PATHS` and `PAGES` are kept by hand. A page removed from the site has to
  leave them, or the next deploy stops at its preview.
- **Of a build, not asked for:** `_headers`, `_redirects` and `.assetsignore` at
  its root, which Cloudflare reads and does not serve, and source maps, which
  only developer tools load. `index.html` and `.html` are left off an address,
  as Cloudflare redirects to the one without.
- WebGL runs in software, so nothing here says how fast or how good a page
  looks.
- Playwright comes from the TourViewer package; the workspace root has none.

## Tests

- `scripts/check-site.test.mjs`: statuses, redirects, no answer, the sitemap,
  the files of a build and how they are asked for, what counts as a problem of a
  page, the retries, the refused addresses, and challenge pages: alone, beside
  a real fault, and starting in the middle of a run.
- `scripts/check-site.property.test.mjs`: `siteOrigin`, `withRetries`,
  `checkFiles` and `pageProblems` for any input.

The browser part runs only against a real site.
