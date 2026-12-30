# `splat/index.html` - a splat that gets sharper while one looks at it

## Purpose

The page that makes a splat, at `/splat/`: one live 3D view (`src/splat-live/`) from the
chosen recording to the saved file, and any splat that was saved. The start page of the site links to it. A Vite build
entry (`vite.config.ts`), moved to its address by `scripts/splat-pages-deploy.mjs`. What
it does and its switches: the package's `README.md`.

## Head

- Its Content-Security-Policy lets in what drawing splats needs
  (`src/splat-view/splat-layer.ts.md`, "Under a content security policy"), workers from
  this site (`worker-src blob: 'self'`), which train and line up the photos, and `blob:`
  pictures. One other host, in `connect-src`: the one that takes the error reports. The
  trainer is a copy on this site. A saved splat needs
  nothing beyond what the live view draws with already.
- A `description`, the canonical address `https://gps.csutil.com/splat/`, the Open Graph
  tags of a link preview, and no `robots` tag: the page is in the site's sitemap. No
  `og:url`: it would drop the settings a shared address carries.
- `color-scheme`, an empty icon, the title "Make a splat".

## Privacy link

A fixed link to `/legal/#privacy-splat` in the static markup, hidden while the view, or a
saved splat on its way into it, is shown.

The switch "Send error reports" stands beside it, filled by the page's
`monitor-start.ts`.

## Tests

`playwright-tests/splat-live.spec.js` (the page opens under its policy and asks no other
host), `playwright-tests/splat-live-return.spec.js` (a run that comes back after a reload),
`playwright-tests/splat-open-saved.spec.js` (a saved splat),
`tests/repo-config/build-site-wiring.test.js` (its policy names no other host than the reports'),
`site-search-metadata.test.js` and `legal-page.test.js`,
`scripts/splat-pages-deploy.test.mjs`.
