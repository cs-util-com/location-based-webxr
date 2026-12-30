# `scripts/splat-pages-deploy.mjs` - the splat page at its own address

## Purpose

The page that makes and shows a splat is an entry of the Tour Viewer's build,
because it shares its code, but it is served at `/splat/`. This step of
`scripts/build-site.mjs` moves its HTML file there. A second build at another base would ship the shared code
twice.

## Public API

- `moveSplatPages({ siteDir })` - moves `tour/splat/` to `splat/` under
  `siteDir`. Throws when the page is missing, when the folder holds
  any other file, or when `splat/` exists already.

## Invariants & assumptions

- **Why moving the HTML is enough:** the build's base is `/tour/`, so every
  script, stylesheet, preload and worker address in it is root-absolute under
  `/tour/assets/`. The page does not read its own path.
- **What visitors stored survives:** browser storage belongs to the origin, not
  to the path.
- Nothing stays at the old address: a file there would answer before the site
  worker, which forwards it (`GpsPlusSlamJs_SiteWorker/src/site-worker.ts`).
- In the package's own dev server the page is at the same
  address already.

## Example

```js
moveSplatPages({ siteDir: distSite }); // right after the Tour Viewer build
```

## Tests

`scripts/splat-pages-deploy.test.mjs`: the page moved and nothing else, a
missing page and a foreign file refused. `tests/repo-config/build-site-wiring.test.js`
holds the order: build, move, then the check of the moved page.
