# `scripts/build-site.mjs` — combined multi-app deploy build

## Purpose

Builds the public surfaces of the `gps.csutil.com` deployment into one
output directory (`dist-site/`) that Cloudflare serves as static assets:

- `dist-site/index.html` + `dist-site/assets/` — the Landing app
  (`GpsPlusSlamJs_Landing`, a Vite build at `base=/`).
- `dist-site/legal/` - the site-wide legal notice and privacy page, the
  Landing app's second Vite entry (`GpsPlusSlamJs_Landing/legal/index.html`).
- `dist-site/recorder/` — `GpsPlusSlamJs_RecorderApp`, built with `base=/recorder/`.
- `dist-site/starter/` — `GpsPlusSlamJs_AnchorStarter`, built with `base=/starter/`.
- `dist-site/minimal/` — `GpsPlusSlamJs_MinimalExample`, built with `base=/minimal/`.
- `dist-site/tour/` — `GpsPlusSlamJs_TourViewer`, built with `base=/tour/`.
- `dist-site/splat/` - three pages of the Tour Viewer's build, make a splat and
  (`splat/view/`) look at one, and the live test page (`splat/live/`), moved out of `tour/` with their scripts left in
  `tour/assets/` (`scripts/splat-pages-deploy.mjs`).
- `dist-site/qr-demo/` — `GpsPlusSlamJs_QrTrackingDemo`, built with `base=/qr-demo/`.
- `dist-site/physics/` — `GpsPlusSlamJs_PhysicsDemo`, built with `base=/physics/`.
- `dist-site/wayfinding/` — `GpsPlusSlamJs_WayfindingHudDemo`, built with
  `base=/wayfinding/`.
- `dist-site/osm/` — `GpsPlusSlamJs_OsmDemo`, built with `base=/osm/` (a map
  beside a three.js scene, not an AR app).
- `dist-site/blog/` — the project wiki rendered to static HTML (not a Vite app).
- `dist-site/lookdev/` — the design system's no-build 3D look-dev page
  (`GpsPlusSlamJs_DesignSystem/build-lookdev.mjs`); deployed for phone
  previews, not linked from the landing page.
- `dist-site/globe-assets/` - the Globe package's imagery
  (`GpsPlusSlamJs_Globe/assets`, its `.md` notes left out), ONE copy at
  the site root, because the Globe asks for it by root-absolute paths: the
  Tour Viewer's editor on the globe view and the look-dev labs share it
  (`scripts/globe-assets-deploy.mjs`). About 2 736 files, 12.58 MB.
- `dist-site/sitemap.xml` - every page above as an absolute URL on
  `https://gps.csutil.com`, written last from the folders the build made
  (`scripts/site-sitemap.mjs`); `lookdev/` and `globe-assets/` are left
  out.
