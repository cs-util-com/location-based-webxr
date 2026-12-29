# `splat/live/index.html` - a splat that gets sharper while one looks at it

## Purpose

A test version of the splat page as one live 3D view (`src/splat-live/`), linked from
nothing and not for search engines. A Vite build entry (`vite.config.ts`), moved to
`/splat/live/` by `scripts/splat-pages-deploy.mjs`. What it does and its switches: the
package's `README.md`.

## Head

- Its Content-Security-Policy is the viewer page's plus workers from this site
  (`worker-src blob: 'self'`), which train and line up the photos, and `blob:`
  pictures. No other host: the trainer is a copy on this site.
- `noindex`, `color-scheme`, an empty icon.

## Tests

`tests/repo-config/build-site-wiring.test.js` and `legal-page.test.js`,
`scripts/splat-pages-deploy.test.mjs`, `playwright-tests/splat-live-return.spec.js` (a run
that comes back after a reload).
