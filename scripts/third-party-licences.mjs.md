# `scripts/third-party-licences.mjs` - the licences of the bundled libraries

## Purpose

The Vite plugin that puts the licence of every third-party package a build
bundles into the build's output. A production build strips all licence
comments, and MIT, BSD and Apache-2.0 ask for their text in every copy.

Every app with a Vite config uses it, and the blog's page scripts
(`GpsPlusSlamJs_Landing/scripts/blog/designed-page.mjs`).

## Public API

`thirdPartyLicences()` returns the plugin. One call in `plugins` covers the
pages and the workers: its config hook adds a collector to `worker.plugins`
and keeps the app's own.

It writes to `third-party-licenses/` in the output:

- `<name>-LICENSE.txt`: the package's licence file, word for word. `<name>` is
  the npm name with `@` dropped and `/` written as `-`.
- `<name>-NOTICE.txt`: its NOTICE file, where it has one (Apache-2.0, 4(d)).
- `<name>-THIRD-PARTY-NOTICES.txt`: the notices it passes on, where it has such
  a file.
- `sjcl-`, `zlib-`, `web-vitals-`, `zxing-cpp-` and
  `signalsmith-linear-LICENSE.txt`: see "Code inside packages".
- `NOTICE.txt`: the app's own `NOTICE` (from the Vite root, where there is
  one), then every package with version, address, licence and the names of its
  files here, that a package patched by the workspace is modified
  (Apache-2.0, 4(b)), and the code inside packages.

A build without third-party code gets no such folder. When one package is
bundled in two versions, both files carry the version. Two folders of the
same version count once.

`unbundledEntries(notices)` returns the packages of `EMBEDDED` that no given
`NOTICE.txt` lists. The site build calls it with those of every page and fails
when it names one.

The build **fails** when

- a bundled package has no licence file and no entry of its version in
  `WITHOUT_TEXT` (the error names each);
- a bundled package with an entry in `EMBEDDED` has another version than the
  entry was checked against (the error says what to check);
- the bundle holds a virtual module (`\0...`) that is not on the short list of
  the build tools' own: a plugin may inline a library under one. An import with
  a variable in its path has two ids there: Vite's own, and Rolldown's, which
  is the one a build holds.

## Where the list comes from

Never from `package.json`. A package counts when

- a chunk of the page or of a worker holds one of its modules;
- a style sheet of the build is one of its files or imports one (`@import`,
  followed through the app's own style sheets), as the Recorder's do with
  Tailwind and Leaflet;
- a file of the output was copied from it (a WASM binary).

A package inlined into the `dist` of a workspace library (the AppFramework,
`osm-h3`) would be invisible here, so both `config/tsdown.config.ts` set
`onlyBundle: []`, which fails the library's build and names the package.

Vite's own `build.license` (8.2) was not enough: it does not run in worker
builds, does not see a package reached only through a style sheet or as a
file, leaves NOTICE files out, and passes over a package without a licence
text in silence.

## Code inside packages

Some packages hold other authors' code that their licence file does not
mention. No build can see that, so `EMBEDDED` names it **by hand**, with the
texts the package lacks in `third-party-licenses/` at the repository root:

- zip.js: SJCL and zlib; `@adobe/spz`: Zstandard and zlib; `@sentry/browser-utils`: web-vitals; zxing-wasm:
  zxing-cpp; `qrcode`: QRCode for JavaScript;
- Rapier and Spark: the Rust crates their WebAssembly names.

Each entry has the package version it was `checked` against. After an update
the plugin's tests (by the lockfile) and the builds of the apps fail until
someone has looked at the package again and raised it. A package no page
bundles any more fails the site build.

**Look for such code when a package is added:** nothing fails when an entry was
never written.

## Packages that ship no text

An npm release may name its licence and lack the text (`signalsmith-stretch`).
`WITHOUT_TEXT` lists those, each with the version it was `checked` against; the
text, copied from the package's own source, is in `third-party-licenses/` at the
repository root as `<name>-LICENSE.txt`. The entry also names other code inside
the package, as `EMBEDDED` does. The site build does not ask for an entry that
no page bundles; the plugin's tests fail when the package is not installed.

## Invariants & assumptions

- The project's own packages (`gps-plus-slam-*`, `osm-h3`) are not third-party:
  no licence of theirs is copied, only the third-party notices they pass on. A
  workspace package is bundled from its own folder; it is looked at only when
  that folder holds a `THIRD-PARTY-NOTICES.txt`.
- Libraries a page loads from a CDN at run time are not in the bundle and not
  listed.
- Nothing links to the folder, and no page fetches from it. The dev server
  does not serve it.

## Example

```ts
import { thirdPartyLicences } from '../scripts/third-party-licences.mjs';

export default defineConfig({ plugins: [thirdPartyLicences()] });
```

## Tests

- `third-party-licences.test.mjs`: each rule above, in real Vite builds of
  small apps.
- `tests/repo-config/third-party-licences-everywhere.test.js`: no Vite config
  goes without the plugin, and the site build requires the files of every app.
- `tests/repo-config/built-libraries-inline-no-package.test.js`: every library
  consumed through `dist` refuses to inline a package.
- `GpsPlusSlamJs_TourViewer/src/app-bundle.test.ts`: the chunks of the largest
  app's real pages against the files served (not its workers').
