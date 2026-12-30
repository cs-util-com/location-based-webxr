# `legal/index.html` - the site-wide legal notice and privacy page

## Purpose

One page for the whole site, served at `/legal/`: the legal notice (who
runs the site and how to reach them) and the privacy text for every app on
it. Built by this package's Vite config as a second entry, so the site build
(`scripts/build-site.mjs`) emits `dist-site/legal/index.html` next to the
landing page.

## Structure

- The head carries the search and link-preview tags: a title that says what the page does for a visitor, one meta description (held to 50 to 200 characters), a canonical link to `https://gps.csutil.com/legal/`, and Open Graph `og:type`, `og:url`, `og:title`, `og:description`, `og:image` (the landing's `/og-card.png` by its absolute URL) plus `twitter:card`. `tests/repo-config/site-search-metadata.test.js` checks them for every page the site build ships. None of it is visible text, so the
  pinned hash of the visible text does not move with it.
- Two sections, `#notice` and `#privacy`, so every link can name its
  section (`/legal/#privacy`).
- One script, `src/legal-report-switch.ts`: the switch for error reports. The
  text needs none. An inline style block with its own colours (dark, light when
  the device asks), so it loads the same from every app.
- `#privacy` has one part per data flow: the hosting (every app), then the error
  reports (`#privacy-reports`, with the switch; what is the same for all apps
  that send them), then the Tour Viewer, the splat pages (only the older maker, `/splat/old/`, loads Splat.js from jsDelivr), the
  Recorder, the anchor starter, the four demos that contact
  nothing else, the map demo, the developer test pages, and the start page
  with the blog; then storage on the device, the rights, and the order of
  changes.
- The summary at the top ("In short") must not claim more than the parts
  below it: it says the camera image and sensor readings are not sent, and
  names the four ways location does leave the device (map requests for the
  area you are in, the anchor starter's link, the map demo's weather
  requests with `weather=live`, the position rounded to 0.1 degree, about
  11 km, and the Recorder's survey points with `surveyPoints=1`, a box of
  300 m).

- The splat part says that the Splat Maker keeps the photos and the newest splat,
  of a long walk every finished one and the recording while pieces wait,
  until the splat is saved (`GpsPlusSlamJs_TourViewer/src/splat-live/run-keeper.ts`),
  that a splat of the older page is gone with it unless it is saved, and that the
  calculated photo positions of 20 recordings are kept
  (`GpsPlusSlamJs_TourViewer/src/splat-trainer/kept-positions.ts`). The older
  maker's "Look at it" hands it to a second tab over a channel only this site's
  pages hear (`GpsPlusSlamJs_TourViewer/src/splat-viewer/hand-over.ts`).

## The operator and the contact address

- The legal notice says the site is run by its operator, reachable at the
  contact address `support@csutil.com`, on the csutil.com domain the site
  runs on; the privacy part points at the operator "reachable through" the
  notice, since the notice names no one. The operator's name and postal
  address are not on the page: one sentence says they are given on request
  to that address.
- The error-report part names no number of days: how long
  the error service keeps reports is an account setting, not code (as the
  framework's `utils/sentry-options.ts.md` records). The service deletes
  reports when that period runs out, whether or not the error was fixed,
  so the page says they are deleted automatically after the storage period
  set in the account.
- No placeholder is left on the page:
  `tests/repo-config/legal-page.test.js` and `playwright-tests/legal.spec.js`
  fail on any bracketed marker in the visible text, or when the contact
  address changes.

## Photos and picture metadata

The Tour Viewer part says which pictures carry location or other EXIF data.
Where each claim comes from:

- A photo taken with the camera: the frame's RGBA pixels are encoded as a
  JPEG on a canvas (`GpsPlusSlamJs_TourViewer/src/seams.ts`
  `encodeRgbaAsJpeg`, through the framework's `rgbaImageToJpegBlob` in
  `ar/camera-blit-capture.ts`), so the file holds pixels and no metadata.
- A picture file the creator adds: `readTourFile`
  (`GpsPlusSlamJs_TourViewer/src/editor/tour-files.ts`) runs
  `stripPictureMetadata` (`editor/picture-metadata.ts`) on every image
  before the hash and before the first draft write, so no stored copy (the
  draft's, the tour's, a kept original's) holds what it came with. The
  strip walks JPEG, PNG, WebP and GIF and keeps the image data, the
  colour profile, the JFIF header (without its thumbnail), Adobe's colour
  transform, PNG's colour, size and animation chunks, WebP's frame
  headers and GIF's frame controls and loop count; it drops every other
  block (GIF plain text included: "comments and text"), keeping only the orientation tag ("a note of
  which way up a photo stands"); a kept header longer than its fields is
  refused. An AVIF is kept only when it holds image items alone and every
  byte of its media data belongs to one. A file it cannot read to its
  end is refused with `UNCHECKED_PICTURE` ("is not added").
- "Also when the editor keeps it as it is": the shelf keeps the stripped
  original for a GIF (`GIF_KEPT` in `editor/asset-shelf/picture-step.ts`),
  a result that is not smaller or over the cap (`NOT_SMALLER`,
  `RESULT_TOO_LARGE`), a file a character names (`CHARACTER_KEPT`), a file
  the creator chose to keep ("use the original"), all in `asset-shelf.ts`;
  and a failed optimization: a file `createImageBitmap` cannot decode ("it
  could not be read as a picture" in `picture-step.ts`), a browser that
  cannot write WebP ("this browser cannot write WebP pictures", the same
  file), a refused swap or a crashed optimizer Worker (`OptimizerCrashed`,
  `asset-shelf.ts`). The smaller copy is decoded and re-encoded on a canvas
  (`OffscreenCanvas.convertToBlob`), so it holds no metadata either.
- "The pictures a .gltf model names beside it": `repackGltf`
  (`editor/model-convert/gltf-repack.ts`) runs the same strip on each
  picture it packs from a file or a `data:` URI, and leaves out one the
  strip refuses, with a note naming it ("one the editor cannot read is
  left out"); the model is still made.
  A picture a `.gltf` already holds in a buffer view (inside its `.bin`
  or a `data:` buffer) is not one it names beside it: it is kept as it
  is, like a `.glb`'s own textures ("with any pictures and data inside
  it").
- "A new item is titled with its file's name": the add path names the
  item after the file, and a phone's file name often holds the date and
  time the photo was taken.
- What it does not cover, as the page says: what the picture shows, data
  hidden in the pixels (the strip reads containers, not pixels), a 3D
  model's embedded textures (`.glb` files are checked to be inert, not
  rewritten), and pictures a tour stored, or a draft of unsaved changes
  kept, before the strip existed (an opened tour's assets and a restored
  draft's files are kept as they are, `editor-session.ts`).
- `tests/repo-config/legal-page.test.js` holds the page's words to this
  wiring: the strip call and the refusal in `tour-files.ts`, and every
  named constant and message above, so a renamed case fails there.

## Ready, unpublished: the usage-statistics paragraph

An HTML comment after the hosting part ("This website (every app)") holds a
finished `#privacy-statistics` part for usage statistics: what a cookieless
counting tool receives, why (legitimate interest), how long it is kept, and
how to object (the browser's Global Privacy Control or Do Not Track, or a
mail to the operator). It opens with `NOT IN EFFECT: this paragraph is
unpublished` and says what a commit that publishes it must do: uncomment
it, fill in its brackets (tool, company, region, retention, whether the
tool honours the browser signal), check every claim against the tool's
configuration, and move the pinned hash. It covers cookieless counting only; a tool that sets cookies,
reads device storage or follows visitors across sites needs consent first.

- A comment is not visible text, so it does not change the pinned hash
  (`visibleText` strips comments; the hash test stayed green when it was
  added).
- `tests/repo-config/legal-page.test.js` holds it there, marked, with no
  `--` and no nested `<!` inside (a comment ends at `-->` and must not
  nest; keeping every `--` out keeps it unambiguous), and checks that the
  visible text says nothing about usage statistics: neither that there are
  none ("In short" no longer says so) nor a promise to name them before
  they start (the "Changes" paragraph names only error reporting), since
  page views may be counted by the site's host.

## Invariants

- Nothing claims more than the code does. Facts and where they come from:
  - hosting and the worker log: `wrangler.toml` (Workers Logs on,
    invocation logs persisted; the worker runs first for `/api/*` and also
    for every request that matches no asset, so both are logged); the logs
    are kept 3 days on the account's plan;
  - the file service passes on only the file id, `Range` and the cache
    validators `If-None-Match` / `If-Modified-Since`
    (`GpsPlusSlamJs_SiteWorker`, `drive-proxy.ts` and its forwarding test);
  - the map demo's city near the visitor: `GpsPlusSlamJs_SiteWorker`,
    `visitor-city.ts` (reads `request.cf`, answers the city alone, writes
    nothing down; the platform's invocation log holds "selected" fields of
    `request.cf`, not named by its docs, hence "may also hold") and the demo's `visitor-start.ts` (sends the time zone, asks
    only without a place in the address);
  - a bare-name `?qr=` tour link resolves under GitHub's raw host
    (`GpsPlusSlamJs_TourViewer/src/code-tour.ts`, `DEFAULT_ASSET_PREFIX`);
  - the editor's "Done editing" dialog and its "Move the debug data out"
    button: `GpsPlusSlamJs_TourViewer/edit.html`;
  - the Tour Viewer's storage, sensors and tour files: unchanged from the
    page this replaced (`GpsPlusSlamJs_TourViewer/legal.html.md` history);
  - who sends error reports, when, and how many (`privacy-reports`): the
    framework's `utils/app-monitor.ts.md` and `utils/report-limit.ts.md`; what
    is stored: `utils/report-setting.ts.md`;
  - the Recorder's error reports: the framework's
    `utils/sentry-options.ts.md` (`sentryOptions`; configuration and the
    audit of what log lines carry) and `utils/sentry-scrub.ts.md`; the map tiles: the framework's `utils/osm-tiles.ts`; the Recorder no
    longer sends a session per page load nor locale and timezone, so it
    contacts the error service only for an error, a warning or a sampled
    trace;
  - the Recorder's survey points (`survey-points`):
    `src/survey-points/alkis-wfs-source.ts` (the host and the two requests),
    `request-cell.ts` (the 300 m box of a 200 m cell),
    `survey-points-flag.ts` (the parameter that turns it on) and the bounds
    in `alkis-wfs-source.ts`. The bounds are a rectangle around the
    state, hence the 110 km beyond its border;
  - the error reports of the Tour Viewer and of every other app but the
    Recorder (`error-reports-tour`, `error-reports-map`; the others say "in the
    same way as the Tour Viewer"): the framework's
    `utils/sentry-options.ts.md` (`strictSentryOptions`: errors only, no
    tracing, an `app` tag, log breadcrumbs at warning and above, the same
    DSN and region as the Recorder) and the strict profile of
    `utils/sentry-scrub.ts.md` (quoted text, H3 cells, runs of six or more
    digits, `clat`/`clng` and every coordinate label removed). The page
    promises coordinates "written as a pair or next to a label such as
    lat/lng", no more: a single unlabelled number, comma decimals, DMS with
    primes and Web Mercator metres pass the scrubber, which is why no
    paragraph says "every coordinate". The pages
    start it in their entry modules and the city-build workers in their own
    scope (`demo-worker.ts`, `globe-city-worker.ts`); "recent steps" are the
    SDK's default click, navigation and fetch breadcrumbs. The retention is the one project's;
  - the starter's link carries the marker's position: its
    `url-anchor-state.ts`;
  - the map demo's hosts: the OSM package's `source/overpass-source.ts`
    and `elevation/terrarium.ts`, the demo's `dem-provider.ts` and the
    Leaflet stylesheet in its `index.html`;
  - the weather hosts `api.met.no` and `api.brightsky.dev` (map demo, only
    with `weather=live`): the framework's `weather/met-norway.ts` and
    `weather/bright-sky.ts` (the requests, the part of Europe, the window),
    `weather/weather-source.ts` (the rounding to 0.1 degree, the order, the 3
    hours and the 10 minutes) and `weather/weather-memory.ts` (the 50 places
    and the order kept in the browser); the demo's `live-weather.ts` and
    `main.ts` create nothing of it without the switch. The browser itself
    adds this website's address to the request (`Origin`);
  - the globe's live clouds (map demo, only with `clouds=live`):
    nowCOAST (`nowcoast.noaa.gov`, behind Amazon CloudFront), the Globe
    package's `globe-live-clouds.ts` (`liveCloudsUrl`: one picture of the
    whole Earth, no position in the request) and its `live-clouds` entry in
    `globe-sources.ts`; the key is read by the OsmDemo's `url-state.ts`
    (`liveCloudsAtBoot`). "In short" needs no change for it: it sends no
    position, and the summary's "ordinary web requests, to this website and
    to the services named below" covers it;
  - the tile host `osm-tiles.csutil.workers.dev` (map demo, unless
    `tiles=off`, and the Tour Editor's 3D map): the OSM package's
    `source/static-tile-source.ts` (the host is `OSM_TILES_BASE_URL` of
    `source/osm-tiles-routes.ts`; read first, the
    browser's own Overpass race for a missing cell, which the host then
    stores by itself, neighbouring cells included) and `GpsPlusSlamJs_OsmTiles/README.md` (one H3
    resolution-7 cell per file, filled on the first ask and then served to everyone
    from R2; its data date, its `state/` notes and its log, whose request
    lines are off in that package's `wrangler.toml`);
  - the developer test pages: `/lookdev/` is the design system's look-dev
    build (`build-lookdev.mjs`), whose modules reach OpenStreetMap tiles,
    Overpass, Mapterhorn and the AWS terrain tiles, and NOAA's nowCOAST
    with `clouds=live` in the globe lab's address
    (`labs/globe/globe-lab.js`); the Recorder's
    `ar-hittest-test.html` and `alignment-timing.html` are extra Vite
    entries that load nothing from other hosts. They carry no link to this
    page, by decision (the repo-config test lists them as exempt).
- A change of what any app sends or stores changes this page in the same
  commit, and with it the pinned hash.
- The page shows no "Last updated" date: a hand-written one is easily left
  behind by a change and then tells the reader something false, and one set
  at build time would claim a change on every deploy.
  `tests/repo-config/legal-page.test.js` pins a hash of the visible text,
  so every change of it is a deliberate edit of the test file, and fails
  when a date comes back.
- No clause makes the reader responsible for checking the page for
  changes; the "Changes" paragraph promises the order of events instead.
- The page names no jurisdiction.

## Open questions (not decided here)

- The referrer policy for tour downloads (whether a tour's host should
  learn this site's address); the Tour Viewer part says the host receives
  it, which is true while no policy is set.
- Which transfer safeguard the hosting provider relies on; not named until
  it is checked.

## Linked from

Every app's first screen or footer (`tests/repo-config/legal-page.test.js`
holds the list): the landing page's links, the blog's footer
(`scripts/blog/render.mjs`), the Tour Viewer (setup footer, the visitor's
"What happens?", the editor), the Recorder's setup screen, the start panels
of the anchor starter and the QR-tracking, physics and wayfinding demos,
and a small fixed link in the minimal example and the map demo. The Tour
Viewer's old `/tour/legal.html` forwards here.

## Tests

- `tests/repo-config/legal-page.test.js` - the visible text is pinned
  by hash and shows no date; the contact address is `support@csutil.com` and no
  placeholder is shown; every deployed app links `/legal/`; the site build emits
  and exempts the page; the ready usage-statistics paragraph stays a
  marked comment; the Recorder's survey point host is named with what it
  receives; the Recorder's error-service region matches the
  text.
- `playwright-tests/legal.spec.js` - the page loads with both sections, the
  contact address and no placeholder, the privacy claims held to the code are there, no "Last updated" date, nothing
  scrolls sideways on a phone, no console errors.