- `dist-site/robots.txt`, `llms.txt`, `favicon.ico` - the Landing app's
  `public/` files, which crawlers and browsers ask the site root for by
  name. `robots.txt` names both sitemaps (this one and the blog's).

Invoked via the root script `pnpm run build:site`. This is the command the
Cloudflare Git integration runs.

## Public API

CLI only: `node scripts/build-site.mjs` (no arguments). Exits non-zero if any
sub-build fails or any post-build assertion fails.

## Behaviour / steps

1. Wipe and recreate `dist-site/`.
2. Typecheck + `vite build` the **Landing app FIRST** with `--base=/
   --outDir <dist-site>` (no `--emptyOutDir`: the root was just cleaned).
3. Build the two workspace libraries once (`pnpm run build:framework`, then
   `pnpm run build:osm`): consumers resolve both through `dist`.
4. Typecheck + `vite build` each subpath app (recorder, starter, tour,
   minimal, qr-demo, physics, wayfinding, osm) with
   `--base=/<sub>/ --outDir <dist-site/sub> --emptyOutDir`, asserting no bare
   root-absolute URLs after each. After the tour the splat pages move to
   `splat/` and are checked there against `/tour/`, where their scripts are.
5. Build `blog/` from the project **wiki repository** (not a Vite app — see
   `GpsPlusSlamJs_Landing/scripts/blog/`); it depends on nothing else in the
   tree.
6. Build `lookdev/` with the design system's `buildLookdev` (no Vite), with
   the same no-bare-absolute-URL assertion, and `siteRootPrefixes:
   ["/globe-assets/"]` so it neither copies nor rebases the globe's imagery.
6a. Copy the Globe's assets once to `dist-site/globe-assets/`
   (`copyGlobeAssets`), then `assertGlobeAssetsShipped`: the build FAILS
   when a chunk under `tour/` or `lookdev/` names `/globe-assets/` and
   the folder is missing or empty (before this, the deployed editor's globe
   got 404s while every dev-server run was green). That no VISITOR page's
   bundle names the folder is held by the Tour Viewer's
   `src/app-bundle.test.ts`, on the bundle's chunk graph.
6b. Write `dist-site/sitemap.xml` (`writeSiteSitemap`): the root and every
   top-level folder with an `index.html`, except `assets/`, `lookdev/`
   and `globe-assets/`. It runs after every build step, so it sees every
   folder they wrote; an app added to this script is listed unasked.
7. Assert the landing HTML still links every demo app (`/starter/`,
   `/minimal/`, `/qr-demo/`, `/recorder/`, `/physics/`, `/wayfinding/`,
   `/osm/`, `/tour/`, `/tour/edit?start=example`, `/splat/`) and
   `/blog/`, and that every local asset URL it
   references exists (`assertLandingHtml`).
8. Assert the combined tree contains the required files (`assertSiteTree`),
   among them `sitemap.xml`, `robots.txt`, `llms.txt` and `favicon.ico`:
   a crawler file lost from `public/` or a sitemap step that did not run
   fails the deploy instead of 404-ing. Also the `third-party-licenses/NOTICE.txt`
   of every app it built (`LICENCE_SERVING_APPS`): the licences of the bundled
   libraries, written by each app's own Vite build
   (`scripts/third-party-licences.mjs`), at the root for the Landing and under
   `/<app>/` for the others.
   Then assert that every package on that plugin's hand-kept list of code
   inside packages is still bundled by some page
   (`assertEmbeddedCodeListCurrent`); an entry nobody needs fails the build.
9. Assert, as the last step, that `sitemap.xml` still matches the tree
   (`assertSitemapCurrent`): a step added after the sitemap would ship a
   page the sitemap leaves out.

`base` and `outDir` are passed as **CLI flags**, so the committed app vite
configs stay at their `/` + `dist` defaults — local `vite dev` and the USB
debugging workflow are unchanged.

## Invariants & assumptions

- **The landing build must stay FIRST.** It writes into the shared
  `dist-site/` root; building it after the apps would risk clobbering their
  subdirs (and must never use `--emptyOutDir` on the shared root).
- **Each subpath app writes into its own subdir**, so `--emptyOutDir` only
  clears that app's folder; the builds cannot wipe each other.
- **`assertNoBareAbsoluteUrls`** fails the build if any built `href`/`src` points at a
  bare `/...` path not under the app's base. Vite rewrites root-absolute URLs
  inside processed `index.html`, but **not** `<a href>` cross-page links —
  this is exactly how the recorder's `ar-hittest-test.html` link was caught.
  External (`http(s)://`), protocol-relative (`//`), and `data:` URLs are
  ignored. This guard is **vacuous for the landing** (every root-absolute URL
  starts with its base `/`), which is why the landing has its own
  `assertLandingHtml` instead: demo-link presence (the "demos remain
  launchable" requirement) + referenced-asset existence.
- **Site-wide pages are the one exemption** (`SITE_WIDE_PAGES`, today only
  `/legal/`, the legal notice and privacy page built as the Landing app's
  second entry into `dist-site/legal/`). Every app links it by its
  root-absolute path, so the guard accepts exactly those paths (with or
  without a `#section`); `assertSiteTree` requires `legal/index.html` and
  `assertLandingHtml` requires the landing page to link it.
  `tests/repo-config/legal-page.test.js` checks that every app the script
  builds links it.
- **The blog step must fail the build when the wiki is missing or
  unreachable.** It is deliberately not wrapped in a `try`/`catch`: emitting an
  empty `/blog/` and deploying it over a working one would unpublish every
  article at once, behind a green build. `assertSiteTree` therefore also
  requires `blog/index.html` and `blog/sitemap.xml` — the index renders even
  with nothing published, so its absence means the step did not run at all.
- **The blog's markdown comes from a second repository.** On a developer
  machine it is the sibling checkout `../location-based-webxr.wiki`; on a build
  host with no checkout it is a shallow clone of the public wiki repo, which
  needs no credentials. Precedence lives in `scripts/blog/wiki-source.mjs`.
- **`dist-site/` is gitignored** and only produced in CI / locally on demand.
- Runs identically on Windows/Linux/CI (pure Node, no shell-specific logic; a
  shell is only used to resolve `pnpm`/`pnpm.cmd` on Windows).

## Examples

```bash
cd location-based-webxr
pnpm run build:site
# Serve and click through landing -> /starter/ -> /recorder/:
npx serve dist-site   # or any static server
```

## Tests

`scripts/source-maps-deploy.test.mjs` - with `SENTRY_AUTH_TOKEN` set, a
source map left under `tour/` or `osm/` (whose builds upload and delete
their maps) fails the build; see `scripts/source-maps-deploy.mjs.md`.

`scripts/splat-csp-deploy.test.mjs` - the splat trainer page's content
security policy as built: equal to the source page's, before every script
and link, no inline or foreign script, and every Splat.js address the
trainer worker names allowed by `script-src`; see
`scripts/splat-csp-deploy.mjs.md`. The check itself
(`assertSplatPolicyShipped`) runs once the splat pages are at `/splat/`; the
test file runs with the root's unit tests.

`scripts/site-sitemap.test.mjs` - which folders the sitemap lists and the
XML it writes; see `scripts/site-sitemap.mjs.md`.

`tests/repo-config/site-search-metadata.test.js` - every page the script
ships (read from its `--filter`/`--base` pairs and `SITE_WIDE_PAGES`)
has a title, one description of 50 to 200 characters, a canonical link to
its production address and the Open Graph title, description and URL (no
URL on the two pages whose state lives in the query string); and
the Landing's `robots.txt`, `llms.txt` and `favicon.ico` are what a
crawler expects.

`scripts/globe-assets-deploy.test.mjs` - the copy (the `.md` notes left
out, a missing or empty source refused) and the guard (red for a chunk naming
the folder without it, or with it empty; green with it, or with no chunk
naming it), on temp folders.

`tests/repo-config/third-party-licences-everywhere.test.js` - the script asks
every app it builds for its licence files and calls the check of the hand-kept
list of code inside packages.

`tests/repo-config/build-site-wiring.test.js` — **a wiring test, not a build**
It pins the six things that exist only in this script and fail only in
production:

- the landing app builds **first**, into the shared root, and is the only thing
  that claims `/`;
- **both** workspace libraries are built before the earliest consuming app —
  the omission that broke the `/osm/` deployment while every local build passed
  against a stale `dist`;
- every subpath app's `--base` **matches** its `--outDir` directory;
- every built subpath directory is followed by the bare-absolute-URL guard, for
  its own base;
- the header's output tree names every directory the script actually builds;
- the sitemap is written after the blog, look-dev and globe steps and before
  the tree check, and the tree check requires the four crawler files;
- the build ends with the sitemap check, after every step that writes into
  the site.

**Mutation-verified:** deleting the `build:osm` call fails one test; pointing
one app's `--base` at another's directory fails another.

It reads the script's TEXT and cannot see whether vite honours the flags, so a
move to a data-driven app table would need it rewritten. The real builds stay
where they were — the script *is* the verification harness for the deployment,
and its `assertNoBareAbsoluteUrls`, `assertLandingHtml` and `assertSiteTree`
checks run on every `build:site` invocation, i.e. on every Cloudflare deploy.
The storage-isolation invariant of the deployed apps is covered separately by
`anchor-storage.test.ts` and `recording-options.test.ts`.
