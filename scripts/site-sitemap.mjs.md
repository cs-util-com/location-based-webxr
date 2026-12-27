# `scripts/site-sitemap.mjs` - the sitemap of the deployed site

## Purpose

Writes `dist-site/sitemap.xml`: every page the site build deploys, as an
absolute URL on `https://gps.csutil.com`. `robots.txt` names it beside the
blog's own sitemap, so a crawler learns about every app page, not only the
ones it reaches through the landing page's links. The site build
(`build-site.mjs`) calls it after its last build step.

## Public API

- `SITE_ORIGIN` - `"https://gps.csutil.com"`, the origin every URL is
  written on.
- `sitemapPaths(siteDir)` -> `["/", ...]`: the root first, then every
  folder directly under `siteDir` that holds an `index.html`, as
  `/<name>/`, sorted; `assets/`, `lookdev/` and `globe-assets/` are left
  out. Error when `siteDir` has no `index.html` (the root page is missing).
- `sitemapXml(paths)` -> the sitemaps.org 0.9 document, one `<url><loc>`
  per path, in the order given. Error for a path that is not a
  root-absolute folder path of letters, digits, `_`, `.` and `-` (such as
  `recorder/`, `/recorder` or `/a&b/`).
- `writeSiteSitemap({ siteDir })` -> the paths written: writes
  `<siteDir>/sitemap.xml` from the two above.
- `assertSitemapCurrent({ siteDir })`: the build's last step. Error when
  `sitemap.xml` is missing or no longer equals what the tree gives now (a
  step wrote pages after the sitemap), naming the pages the tree has.

## Invariants & assumptions

- **The list is the build's output, not a hand-kept list:** an app the
  build adds is listed without an edit here. The cost is the reverse: a
  new top-level folder with an `index.html` that is not a visitor page
  (another developer tool) is listed until it is added to the excluded
  names.
- Only the top level counts: secondary pages inside an app (the
  recorder's `ar-hittest-test.html`) are not listed.
- No `lastmod`: the build cannot tell when a page's content changed, and a
  date that moves with every deploy teaches crawlers to ignore it.
- The path check also keeps every URL free of characters XML would have
  to escape, so the output needs no escaping.

## Examples

```js
const pages = writeSiteSitemap({ siteDir: distSite });
// ['/', '/blog/', '/legal/', '/minimal/', '/osm/', '/physics/',
//  '/qr-demo/', '/recorder/', '/splat/', '/starter/', '/tour/',
//  '/wayfinding/']
```

## Tests

`scripts/site-sitemap.test.mjs` (the root vitest config's
`scripts/*.test.mjs`): on a temp tree shaped like the build's output,
every app folder, `/`, `/blog/` and `/legal/` listed once and the
developer folders not; a new app listed unasked; a folder without an index
page skipped; a tree without a root page refused; the exact XML for two
paths, its tags balanced; the refused paths; the written file's URLs
all absolute https on the production origin; and the check passing right
after the write, failing for a page folder added later and for no sitemap. Where it is called in the
build is pinned by `tests/repo-config/build-site-wiring.test.js`.
