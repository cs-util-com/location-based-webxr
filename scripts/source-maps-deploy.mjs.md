# `scripts/source-maps-deploy.mjs` - no uploaded source map in the deploy

## Purpose

Every app of the site builds source maps only when `SENTRY_AUTH_TOKEN` is set:
it uploads them to the error service and deletes them from its output folder
afterwards (`GpsPlusSlamJs_AppFramework/scripts/sentry-vite-plugins.mjs`). The
upload plugin only logs a failed delete, so without this check such a build
stays green and deploys the maps. `scripts/build-site.mjs` calls it after the
last app is built.

## Public API

- `assertNoSourceMapsDeployed({ siteDir })` - throws when a `*.map` file is
  left at any depth under `siteDir`, naming every such file, or when no page
  is built there (a check of nothing must not pass). With or without the token.

## Invariants & assumptions

- The whole folder is checked and no list of apps kept: the start page is built
  at the site's root, beside the folders of the others.
- It runs before the blog and the look-dev pages are added, which build no maps.
- `tests/repo-config/source-map-free-apps.test.js` fails on an app whose Vite
  config does not upload its maps, and on one built after the check.

## Example

```js
assertNoSourceMapsDeployed({ siteDir: distSite });
```

## Tests

`scripts/source-maps-deploy.test.mjs`, on temp folders: green without maps, red
with one at any depth, at the site's root, and with nothing built.
`tests/repo-config/build-site-wiring.test.js` pins that `build-site.mjs` calls
it.
