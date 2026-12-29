# `scripts/splat-pages-deploy.mjs` - the splat pages at their own address

## Purpose

The page that makes a splat, the page that shows one and the live test page are entries of the
Tour Viewer's build, because they share its code, but they are served at
`/splat/`, `/splat/view/` and `/splat/live/`. This step of `scripts/build-site.mjs` moves their
HTML files there. A second build at another base would ship the shared code
twice.

## Public API

- `moveSplatPages({ siteDir })` - moves `tour/splat/` to `splat/` under
  `siteDir`. Throws when one of the pages is missing, when the folder holds
  any other file, or when `splat/` exists already.

## Invariants & assumptions

- **Why moving the HTML is enough:** the build's base is `/tour/`, so every
  script, stylesheet, preload and worker address in it is root-absolute under
  `/tour/assets/`. The first two pages link to each other by a relative address
  (`view/`), and neither reads its own path.
- **What visitors stored survives:** browser storage, and the channel that hands
  a walk from one page to the other, belong to the origin, not to the path.
- Nothing stays at the old address: a file there would answer before the site
  worker, which forwards it (`GpsPlusSlamJs_SiteWorker/src/site-worker.ts`).
- In the package's own dev server the pages are at the same
  addresses already.

## Example

```js
moveSplatPages({ siteDir: distSite }); // right after the Tour Viewer build
```

## Tests

`scripts/splat-pages-deploy.test.mjs`: all pages moved and nothing else, a
missing page and a foreign file refused. `tests/repo-config/build-site-wiring.test.js`
holds the order: build, move, then the checks of the moved pages.
