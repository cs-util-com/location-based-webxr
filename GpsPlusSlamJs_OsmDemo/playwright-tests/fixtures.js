// @ts-check
/**
 * Network interception for the e2e suite.
 *
 * WHY EVERY EXTERNAL CALL IS INTERCEPTED, and the first reason is not
 * determinism:
 *
 * 1. **The public Overpass instances are donated infrastructure** with a
 *    measured allocation of two slots per client IP, recovering in ~30 s. A CI
 *    suite that hit them on every push would be an abuse of a shared resource,
 *    and the retry-with-backoff path would make every run minutes long.
 * 2. **The rule table is a live Google Sheet** that anyone with access can edit.
 *    A suite depending on it asserts today's spreadsheet, not today's code.
 * 3. Only then: a test that fails because a third party is slow teaches nothing.
 *
 * WHAT IS DELIBERATELY *NOT* FAKED. The interception happens at the HTTP layer,
 * so `OverpassSource`, the parser, `CachingSource`, the OPFS store, the index,
 * the scorer, the region builder and the mesh extruder all run for real. A
 * seam inside the app would have been easier and would have tested the seam.
 */

import { expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_OVERPASS_ENDPOINTS, OSM_TILES_BASE_URL } from "osm-h3";
import { terrariumPng } from "../../scripts/e2e/terrarium-png.mjs";

const here = dirname(fileURLToPath(import.meta.url));

/**
 * THE DATE THE WHOLE SUITE'S SUN IS COMPUTED FOR.
 *
 * The sun is real since then: it depends on the date, so an unpinned suite
 * would be green in September and red in June (the boot sun's azimuth runs
 * from 225° to 304° over the year here). 23 Sep is chosen because its boot
 * sun at the fixture, the 3.5° evening golden hour at ~265°, reproduces the
 * retired plausible-day default (3.4° / 266°), so every threshold measured
 * under the old sun stays valid. A URL parameter, not a faked `Date`:
 * `pinQuestClock` fakes `Date` to 15 June for the quest specs, and the sun
 * must not follow it.
 */
export const SUN_PIN_DATE = "2026-09-23";

/**
 * The look every spec's bounds were measured with: the slope-shaded ground
 * and today's colours. The app opens in another look, so every spec names
 * this one in its URL.
 */
export const SUITE_GROUND = "cpu-slope";
export const SUITE_SCHEME = "today";

/**
 * The token a spec of the app's DEFAULT look adds (`look=app`): the fixture
 * removes it and adds no look pin, `world=off` included, so the page boots
 * whatever the app defaults to. It never reaches the app.
 */
export const APP_LOOK_TOKEN = "look=app";

/**
 * Whether the last navigation of this worker had `scheme=today` added by
 * the fixture, so `appSearch` strips only a pin the spec did not write.
 * Module state, which holds because a worker runs its tests one after
 * another and every test navigates before it reads its URL.
 */
let schemePinAdded = false;

/**
 * An app URL with the suite's pins, each unless the URL already names it:
 * the sun date, the forests off (`forests=off`), the ground mode
 * (`ground=cpu-slope`), the city without the globe (`world=off`) and the
 * colour scheme (`scheme=today`), and no building shadows
 * (`cityShadows=off`). Under `look=app` the token goes and none of the last
 * four is added.
 *
 * THE GLOBE IS OFF BY DEFAULT IN THE SUITE: most specs measure the city's own
 * frame, and the software renderer needs seconds for one frame of air and
 * clouds. What a visitor gets, the city in the globe, is tested where a spec
 * asks for it (`look=app`, or its own `world` key).
 *
 * THE FORESTS ARE OFF BY DEFAULT IN THE SUITE: their trees stand in the
 * pixels, draw counts and light readings most specs measure, and their tiles
 * arrive after the refresh, so a spec that does not test them would race
 * them. A spec that does passes `forests=on` (any value but `off` is on) or
 * turns the switch on.
 *
 * THE BUILDING SHADOWS ARE OFF BY DEFAULT IN THE SUITE: every device draws them
 * by default, but the bounds on brightness and colour were measured without
 * them. The specs about them name a tier.
 *
 * @param {string} url
 * @returns {string}
 */
export function withPinnedSunDate(url) {
  if (typeof url !== "string" || !url.startsWith("/")) return url;
  const parsed = new URL(url, "http://pin.invalid");
  if (!parsed.pathname.endsWith("/") && !parsed.pathname.endsWith(".html"))
    return url;
  const params = parsed.searchParams;
  const appLook = takeAppLookToken(params);
  schemePinAdded = false;
  const pinned = [
    "date",
    "forests",
    "ground",
    "world",
    "scheme",
    "cityShadows",
  ];
  if (!appLook && pinned.every((key) => params.has(key))) return url;
  if (!params.has("date")) params.set("date", SUN_PIN_DATE);
  if (!params.has("forests")) params.set("forests", "off");
  if (!appLook) addLookPins(params);
  return parsed.pathname + parsed.search + parsed.hash;
}

/**
 * Removes `look=app` from `params`, keeping any other `look` value, and
 * says whether it was there.
 *
 * @param {URLSearchParams} params
 * @returns {boolean}
 */
function takeAppLookToken(params) {
  const looks = params.getAll("look");
  if (!looks.includes("app")) return false;
  params.delete("look");
  for (const value of looks) if (value !== "app") params.append("look", value);
  return true;
}

/**
 * Adds the look pins the URL does not name, and notes a scheme pin for
 * `appSearch`.
 *
 * @param {URLSearchParams} params
 */
function addLookPins(params) {
  if (!params.has("ground")) params.set("ground", SUITE_GROUND);
  if (!params.has("world")) params.set("world", "off");
  if (!params.has("cityShadows")) params.set("cityShadows", "off");
  if (params.has("scheme")) return;
  params.set("scheme", SUITE_SCHEME);
  schemePinAdded = true;
}

/**
 * A page URL's query WITHOUT the suite's pins, for assertions about the
 * app's own URL keys (`url-state.ts` keeps parameters it does not own, so
 * the pins survive every write): the sun date, the forests default, the
 * ground mode, `world` and `cityShadows` always (the app never writes them), and `scheme=today`
 * only when the fixture added it, never under `look=app`: the app writes
 * that name itself when the Today colours are chosen, and an assertion must
 * see it then.
 *
 * @param {string} url
 * @returns {string}
 */
export function appSearch(url) {
  const params = new URL(url).searchParams;
  params.delete("date");
  params.delete("forests");
  params.delete("ground");
  params.delete("world");
  params.delete("cityShadows");
  if (schemePinAdded && params.get("scheme") === SUITE_SCHEME) {
    params.delete("scheme");
  }
  const query = params.toString();
  return query === "" ? "" : `?${query}`;
}

/**
 * The app URL that puts the simulated user ON the fixture.
 *
 * The park capture is in Cologne and the demo default is now Manhattan
 * (DEC-R6b-3), so from the default the working set overlaps none of it — the app
 * renders "0 cells" and every assertion about the grid is vacuously about an
 * empty map. The `?lat=&lng=` override exists so the test can say exactly where
 * it stands.
 *
 * **The distance is not the point and never was**; before round 7 the default
 * was Cologne Cathedral and ~2 km was already enough. What matters is that the
 * default is not ON the fixture, which is now true by a much larger margin.
 */
export const AT_FIXTURE = `/?lat=${50.9231}&lng=${6.9445}&date=${SUN_PIN_DATE}`;

/**
 * How long a poll waits for a REPAINT to land.
 *
 * Every use is "wait until the canvas (or the Leaflet layer) has been redrawn",
 * which costs an animation frame plus whatever GPU work the frame implies. It
 * was 5 s, and that is a wall-clock assertion inside a suite of headless
 * software-rasterised WebGL — it measures the machine, not the code. On a loaded
 * developer machine three tests failed per run, each run a different three,
 * while every one of them passed standalone.
 *
 * RAISING THIS WEAKENS NOTHING. A poll returns the instant its condition holds,
 * so a passing test is not slowed by one millisecond; only the time a genuinely
 * broken build takes to report changes. The assertions themselves are untouched.
 *
 * LIVES HERE, not in a spec file, because the spec files are split by subject
 * and every one of them polls for a repaint. One definition, or the next split
 * file quietly gets a different timeout.
 */
export const REPAINT = { timeout: 15000 };

/**
 * An instant for which the `AT_FIXTURE` tile is known to yield a geo-event.
 *
 * **WHY THIS EXISTS.** The geo-event is, by design, a pure function of tile and
 * quarter-hour — `event-instant.ts` says "the answer is quarter-hourly" and the
 * feature is built on that property. The consequence for the suite is that
 * whether a fixture tile yields an event depends on **which quarter-hour the run
 * happens to start in**, so two tests here could execute or not execute purely
 * by clock. Three runs of one commit once reported 56, 56, and 54-passed-2-
 * skipped, and every one of them looked green.
 *
 * The skip was later made a loud failure, which is what surfaced this properly:
 * CI went red on a quarter-hour that yields nothing, on a change that had
 * touched none of it.
 *
 * **PINNING THE CLOCK IS THE FIX THE FOLLOW-UP ASKED FOR** and was blocked on
 * "a way to inject the instant the app may not expose". Playwright's
 * `page.clock` supplies it without any production change:
 * `setFixedTime` pins what the page sees as now, and leaves timers running so
 * the map, the worker and the toasts behave normally.
 *
 * **THE VALUE IS MEASURED, NOT GUESSED.** A throwaway probe swept 32 consecutive
 * quarter-hours against this fixture; `00:00`, `00:15` and `00:30` on this date
 * all yield an event (1, 1 and 2 winners respectively). The first is used here.
 *
 * ⚠️ **The loud assertion at the call sites STAYS.** Pinning removes the
 * dependence on when the suite runs; it does not promise this tile keeps
 * yielding an event if the fixture data or the scoring changes. If that happens
 * the failure is now deterministic and reproducible instead of appearing in one
 * quarter-hour out of several — which is the whole gain.
 */
export const QUEST_FIXTURE_INSTANT = new Date("2026-06-15T00:00:00.000Z");

/**
 * Pin the page's clock so a geo-event test does not inherit the wall clock.
 * Must be called BEFORE `page.goto`, because the app reads the instant while it
 * boots.
 */
export async function pinQuestClock(page) {
  // ⚠️ NOT `page.clock.setFixedTime`, AND THE REASON IS MEASURED. That is the
  // obvious API and it was the first implementation, but it installs a clock
  // that reaches further than `Date` — with it in place the app logs
  // `THREE.WebGLProgram: Shader Error … VALIDATE_STATUS false` twice a few
  // seconds after boot, and WITHOUT it the same fixture logs none at all,
  // measured either way.
  //
  // A failed shader is the worst kind of failure in this app: three hands the
  // geometry to the renderer, counts it, reports it in the status line, and
  // silently does not draw it — `boot-and-shell.spec.js`'s console test exists
  // because exactly that once emptied the scene while the suite stayed green.
  // Buying a deterministic quest at the price of a broken shader is a bad
  // trade, and it would have been invisible: these two specs assert on the 2D
  // map, which does not care.
  //
  // So the pin is as narrow as the need: the geo-event is a pure function of
  // tile and QUARTER-HOUR, so only `Date` has to lie. Timers, rAF and
  // `performance.now` are left alone.
  const fixedMs = QUEST_FIXTURE_INSTANT.getTime();
  await page.addInitScript((ms) => {
    const RealDate = Date;
    // eslint-disable-next-line no-global-assign
    Date = class extends RealDate {
      constructor(...args) {
        super(...(args.length === 0 ? [ms] : args));
      }
      static now() {
        return ms;
      }
    };
  }, fixedMs);
}

/**
 * A real captured Overpass response from the OSM package's fixture corpus.
 *
 * `park` is Cologne Volksgarten, which is nowhere near `main.ts`'s default start
 * (Manhattan since DEC-R6b-3) — the whole reason `AT_FIXTURE` exists: served
 * from the default position the features overlap none of the working set and the
 * app renders 0 cells. Read from the sibling package rather than copied, so a
 * re-capture cannot leave this suite asserting stale data.
 *
 * **This payload answers every Overpass query regardless of bbox**, so a test
 * that navigates to the default and then locates into Cologne still finds data
 * when it arrives.
 */
export function parkPayload() {
  const path = join(
    here,
    "..",
    "..",
    "GpsPlusSlamJs_Osm",
    "src",
    "testdata",
    "park.json",
  );
  return JSON.parse(readFileSync(path, "utf8")).payload;
}

/**
 * Hosts the app talks to that must never be reached from a test — DERIVED from
 * the production pool rather than hand-listed.
 *
 * Matched on HOSTNAME, never as a substring of the whole URL. A pattern like
 * `/overpass/` looks obviously right and is a trap: the app's own module graph
 * contains `overpass-source.js`, `overpass-query.js` and `overpass-status.js`,
 * so a substring route intercepts Vite's own JavaScript and answers it with the
 * JSON fixture. The browser then refuses the module for its MIME type and the
 * app never boots — with the only symptom being a status line stuck on
 * "starting…". That cost a debugging round; hence hostnames.
 *
 * **THE HAND-WRITTEN PATTERN WAS ALREADY WRONG AND NOTHING NOTICED FOR WEEKS.**
 * It read
 * `/(^|\.)overpass[^.]*\.de$|(^|\.)kumi\.systems$|(^|\.)openstreetmap\.fr$/`,
 * which covers the three FOSSGIS front-ends and `kumi.systems` — but **not
 * `maps.mail.ru` and not `overpass.private.coffee`**, two of the five entries
 * in `DEFAULT_OVERPASS_ENDPOINTS`. The suite's own header says these hosts
 * "must never be reached from a test"; for two of them that was untrue.
 *
 * It stayed invisible because endpoint selection was deterministic: the client
 * always tried `lz4.overpass-api.de` first, so the unmatched hosts were only
 * reachable on a retry that the fixtures never provoked. The moment selection
 * became a weighted draw (M6, 2026-08-19), attempt 0 started landing on
 * `maps.mail.ru` about a third of the time, five specs began escaping to the
 * real network, and the session-end cascade caught it.
 *
 * So the list is now taken from the package the app actually uses. A pool entry
 * added there is intercepted here automatically, and the drift that hid this
 * cannot recur.
 */
const OVERPASS_HOSTNAMES = new Set(
  DEFAULT_OVERPASS_ENDPOINTS.map((endpoint) => new URL(endpoint).hostname),
);

const isOverpass = (url) =>
  OVERPASS_HOSTNAMES.has(url.hostname) ||
  // Kept beyond the pool: hosts a caller could configure, or that earlier
  // revisions shipped. Reaching one is still a bug, and a route that fails
  // closed is the point of this predicate.
  /(^|\.)overpass[^.]*\.de$|(^|\.)kumi\.systems$|(^|\.)openstreetmap\.fr$/i.test(
    url.hostname,
  );
/**
 * The project's static tile host, which the demo asks before the race. Taken
 * from the package like the Overpass pool, so a moved host stays intercepted.
 * ABORTED, never answered: the client then falls back to the race at once and
 * leaves the host alone, so every Overpass fixture and count below keeps
 * meaning what it meant before the host existed, and Chrome logs the
 * `net::ERR_FAILED` the console test already tolerates.
 */
const STATIC_TILES_HOSTNAME = new URL(OSM_TILES_BASE_URL).hostname;
const isStaticTiles = (url) => url.hostname === STATIC_TILES_HOSTNAME;
const isRuleSheet = (url) => /(^|\.)docs\.google\.com$/i.test(url.hostname);
const isTerrarium = (url) =>
  /(^|\.)s3\.amazonaws\.com$/i.test(url.hostname) &&
  url.pathname.includes("/terrarium/");
/**
 * The PRIMARY DEM since the Mapterhorn+AWS composition landed: the app asks
 * this host first and falls back to the AWS tiles above only for tiles it
 * does not have. Both hosts are DEM tiles and share ONE route handler, so
 * `holdTerrain`/`failTerrain` govern the DEM as a whole — failing only the
 * primary would quietly turn every "outage" test into a fallback test.
 */
const isMapterhorn = (url) =>
  /(^|\.)tiles\.mapterhorn\.com$/i.test(url.hostname);
/** Either DEM host — what the `terrain` counter and the DEM routes match. */
const isDemTile = (url) => isTerrarium(url) || isMapterhorn(url);
const isBasemap = (url) =>
  /(^|\.)tile\.openstreetmap\.org$/i.test(url.hostname);

/**
 * Routes the app's outside world to checked-in data.
 *
 * Returns a counter so a test can assert how many Overpass requests were made —
 * which is how the cache is proved to work, and the only way to notice the app
 * quietly refetching on every redraw.
 *
 * @param {import('@playwright/test').Page} page
 * @param {{ overpassStatus?: number, distinctIdsPerQuery?: boolean, holdOtherTiles?: boolean, refuseOtherTiles?: boolean, refuseOverpass?: boolean }} [options]
 * `distinctIdsPerQuery` gives each Overpass answer its own element ids (the
 * first answer keeps the fixture's): the same park, but features no other
 * tile shares. Without it every tile carries the same features, so merging
 * tiles adds nothing and a test cannot see whether a tile's features were
 * drawn at all.
 *
 * `holdOtherTiles` makes every query for another tile than the first one
 * asked hang until `releaseOverpass()`: the page boots on its own tile while
 * the first neighbour stays in flight.
 *
 * `refuseOtherTiles` answers every query for another tile than the first one
 * asked with a 400 until `acceptOverpass()`: the page boots on its own tile
 * and no neighbour arrives.
 *
 * `refuseOverpass` answers every query with a 400 until `acceptOverpass()`.
 */
export async function stubNetwork(page, options = {}) {
  const counts = {
    overpassStatus: 0,
    overpassQuery: 0,
    /** The queries' bodies, one per tile: operators race with the same one. */
    tilesQueried: /** @type {Set<string>} */ (new Set()),
    /** Requests to the static tile host, every one aborted. */
    staticTiles: 0,
    /**
     * The tile sources in the order the page asked them: `"static"` for the
     * tile host, `"overpass"` for an Overpass query (status probes left out).
     */
    tileSourceOrder: /** @type {string[]} */ ([]),
    basemap: 0,
    terrain: 0,
    ruleSheet: 0,
    /** Lets the DEM answer, for tests that opted into `holdTerrain`. */
    releaseTerrain: () => {
      releaseTerrain();
    },
    /**
     * Makes every LATER Overpass query hang until {@link releaseOverpass}.
     *
     * ARMED AT CALL TIME rather than through an option, because the tests that
     * need it need the FIRST fetch to succeed: they boot a populated scene and
     * then assert what happens to it while the NEXT fetch is in flight — which
     * is a real ~15–90 s window in the app and would otherwise be a race in the
     * suite. (`holdTerrain` is an option because the DEM is only interesting
     * before it has ever answered.)
     */
    holdOverpass: () => {
      overpassHeld = new Promise((resolve) => {
        releaseOverpass = resolve;
      });
    },
    /** Lets a held query through. Safe to call when nothing is held. */
    releaseOverpass: () => {
      releaseOverpass();
      overpassHeld = undefined;
    },
    /** Ends `refuseOverpass` and `refuseOtherTiles`: all later queries are answered. */
    acceptOverpass: () => {
      overpassRefused = false;
      otherTilesRefused = false;
    },
  };
  const payload = JSON.stringify(parkPayload());
  /** Resolved by `counts.releaseTerrain()`; see the `holdTerrain` option. */
  let releaseTerrain = () => undefined;
  const terrainHeld = new Promise((resolve) => {
    releaseTerrain = resolve;
  });
  /** Pending only between `holdOverpass()` and `releaseOverpass()`. */
  let overpassHeld;
  let releaseOverpass = () => undefined;
  let overpassRefused = options.refuseOverpass === true;
  let otherTilesRefused = options.refuseOtherTiles === true;
  if (options.holdOtherTiles === true) counts.holdOverpass();
  /** The first query's body: two operators race it, with the same one. */
  let firstQuery;

  await page.route(isOverpass, async (route) => {
    // Counted SEPARATELY from queries. A single combined counter cannot express
    // the cache assertion: "at most one more request" also passes when the cache
    // is completely broken and the reload issues exactly one fresh QUERY with no
    // status probe - which is the precise failure that test exists to catch.
    // `/api/status` is the slot-budget probe, not a query, and it costs no slot.
    if (route.request().url().includes("/api/status")) {
      counts.overpassStatus++;
      // Must answer in the plain-text OSM3S format or the client cannot parse
      // its own budget.
      await route.fulfill({
        status: 200,
        contentType: "text/plain",
        body: [
          "Connected as: 1354464119",
          `Current time: ${new Date().toISOString().replace(/\.\d+Z$/, "Z")}`,
          "Rate limit: 2",
          "2 slots available now.",
          "Currently running queries (pid, space limit, time limit, start time):",
        ].join("\n"),
      });
      return;
    }

    counts.overpassQuery++;
    counts.tileSourceOrder.push("overpass");

    // Counted BEFORE the hold, so a test can see the request was issued while
    // still deciding when it may answer.
    const body = route.request().postData() ?? route.request().url();
    counts.tilesQueried.add(body);
    firstQuery ??= body;
    const ownTile = body === firstQuery;
    const exempt = options.holdOtherTiles === true && ownTile;
    if (overpassHeld !== undefined && !exempt) await overpassHeld;

    const refused = overpassRefused || (otherTilesRefused && !ownTile);
    const status = refused ? 400 : (options.overpassStatus ?? 200);
    if (status !== 200) {
      // 400 rather than 503 on purpose: a non-retryable status escapes the
      // retry loop immediately, so the failure path is exercised in a second
      // instead of through several seconds of exponential backoff. (That
      // "permanent errors must escape the loop" behaviour is itself a fix this
      // package shipped, so the choice is not arbitrary.)
      await route.fulfill({ status, contentType: "text/plain", body: "nope" });
      return;
    }

    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: options.distinctIdsPerQuery
        ? JSON.stringify(withIdsShifted(parkPayload(), counts.overpassQuery))
        : payload,
    });
  });

  await page.route(isStaticTiles, (route) => {
    counts.staticTiles++;
    counts.tileSourceOrder.push("static");
    return route.abort();
  });

  // The rule table's three-tier loader degrades live -> cache -> snapshot. An
  // aborted fetch lands it on the checked-in snapshot instantly, which is both
  // deterministic AND the tier the status bar reports, so the test can assert
  // which table it is judging.
  //
  // `ruleSheetCsv` (the text, or a function that gives it, late if it likes)
  // serves a real table instead, so the LIVE tier can be exercised at all; without it every test runs on the snapshot and the
  // cache path has no coverage, which is how a loader whose cache was disabled in
  // its only consumer went unnoticed (#233).
  await page.route(isRuleSheet, async (route) => {
    counts.ruleSheet++;
    if (options.ruleSheetCsv === undefined) return route.abort();
    return route.fulfill({
      status: 200,
      contentType: "text/csv",
      body:
        typeof options.ruleSheetCsv === "function"
          ? await options.ruleSheetCsv()
          : options.ruleSheetCsv,
    });
  });

  // Basemap tiles are decoration here and cost a third party bandwidth.
  await page.route(isBasemap, (route) =>
    route.fulfill({
      status: 200,
      contentType: "image/png",
      // 1x1 transparent PNG.
      body: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
        "base64",
      ),
    }),
  );
  // DEM tiles — BOTH hosts (Mapterhorn primary, AWS Terrarium fallback),
  // through one handler. Served as a REAL PNG rather than aborted, so the
  // decode + sample path runs for real: an aborted tile would exercise only the
  // "terrain unavailable" branch and the displaced-ground code would never be
  // reached by any test. Its heights differ, so the surface is
  // measurably non-flat (`demTilePng`).
  //
  // Terrarium decodes as (r * 256 + g + b / 256) - 32768, so r = 128, g = 0
  // is exactly 0 m and larger g values step up one metre each.
  //
  // MAPTERHORN GETS THE SAME PNG, deliberately, not a 512-px WebP: the
  // provider's tile arithmetic is size-invariant (its own library tests pin
  // the 512-px rescale) and `createImageBitmap` sniffs bytes rather than
  // trusting the `.webp` URL, so the identical tile keeps the PRIMARY path —
  // the one production takes — exercised for real while staying deterministic.
  // Answering the primary means the AWS fallback is expected to receive no
  // requests in an ordinary run; it stays intercepted so a fallback fetch can
  // never leak to the network.
  /** @param {import('@playwright/test').Route} route */
  const serveDemTile = async (route) => {
    // `holdTerrain` STALLS the DEM indefinitely, until the test releases it (W3).
    //
    // A HOLD RATHER THAN A DELAY, and the difference is the difference between
    // an ordering assertion and a wall-clock one. What W3 changed is that the
    // Overpass fetch is issued WHILE the DEM is outstanding, instead of after
    // it; with a fixed delay a test can only say "the query happened within N
    // seconds", which measures the machine. With a hold, the query provably
    // happens while the DEM cannot possibly have finished, and the test spends
    // no time waiting for a timer.
    if (options.holdTerrain === true) await terrainHeld;
    // `failTerrain` makes every DEM tile fail, which is the outage path — the
    // ground stays FLAT and `field` comes back `undefined`. Distinct from
    // `holdTerrain`: that one delays an answer, this one refuses to give one.
    // Needed because a failed load still has to report WHERE it was asked to
    // look, or the ground plane stops following the user during an outage.
    if (options.failTerrain === true) {
      await route.fulfill({ status: 503, body: "" });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "image/png",
      body: demTilePng(demZoomOf(new URL(route.request().url()))),
    });
  };
  await page.route(isMapterhorn, serveDemTile);
  await page.route(isTerrarium, serveDemTile);
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (isBasemap(url)) counts.basemap++;
    // One counter for the DEM as a whole: which host answered is the app's
    // composition detail, and every existing assertion is about "did the DEM
    // get asked", not about the member that replied.
    if (isDemTile(url)) counts.terrain++;
  });

  return counts;
}

/**
 * Records every shader program the page links, by its source text. Call it
 * BEFORE `page.goto`. Returns a reader of the links so far: how many different
 * texts there are, and the texts one context linked more than once, each named
 * by three's shader name and its two lengths.
 *
 * A repeated text means that the last material of a program was disposed
 * before its successor was compiled: three deletes the program then, and the
 * page waits for the same link again.
 *
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<() => Promise<{ texts: number, repeated: string[] }>>}
 */
export async function recordProgramLinks(page) {
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype;
    const { shaderSource, attachShader, linkProgram } = gl;
    /** @type {WeakMap<WebGLShader, string>} */
    const sources = new WeakMap();
    /** @type {WeakMap<WebGLProgram, string[]>} */
    const texts = new WeakMap();
    /** @type {Map<WebGL2RenderingContext, Map<string, number>>} */
    const links = new Map();
    gl.shaderSource = function (shader, source) {
      sources.set(shader, source);
      return shaderSource.call(this, shader, source);
    };
    gl.attachShader = function (program, shader) {
      const text = sources.get(shader) ?? "";
      texts.set(program, [...(texts.get(program) ?? []), text]);
      return attachShader.call(this, program, shader);
    };
    gl.linkProgram = function (program) {
      const own = links.get(this) ?? new Map();
      links.set(this, own);
      const text = (texts.get(program) ?? []).join("\u0000");
      own.set(text, (own.get(text) ?? 0) + 1);
      return linkProgram.call(this, program);
    };
    window.__e2eProgramLinks = () => {
      const all = [...links.values()].flatMap((own) => [...own]);
      return {
        texts: all.length,
        repeated: all
          .filter(([, count]) => count > 1)
          .map(([text, count]) => {
            const name = /#define SHADER_NAME (\S+)/.exec(text)?.[1];
            const sizes = text.split("\u0000").map((part) => part.length);
            return `${count}x ${name ?? "unnamed"} ${sizes.join("/")}`;
          }),
      };
    };
  });
  return () => page.evaluate(() => window.__e2eProgramLinks());
}

/**
 * Waits for the app to finish a refresh.
 *
 * The status line ends every successful pass with a cell count, so waiting for
 * that is waiting for the real end of the pipeline — no `waitForTimeout`, which
 * this repo forbids because it turns a slow machine into a flaky suite.
 *
 * @param {import('@playwright/test').Page} page
 */
export async function waitForRefresh(page) {
  await page
    .locator("#status")
    .filter({ hasText: /\d+ cells|Failed|unavailable/ })
    .first()
    // ATTACHED, not visible: the status line lives in the bar's info panel,
    // which is closed unless a test opens it. Its text is what is waited on.
    .waitFor({ state: "attached", timeout: 60000 });

  // AND THEN WAIT FOR THE WIDENING TO FINISH (W16). Scoring is progressive: the
  // first emission is the ring-2 working set and rings 3 and 4 follow, each
  // republishing a larger snapshot. So the status line appearing no longer means
  // the refresh has FINISHED — only that it has started delivering.
  //
  // Without this, every test capturing state after this helper races the
  // widening, and three did, in three unrelated ways: a cell clicked in ring 2
  // was re-rendered before the click landed, a selection was dropped by a later
  // republish, and a pixel comparison caught two different rings. None of them
  // was about scoring, which is why the helper is the right place to fix it
  // rather than each call site.
  //
  // THE APP NOW SAYS SO, so this asks instead of inferring (F42). This used to
  // watch for QUIESCENCE — three identical reads 250 ms apart — on the argument
  // that it "needs no new instrumentation and stays correct if the number of
  // rings ever changes". Both halves of that argument were true and the
  // conclusion was still wrong: under worker contention the gap between rings
  // exceeds 500 ms, so the helper declared a settled scene during ring 2 and
  // every test in the file could proceed against a half-widened working set.
  // Measured: one run scored `845 cells · 19 chunks scored / 0 reused` where
  // another scored `1692 cells · 37 scored / 19 reused`, from the same fixture.
  //
  // `widening…` is written by `writeStatus` while `snapshot.radius` is below the
  // last ring, and it exists for the USER first — the app was announcing a
  // final-looking answer three times. Waiting for its absence is exact, and it
  // is also faster than waiting out 750 ms of stability the app never needed.
  //
  // `building the houses…` likewise: the last pass publishes its areas first
  // and its houses seconds later, and the counters in between are of the areas
  // alone.
  await expect(page.locator("#status")).not.toContainText(
    /widening|building the houses/,
    { timeout: 30000 },
  );

  // AND FOR THE FORESTS: their tiles are asked after the city is built and
  // land later, so a test that captures pixels or counts after this helper
  // would race them. `data-forests` is `off` (switched off, the suite's
  // default, or AR) or `ready` (every wanted tile drawn), never `loading`.
  await expect(page.locator("#scene")).toHaveAttribute(
    "data-forests",
    /^(off|ready)$/,
    { timeout: 60000 },
  );
}

/**
 * Waits until the neighbour cells are drawn too, then for the refresh and
 * the forests.
 *
 * WHY {@link waitForRefresh} IS NOT ENOUGH while the ring still loads: a
 * neighbour cell that arrives starts no refresh, but it asks the forest tiles
 * again. So `data-forests` is `ready`, goes back to `loading` with the next
 * cell, and the helper can return in between. A test that then counts
 * trees or map requests reads a scene that is still growing. `data-ring` is
 * `ready` only once the last wanted cell is drawn (or failed) and its forest
 * tiles are asked again, so the forests' state read after it is final.
 *
 * Not for a page with `ring=off`: it has no `data-ring`.
 *
 * @param {import('@playwright/test').Page} page
 */
export async function waitForRing(page) {
  await expect(page.locator("#scene")).toHaveAttribute("data-ring", "ready", {
    timeout: 60000,
  });
  await waitForRefresh(page);
}

/**
 * The same recording, installed BEFORE the page's own scripts run.
 *
 * WHY A SECOND HELPER RATHER THAN A FLAG ON THE FIRST. `recordStatus` answers
 * "what has the status line said SINCE NOW" and its other caller depends on
 * that: `data-and-caching.spec.js` starts recording after its setup and asserts
 * a message never appeared. This one answers "what has it said SINCE BOOT".
 * Both are legitimate; conflating them behind one name is how the next reader
 * picks the wrong one.
 *
 * WHY IT EXISTS. The widening step asserts that a TRANSIENT marker was seen —
 * it is on screen only between the first ring publishing and the last — and it
 * failed twice in five full-suite runs while passing 5/5 alone. `recordStatus`
 * installs its observer with `page.evaluate` AFTER `page.goto`, and `goto`
 * resolves on `load`, by which time the app is already booting; under load that
 * round trip can land after the whole widening phase is over. Installing at
 * document-start removes the window rather than shrinking it.
 *
 * `#status` does not exist that early, so the recorder waits for it: it watches
 * `document` until the node appears (NOT `documentElement`, which can be null
 * at document-start — see the comment at the observer), then observes the node
 * itself and stops watching. Call this BEFORE `page.goto`.
 *
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<() => Promise<string[]>>} reads the history so far
 */
export async function recordStatusFromBoot(page) {
  await page.addInitScript(() => {
    /** @type {string[]} */
    const seen = [];
    /** @type {Record<string, unknown>} */ (window).__statusHistory = seen;

    /** @param {Element} node */
    const record = (node) => {
      const text = node.textContent ?? "";
      if (seen.length === 0 || text !== seen[seen.length - 1]) seen.push(text);
    };

    const attach = () => {
      const node = document.getElementById("status");
      if (node === null) return false;
      record(node);
      new MutationObserver(() => {
        record(node);
      }).observe(node, { childList: true, characterData: true, subtree: true });
      return true;
    };

    if (attach()) return;
    // The document is still being parsed. Watch for the node rather than
    // guessing at a ready event — `DOMContentLoaded` would work today and would
    // silently stop working if the shell ever rendered `#status` from script.
    //
    // OBSERVING `document`, NOT `document.documentElement`. An init script runs
    // at document-start, where `documentElement` can still be null — and
    // `observe(null, …)` THROWS, which aborts the rest of this script silently.
    // That is not hypothetical: the first version did exactly that and recorded
    // zero entries, which reads identically to "the marker never appeared".
    // `document` always exists, and childList+subtree on it sees the same
    // mutations.
    const waiting = new MutationObserver(() => {
      if (attach()) waiting.disconnect();
    });
    waiting.observe(document, { childList: true, subtree: true });
  });

  return () =>
    page.evaluate(
      () =>
        /** @type {string[]} */ (
          /** @type {Record<string, unknown>} */ (window).__statusHistory ?? []
        ),
    );
}

/**
 * Records every distinct `#status` text from now on (W2, finding R3-5).
 *
 * WHY AN OBSERVER RATHER THAN POLLING. The thing being asserted is that a
 * message NEVER appeared, and the message it is about — `Failed: The request was
 * superseded` — is on screen only for the moment between one run being aborted
 * and the next one publishing. A poll interval wide enough to be cheap is wide
 * enough to miss it entirely, so the test would pass on the bug.
 *
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<() => Promise<string[]>>} reads the history so far
 */
export async function recordStatus(page) {
  await page.evaluate(() => {
    const seen = [];
    const node = document.getElementById("status");
    if (node === null) return;
    seen.push(node.textContent ?? "");
    new MutationObserver(() => {
      const text = node.textContent ?? "";
      if (text !== seen[seen.length - 1]) seen.push(text);
    }).observe(node, { childList: true, characterData: true, subtree: true });
    /** @type {Record<string, unknown>} */ (window).__statusHistory = seen;
  });
  return () =>
    page.evaluate(
      () =>
        /** @type {string[]} */ (
          /** @type {Record<string, unknown>} */ (window).__statusHistory ?? []
        ),
    );
}

/**
 * Records every message the 2D toast shows from now on (N3, DEC-U10).
 *
 * WHY THIS EXISTS ALONGSIDE `recordStatus`. Errors used to be written into
 * `#status` and the header expanded itself so they could be read. From
 * 2026-08-19 they go to a toast instead and `writeStatus` does not render the
 * error phase at all — so an assertion that watches only the status line for
 * a failure message can no longer fail, whatever the app does. Moving the
 * observation point is what keeps those assertions meaningful rather than
 * merely green.
 *
 * A MutationObserver on the container rather than a poll, for the same reason
 * `recordStatus` gives: the message is on screen briefly and a poll wide
 * enough to be cheap is wide enough to miss it, so the test would pass on the
 * bug.
 *
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<() => Promise<string[]>>} reads the history so far
 */
export async function recordToasts(page) {
  await page.evaluate(() => {
    const seen = [];
    const root = document.getElementById("toast-root");
    if (root === null) return;
    new MutationObserver(() => {
      const text = root.textContent ?? "";
      if (text !== "" && text !== seen[seen.length - 1]) seen.push(text);
    }).observe(root, { childList: true, characterData: true, subtree: true });
    /** @type {Record<string, unknown>} */ (window).__toastHistory = seen;
  });
  return () =>
    page.evaluate(
      () =>
        /** @type {string[]} */ (
          /** @type {Record<string, unknown>} */ (window).__toastHistory ?? []
        ),
    );
}

/**
 * One message between the page and the demo worker, in the order the page saw
 * it. Out: the request's id and kind, and an update's scored radius. In: the
 * reply's id with the request's kind, or a notice's name; a reply that brings
 * the city has the cell it built, the number of cells still owed, whether it
 * brings details near the camera and the size of a new ground paint, a forest tile's reply its key and status.
 *
 * @typedef {{
 *   dir: "in" | "out",
 *   id?: number,
 *   kind?: string,
 *   radius?: number,
 *   ok?: boolean,
 *   notice?: string,
 *   step?: boolean,
 *   part?: string,
 *   owed?: number,
 *   details?: boolean,
 *   tint?: { widthM: number, heightM: number },
 *   key?: string,
 *   status?: string,
 * }} WorkerMessage
 */

/**
 * Records the traffic between the page and the demo worker. Call it BEFORE
 * `goto`: it replaces `window.Worker` ahead of the page's first module.
 *
 * WHY THE TRAFFIC. Some of the worker's work leaves no mark on the page that
 * a test could tell from its absence: how far the painted ground reaches,
 * which forest tiles the window refused, how many passes one change cost.
 * The messages say it exactly, with nothing added to the app for the tests.
 *
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<() => Promise<WorkerMessage[]>>} reads the traffic so far
 */
export async function recordWorkerTraffic(page) {
  await page.addInitScript(() => {
    const w = /** @type {any} */ (window);
    /** @type {any[]} */
    const traffic = [];
    w.__workerTraffic = traffic;
    const Real = window.Worker;
    const asked = new Map();
    // @ts-expect-error - deliberately replacing the constructor.
    window.Worker = class extends Real {
      constructor(url, options) {
        super(url, options);
        if (!String(url).includes("demo-worker")) return;
        this.addEventListener("message", ({ data }) => {
          if (data.notice !== undefined) {
            traffic.push({ dir: "in", notice: data.notice });
            return;
          }
          const { kind, key } = asked.get(data.id) ?? {};
          // A STEP IS NOT THE REPLY: its call is still out.
          if ("step" in data) {
            traffic.push({ dir: "in", id: data.id, kind, step: true });
            return;
          }
          asked.delete(data.id);
          const entry = { dir: "in", id: data.id, kind, ok: data.ok };
          if (kind === "forestTile") {
            Object.assign(entry, { key, status: data.value?.status });
          }
          const city = data.ok ? data.value?.city : undefined;
          if (city !== undefined) {
            const tint = city.ground?.tint;
            Object.assign(entry, {
              part: city.part?.cell,
              owed: city.owed,
              details: city.near?.built !== undefined,
              ...(tint && {
                tint: {
                  widthM: tint.width * tint.texelM,
                  heightM: tint.height * tint.texelM,
                },
              }),
            });
          }
          traffic.push(entry);
        });
      }

      postMessage(message, transfer) {
        const { id, kind, payload } = message;
        asked.set(id, { kind, key: payload?.key });
        traffic.push({ dir: "out", id, kind, radius: payload?.radius });
        super.postMessage(message, transfer);
      }
    };
  });
  return () =>
    page.evaluate(() => /** @type {any} */ (window).__workerTraffic ?? []);
}

/**
 * Holds the page's calls to the demo worker back on demand, so a test can look
 * at the page while it waits for a build, however short that build is. Call it
 * BEFORE `goto`, like `recordWorkerTraffic`.
 *
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<{
 *   hold: (kind: string) => Promise<void>,
 *   held: () => Promise<number>,
 *   release: () => Promise<void>,
 * }>} `hold` keeps every later call of that kind back, `held` counts the calls
 *   kept back so far, and `release` sends them and holds nothing any more.
 */
export async function holdWorkerCalls(page) {
  await page.addInitScript(() => {
    /** @type {{ kind?: string, calls: Array<() => void> }} */
    const state = { calls: [] };
    /** @type {any} */ (window).__heldWorkerCalls = state;
    const Real = window.Worker;
    // @ts-expect-error - deliberately replacing the constructor.
    window.Worker = class extends Real {
      postMessage(message, transfer) {
        const post = () => super.postMessage(message, transfer);
        if (state.kind !== undefined && message?.kind === state.kind) {
          state.calls.push(post);
        } else post();
      }
    };
  });
  return {
    hold: (kind) =>
      page.evaluate((k) => {
        /** @type {any} */ (window).__heldWorkerCalls.kind = k;
      }, kind),
    held: () =>
      page.evaluate(
        () => /** @type {any} */ (window).__heldWorkerCalls.calls.length,
      ),
    release: () =>
      page.evaluate(() => {
        const state = /** @type {any} */ (window).__heldWorkerCalls;
        state.kind = undefined;
        for (const post of state.calls.splice(0)) post();
      }),
  };
}

/**
 * Puts the demo worker's `setTimeout` on a clock the test can move forward.
 * Playwright's own `page.clock` reaches the page only, not its workers.
 * Call it before `goto`; `ready` resolves once the worker is on the clock.
 * Timers set before that keep the real one, so hold back what starts the timer
 * in question until then.
 *
 * @param {import('@playwright/test').Page} page
 * @returns {{
 *   ready: Promise<void>,
 *   waits: () => Promise<number[]>,
 *   advance: (ms: number) => Promise<void>,
 * }} `waits` lists the lengths of the timers that run, `advance` moves the
 *   clock and runs what came due.
 */
export function workerClock(page) {
  const worker = page.waitForEvent("worker", (w) =>
    w.url().includes("demo-worker"),
  );
  const ready = worker.then((w) =>
    w.evaluate(() => {
      const start = self.setTimeout.bind(self);
      const end = self.clearTimeout.bind(self);
      /** @type {Map<number, { ms: number, at: number, real: any, run: () => void }>} */
      const timers = new Map();
      // Far from the browser's own ids, which `clearTimeout` still takes.
      let id = 1e9;
      /** @type {any} */ (self).setTimeout = (run, ms = 0, ...args) => {
        const mine = ++id;
        const fire = () => {
          timers.delete(mine);
          run(...args);
        };
        const at = performance.now() + ms;
        timers.set(mine, { ms, at, real: start(fire, ms), run: fire });
        return mine;
      };
      /** @type {any} */ (self).clearTimeout = (which) => {
        end(timers.get(which)?.real ?? which);
        timers.delete(which);
      };
      /** @type {any} */ (self).__clock = {
        waits: () => [...timers.values()].map(({ ms }) => ms),
        advance: (/** @type {number} */ by) => {
          for (const timer of [...timers.values()]) {
            end(timer.real);
            timer.at -= by;
            const left = timer.at - performance.now();
            if (left <= 0) timer.run();
            else timer.real = start(timer.run, left);
          }
        },
      };
    }),
  );
  return {
    ready,
    waits: async () =>
      (await worker).evaluate(() => /** @type {any} */ (self).__clock.waits()),
    advance: async (ms) =>
      (await worker).evaluate(
        (by) => /** @type {any} */ (self).__clock.advance(by),
        ms,
      ),
  };
}

/**
 * Counts the pixels of the 3D pane that sit on a HARD EDGE, and says where they
 * are — the palette-independent way of asking "is there geometry on screen?".
 *
 * WHAT IT USED TO DO, AND WHY THAT HAD TO CHANGE. It matched every pixel
 * against the exact colour ramp of the old painted sky — zenith (16,22,42) to
 * horizon (92,108,140) — and counted the misses. That was exact rather than
 * heuristic, which was the right call while the sky was two hard-coded
 * colours. The physical sky replaced it with a scattering shader whose
 * colours change with the sun, and added ACES tone mapping on top, so NO
 * pixel matches the old ramp any more: the helper reported the entire canvas
 * as non-sky and four tests failed at once.
 *
 * WHY EDGES ARE THE RIGHT INVARIANT. The background — under any sky, at any time
 * of day, before or after tone mapping — is SMOOTH: it is a gradient, so
 * neighbouring pixels differ by a level or two. Geometry is what puts a STEP in
 * it, at every silhouette and every facet boundary. So "how much of this frame
 * is geometry" is answerable without knowing a single colour, which is what
 * makes this survive the next palette change as well as this one.
 *
 * The predicate it replaced a "blue-dominant" heuristic for is still worth
 * remembering: that one classified the building material `0xc8ccd8` as sky and
 * reported zero surface pixels while pointing straight at a row of buildings.
 * An edge count cannot make that mistake, because it never asks what colour
 * anything is.
 *
 * **The count is NOT a pixel area** — it is roughly a perimeter, so callers
 * comparing "with buildings" against "without" should compare orders of
 * magnitude or ratios, not absolute areas.
 *
 * `meanY` is the vertical centre of mass, 0 at the top of the canvas and 1 at the
 * bottom — which is how a test can tell "looking UP at the buildings from
 * underneath" from "looking down at them".
 *
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<{ count: number, meanY: number }>}
 */
export function countNonSkyPixels(page) {
  return page.evaluate(() => {
    const el = document.querySelector("#scene canvas");
    if (!(el instanceof HTMLCanvasElement)) return { count: -1, meanY: -1 };
    const probe = document.createElement("canvas");
    probe.width = el.width;
    probe.height = el.height;
    const ctx = probe.getContext("2d");
    if (ctx === null) return { count: -1, meanY: -1 };
    ctx.drawImage(el, 0, 0);
    const { data } = ctx.getImageData(0, 0, probe.width, probe.height);
    // A HARD HORIZONTAL EDGE, not a colour. See the doc comment: the sky is a
    // smooth gradient in every direction, and geometry is what puts a step in
    // it. 12 is well above the dithering and antialiasing noise of a gradient
    // and well below the step from sky to any surface.
    const STEP = 12;
    let count = 0;
    let sumY = 0;
    for (let y = 0; y < probe.height; y++) {
      for (let x = 1; x < probe.width; x++) {
        const i = (y * probe.width + x) * 4;
        const j = i - 4;
        const d = Math.max(
          Math.abs((data[i] ?? 0) - (data[j] ?? 0)),
          Math.abs((data[i + 1] ?? 0) - (data[j + 1] ?? 0)),
          Math.abs((data[i + 2] ?? 0) - (data[j + 2] ?? 0)),
        );
        if (d > STEP) {
          count++;
          sumY += y;
        }
      }
    }
    return { count, meanY: count === 0 ? -1 : sumY / count / probe.height };
  });
}

/**
 * Asserts the 3D canvas is laid out at its CONTAINER's size (finding R3-2, W1).
 *
 * WHY THIS IS A SHARED HELPER AND NOT TWO COPIES. The same assertion has to run
 * at two device pixel ratios and `test.use` is per-describe, so the two callers
 * are two `describe` blocks. The interesting part is the comparison, and it
 * belongs in one place.
 *
 * WHAT IT CATCHES. `WebGLRenderer.setSize(w, h, false)` sets the canvas
 * width/height ATTRIBUTES to `size x devicePixelRatio` and deliberately does not
 * write `canvas.style`. With no CSS rule for the canvas, the element then lays
 * out at its attribute size in CSS pixels — 2-3x its container on a phone, and
 * 1.25-1.5x on a Windows desktop at 125-150 % scaling. Everything still renders
 * correctly into the drawing buffer, so every pixel assertion in this suite
 * stays green; what breaks is that most of the picture is outside the visible
 * box, taking the projection centre — and with it every orbit pivot — off screen.
 *
 * The bounding box is in CSS pixels, which is exactly the comparison that
 * matters: the drawing buffer is SUPPOSED to be larger than the box.
 *
 * @param {import('@playwright/test').Page} page
 */
export async function expectCanvasFillsContainer(page) {
  const container = await page.locator("#scene").boundingBox();
  const canvas = await page.locator("#scene canvas").boundingBox();
  if (container === null || canvas === null) {
    throw new Error("no bounding box for #scene or its canvas");
  }
  // A pixel of tolerance, not exactness: a fractional container size rounds.
  expect(Math.abs(canvas.width - container.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(canvas.height - container.height)).toBeLessThanOrEqual(1);
}

/**
 * A Terrarium DEM tile: from its north-west corner the ground rises to 40 m
 * at the middle of the tile and stays there to the far edges.
 *
 * DECLARED HERE as heights rather than checked in as a binary, because the
 * interesting part is the ENCODING and a base64 blob hides it; the bytes come
 * from the workspace's one Terrarium encoder (`scripts/e2e/terrarium-png.mjs`).
 *
 * WHY THIS GROUND. `AT_FIXTURE` stands on the low ground: the ramp floor is
 * close and saturated (further off, scene fog washes it out and the ramp
 * test's "cool end on screen" count reads zero), and the high part keeps the
 * surface measurably non-flat (~±7 m within the near field, ±40 m in view).
 * The brightness floors were set on it, so a change of the ground
 * changes what they measure.
 *
 * WHY 256 PIXELS A SIDE, as a real tile has. A pixel's height stands at the
 * pixel's centre, and at a tile's east and south border the ground falls from
 * 40 m to 0 over one pixel. `AT_FIXTURE` stands some 80 m from such a border,
 * so in a tile of few, wide pixels it would stand on that slope and not
 * beside it. The fall lies INSIDE the tile, over its last pixel: pushed on to
 * the next tile's first one it stands under the roads `AO_VIEW` looks at, and
 * the ambient occlusion test then measures the fall and not the buildings.
 *
 * Written as a real PNG rather than a stub so the whole path runs for real:
 * fetch, decode, sample, displace. An aborted tile would exercise only the
 * "terrain unavailable" branch, and the displaced-ground code would never be
 * reached by any test in the suite.
 * @param {number} zoom
 */
function demTilePng(zoom) {
  // Only the globe asks for these, from far off.
  if (zoom < DEM_FLAT_BELOW_ZOOM) return terrariumPng(2, 2, () => 0);
  // A COARSER TILE SHOWS THE SAME GROUND: one of zoom 11 holds the sixteen of
  // zoom 13 under it. If the near and the far heights contradicted each
  // other, the app would rightly refuse the far ones.
  const patterns = 2 ** Math.max(0, DEM_PATTERN_ZOOM - zoom);
  const rise = (/** @type {number} */ at) =>
    Math.min(1, 2 * ((((at + 0.5) * patterns + 0.5) / DEM_TILE_PX) % 1));
  const made =
    demTiles.get(patterns) ??
    terrariumPng(
      DEM_TILE_PX,
      DEM_TILE_PX,
      (col, row) => 40 * rise(col) * rise(row),
    );
  demTiles.set(patterns, made);
  return made;
}

/**
 * The tiles made so far, by how many patterns they hold: one takes about
 * 20 ms, and a page asks for a dozen alike.
 * @type {Map<number, Buffer>}
 */
const demTiles = new Map();

/** Pixels a side of a tile. */
const DEM_TILE_PX = 256;

/** The zoom whose tiles hold the pattern once. */
const DEM_PATTERN_ZOOM = 13;

/** Under this zoom a tile is flat: the city's own heights come from 11 up. */
const DEM_FLAT_BELOW_ZOOM = 10;

/**
 * The zoom in a tile's path (`.../{z}/{x}/{y}.webp` or `.png`).
 * @param {URL} url
 */
function demZoomOf(url) {
  return Number(url.pathname.split("/").at(-3));
}

/**
 * Installs an in-page frame probe on the 3D canvas, and why it has to be
 * in-page.
 *
 * Three tests compared rendered frames by pulling the whole buffer into Node —
 * `[...ctx.getImageData(...).data]` is 1280 x 720 x 4 = 3 686 400 array elements
 * across the CDP bridge. Two of them did it inside an `expect.poll`, so they
 * paid it on every poll iteration. Those were the three slowest tests in the
 * suite: 53 s, 37 s and 31 s.
 *
 * Nothing about what they assert needs the pixels in Node. Stashing a reference
 * frame on `window` and running the comparison in the page ships ONE INTEGER,
 * and the arithmetic is character-for-character the same.
 *
 * Call once per test, after the page is loaded.
 */
export async function installFrameProbe(page) {
  await page.evaluate(() => {
    const w = /** @type {any} */ (window);
    const read = () => {
      const el = document.querySelector("#scene canvas");
      if (!(el instanceof HTMLCanvasElement)) return undefined;
      const probe = document.createElement("canvas");
      probe.width = el.width;
      probe.height = el.height;
      const ctx = probe.getContext("2d");
      if (ctx === null) return undefined;
      ctx.drawImage(el, 0, 0);
      return ctx.getImageData(0, 0, probe.width, probe.height).data;
    };
    /** Captures the current frame as the reference. Returns its length, or 0. */
    w.__e2eStash = () => {
      const data = read();
      w.__e2eFrame = data;
      return data === undefined ? 0 : data.length;
    };
    /**
     * Pixels differing from the stash by more than `threshold`.
     *
     * `redOnly` picks the metric the caller's assertion was written against:
     * the ground A/B compares the red channel alone, the layer tests sum all
     * three. Returns `-1` when there is no canvas or no stash, so a missing
     * probe FAILS rather than reading as "nothing changed".
     */
    w.__e2eDiff = (threshold, redOnly) => {
      const now = read();
      const previous = w.__e2eFrame;
      if (now === undefined || previous === undefined) {
        return { differing: -1, anyLit: false };
      }
      let differing = 0;
      let lit = 0;
      for (let i = 0; i < now.length; i += 4) {
        const dr = Math.abs(now[i] - previous[i]);
        const delta = redOnly
          ? dr
          : dr +
            Math.abs(now[i + 1] - previous[i + 1]) +
            Math.abs(now[i + 2] - previous[i + 2]);
        if (delta > threshold) differing += 1;
        lit += now[i];
      }
      return { differing, anyLit: lit > 0 };
    };
  });
}

/**
 * Stores the settled frame under `key`: three reads 250 ms apart that agree
 * exactly, so a repaint still in flight is never taken for the result.
 */
export async function settledFrame(page, key) {
  let stable = 0;
  await expect
    .poll(
      async () => {
        const same = await page.evaluate((k) => {
          const el = document.querySelector("#scene canvas");
          if (!(el instanceof HTMLCanvasElement)) return false;
          const probe = document.createElement("canvas");
          probe.width = el.width;
          probe.height = el.height;
          const ctx = probe.getContext("2d");
          if (ctx === null) return false;
          ctx.drawImage(el, 0, 0);
          const now = ctx.getImageData(0, 0, probe.width, probe.height);
          const w = /** @type {any} */ (window);
          const before = w[k];
          w[k] = now;
          if (before === undefined || before.data.length !== now.data.length) {
            return false;
          }
          for (let i = 0; i < now.data.length; i += 1) {
            if (now.data[i] !== before.data[i]) return false;
          }
          return true;
        }, key);
        stable = same ? stable + 1 : 0;
        return stable;
      },
      { timeout: 45_000, intervals: [250] },
    )
    .toBeGreaterThanOrEqual(3);
}

/** Captures the reference frame. Returns its byte length, or 0 if absent. */
export const stashFrame = (page) => page.evaluate(() => window.__e2eStash());

/** `{ differing, anyLit }` against the stashed frame. */
export const diffFromStash = (page, threshold, redOnly = false) =>
  page.evaluate(
    ([t, r]) => window.__e2eDiff(t, r),
    /** @type {[number, boolean]} */ ([threshold, redOnly]),
  );

/**
 * Waits until the scene stops repainting, and leaves that settled frame stashed.
 *
 * WHY A BASELINE HAS TO BE SETTLED. Every layer test here works the same way:
 * stash a frame with the layer off, switch it on, assert a large difference,
 * switch it off, assert the difference goes away. That last assertion is only
 * meaningful if NOTHING ELSE changed the picture in between — and plenty can. The
 * terrain load, a progressive scoring ring and the layer's own repaint all land on
 * their own schedule, so a baseline captured a moment too early is a baseline of a
 * scene that was still arriving, and the difference never returns to zero.
 *
 * Observed exactly that way: the roads step held at 8100 differing pixels against
 * a `< 3000` floor for the full 15 s timeout, in a serial run, with the layer
 * correctly off. Two tests in the demo spec had already grown their own private
 * version of this wait ("wait for the scene to settle, or the startup terrain
 * frame is what gets compared") — this is that pattern, once, where the probe it
 * depends on already lives.
 *
 * Convergence is THREE identical consecutive frames, re-stashing each round: the
 * first round has no stash and reports `-1`, and the loop ends holding the frame
 * that proved itself stable, which is exactly the baseline the caller wants.
 *
 * THREE, NOT TWO, and the difference is a bug this had when it was written. The
 * scene renders ON DEMAND (DEC-R3-9), so a layer switch schedules a frame rather
 * than drawing one — and two reads taken before that frame is presented are
 * identical, so the wait "converged" on the picture from BEFORE the change and
 * stashed it. The caller then switched the layer back on and measured no
 * difference at all: `> 3000` against a received 0, held for the full timeout.
 *
 * This is a settle, not a barrier. It cannot know which change it is waiting
 * for, so a caller that has an app-level signal for the change — the status line
 * dropping a layer's counter, say — should assert THAT first and use this to
 * absorb what follows.
 */
export async function stashStableFrame(page, threshold = 24) {
  let stable = 0;
  await expect
    .poll(
      async () => {
        const { differing } = await diffFromStash(page, threshold);
        await stashFrame(page);
        stable = differing === 0 ? stable + 1 : 0;
        return stable;
      },
      { timeout: 15000, intervals: [250] },
    )
    .toBeGreaterThanOrEqual(3);
}

/**
 * Switches the cell layer on and waits for the cells to actually arrive.
 *
 * WHY THIS EXISTS (round 10, stage B). The snapshot no longer carries the cell
 * array while the layer is off — ~24 000 cells that structured-clone in a
 * measured 27–35 ms to be drawn by nobody. So switching the layer ON now
 * triggers a refresh and the cells arrive ASYNCHRONOUSLY, where they used to be
 * redrawn from data already held.
 *
 * `waitForRefresh` is the wrong tool ON ITS OWN: it waits for the ABSENCE of
 * "widening", which is still true in the moment between the click and the
 * refresh starting, so it returns immediately and the test races anyway. The
 * cells themselves are the direct observable. AFTER the cell wait it is exactly
 * right, which is why the body below does both — do not "fix" the apparent
 * contradiction by deleting the second one (#262).
 *
 * @param {import('@playwright/test').Page} page
 */
export async function enableCellLayer(page) {
  await page.locator("#layer-cells").check();
  await expect(page.locator("#map path.affordance-cell")).not.toHaveCount(0, {
    timeout: 30000,
  });
  // AND THEN WAIT FOR THE WIDENING, for the reason `waitForRefresh` spells out
  // above: the first cells to appear are ring 2's, and rings 3 and 4 each
  // REPUBLISH a larger snapshot, re-rendering every path on the map.
  //
  // Switching this layer on is a REFETCH rather than a redraw WHENEVER THE HELD
  // SNAPSHOT HAS NO CELLS — they are data-gated since round 10 stage B, and
  // `layersNeedingData` refetches only in that case (`held[layer] ?? 0) === 0`).
  // Then the whole progressive cycle runs and a caller that only waited for the
  // first cells was racing it. That is the third appearance of the failure
  // `waitForRefresh` was written for: a cell clicked in ring 2 gets re-rendered
  // before the click lands, the dispatch never happens, and the details panel
  // silently stays hidden.
  //
  // AFTER AN OFF/ON FLICK WITHIN ONE POSITION the cells are already held, no
  // refetch happens, and both waits below pass immediately — so the helper is
  // still correct there, but the unconditional "this is a refetch" that used to
  // stand here was broader than the rule (#262).
  //
  // It surfaced as a CI-only failure of "the cells it reveals are
  // interrogable", deterministic on a slower runner and never reproducible
  // locally.
  await waitForRefresh(page);
}

/**
 * Where the user and the drawn ground are, metres in the scene's frame: the
 * user's place comes from the address, which every walk rewrites.
 *
 * @param {import('@playwright/test').Page} page
 */
export async function userAndGround(page) {
  const params = new URL(page.url()).searchParams;
  const scene = page.locator("#scene");
  const numbers = async (/** @type {string} */ name) =>
    ((await scene.getAttribute(name)) ?? "").split(",").map(Number);
  const [lat0 = NaN, lng0 = NaN] = await numbers("data-frame-origin");
  const [x = NaN, y = NaN] = await numbers("data-ground-centre");
  const [reachM = NaN] = await numbers("data-ground-reach");
  const perDegree = 111_320;
  const east =
    (Number(params.get("lng")) - lng0) *
    perDegree *
    Math.cos((lat0 * Math.PI) / 180);
  const north = (Number(params.get("lat")) - lat0) * perDegree;
  return {
    /** How far the user is from where the scene is anchored. */
    walkedM: Math.hypot(east, north),
    /** How much ground lies between the user and the nearest edge of it. */
    groundAheadM: reachM - Math.max(Math.abs(east - x), Math.abs(north - y)),
  };
}

/**
 * Walk the user by clicking bare map — a spot chosen at runtime, not pinned.
 *
 * WHY THIS EXISTS — a real failure, not a precaution. `map-view.ts` binds region
 * polygons with `L.DomEvent.stopPropagation(event)` and says why: "the map's own
 * click handler moves the user, and a region covers most of the screen — without
 * this, selecting a region would also teleport you into it." Correct for the
 * product, and it means a click landing on a region performs NO walk at all.
 *
 * The two scene-frame tests clicked a hard-coded `(60, 60)` and depended on that
 * pixel being bare map. Which geography sits under a fixed pixel is a function
 * of the map's SIZE — Leaflet holds the centre, so anything that changes the
 * header's height re-frames the view. A ~7 px header change (J2's blocks) moved
 * that pixel across a `battleArea` boundary, and both tests failed with the
 * frame simply never moving.
 *
 * SO THE MARGIN WAS SINGLE-DIGIT PIXELS, and moving the magic number would only
 * re-arm the trap. A first attempt switched the `areas` layer off instead, which
 * does not work and is worth recording: `areas` governs only the region FILL.
 * `map-view.ts` is explicit that the dashed boundary is deliberately NOT behind
 * that flag ("it answers 'where does this end', which does not stop mattering
 * when the fill answers 'how good is it'"), so the polygons — and their click
 * handlers — stay on screen either way.
 *
 * What works is asking the browser what a click at each candidate would ACTUALLY
 * hit, via `elementFromPoint`. Bounding boxes were tried first and are useless
 * here: four scattered regions' boxes blanket the whole map, so every candidate
 * was rejected. Hit-testing is exact — it accounts for the real path geometry
 * and, for an unfilled region, for the fact that only the stroke is painted.
 *
 * Cells do not need avoiding: their handler does not stop propagation, so a
 * click through one still walks.
 *
 * @param {import('@playwright/test').Page} page
 * @param {{minDistancePx?: number}} [options]
 */
export async function walkByMapClick(page, options = {}) {
  const minDistancePx = options.minDistancePx ?? 100;

  const position = await page.evaluate((minDistance) => {
    const map = document.querySelector("#map");
    if (map === null) throw new Error("no #map");
    const bounds = map.getBoundingClientRect();
    const centre = { x: bounds.width / 2, y: bounds.height / 2 };

    /** What would swallow a click instead of letting the map walk. */
    const swallows = (element) => {
      if (element === null) return true;
      return (
        // A region path calls `stopPropagation` outright (see the docblock).
        element.closest("path.region-outline") !== null ||
        // A CELL blocks it too, by a different route: cells are bound with
        // `bindPopup`, and opening a popup stops the map's own click handler
        // firing. So a click on a cell SELECTS without moving, which is the
        // precondition `map-and-cells.spec.js` used to assert by hand.
        element.closest("path.affordance-cell") !== null ||
        // An open popup covers map it does not belong to.
        element.closest(".leaflet-popup") !== null ||
        // Anything inside a Leaflet control is a button, not the map.
        element.closest(".leaflet-control") !== null
      );
    };

    let best = null;
    let rejected = 0;
    for (let y = 10; y <= bounds.height - 10; y += 8) {
      for (let x = 10; x <= bounds.width - 10; x += 8) {
        const hit = document.elementFromPoint(bounds.left + x, bounds.top + y);
        if (swallows(hit)) {
          rejected += 1;
          continue;
        }
        const distance = Math.hypot(x - centre.x, y - centre.y);
        // FAR ENOUGH TO BE A WALK. The user marker sits at the centre and the
        // callers assert the ground window moved more than 20 m; a click a few
        // pixels from where they already stand would not clear that.
        if (distance < minDistance) continue;
        // The CLOSEST qualifying point, so the move stays a walk rather than a
        // jump toward the 5 km re-anchor threshold the callers also bound.
        if (best === null || distance < best.distance) {
          best = { x, y, distance };
        }
      }
    }
    if (best === null) {
      throw new Error(
        `no bare-map click point (${rejected} candidates were swallowed)`,
      );
    }
    return { x: best.x, y: best.y };
  }, minDistancePx);

  await page.locator("#map").click({ position });
  return position;
}

/**
 * The UI state a shared-page spec file starts every test from.
 *
 * CAPTURED, NOT HARD-CODED. The category the demo opens on is chosen by
 * `main.ts` from the rule table, not by the picker's DOM order — the suite has
 * already been bitten once by assuming option 0 — so the baseline is read off
 * the booted page instead of written down here, where it would be a second
 * source of truth that drifts.
 *
 * @param {import('@playwright/test').Page} page
 */
export async function captureUiBaseline(page) {
  return {
    category: await page.locator("#category").inputValue(),
    cells: await page.locator("#layer-cells").isChecked(),
    showBelow: await page.locator("#show-below").isChecked(),
  };
}

/**
 * Returns a shared page to its baseline, touching only what has MOVED.
 *
 * WHY A SHARED PAGE NEEDS THIS AT ALL (DEC-S5). One boot per subject file
 * instead of one per test is the whole saving, and a reload would hand it
 * straight back — a reload IS the boot. So state has to be undone in place.
 *
 * WHY `beforeEach` AND NOT PER-TEST TEARDOWN (DEC-S6). This runs even when the
 * previous test FAILED, which is exactly when the page is dirtiest and when
 * per-test cleanup is least likely to have run. One failing test must not
 * cascade into unrelated ones.
 *
 * WHY EVERY STEP IS CONDITIONAL (DEC-S8). Two of these controls trigger a
 * refetch: re-checking `cells` goes through `layersNeedingData`, and a category
 * change re-runs the whole pipeline. Resetting unconditionally would cost a
 * scoring cycle per test and give back the exact boot the shared page saves, so
 * the common case — nothing moved — has to be a few cheap reads and no clicks.
 *
 * WHAT THIS DELIBERATELY CANNOT RESET, and why those tests keep their own page
 * rather than being worked around here:
 *
 * - **A different network stub.** `stubNetwork(page, { overpassStatus: 400 })`
 *   is installed at boot; a page stubbed to succeed cannot be talked into
 *   failing afterwards.
 * - **Cells OFF.** The in-progress test exists to watch the cell FETCH happen,
 *   which cannot be observed on a page where the cells are already held.
 * - **The user's position.** A walk (`walkByMapClick`) moves the user, and
 *   the terrain window with them, and no control puts them back where the
 *   boot left them. So a test that walks lets its walk settle before it ends
 *   (`waitForRefresh`, then the status line without `is-loading`), and the
 *   next test starts from a finished refresh at the place the walk reached.
 *
 * The geo-event marker USED to be on that list — "there is no control that
 * removes it" (#271 review). W6 added one, so it is reset below like anything
 * else. Note what it took: a store action (W2) AND a control, because this
 * helper can only press things.
 *
 * @param {import('@playwright/test').Page} page
 * @param {{category: string}} baseline
 */
export async function resetUi(page, baseline) {
  // The command bar's panels before anything: a test may end with the drawer
  // or the light dialog open, and both cover part of the views.
  await closePanels(page);

  // The details panel next: closing it also DESELECTS. `onClose` dispatches
  // `cellSelected(undefined)`, and that reducer clears the cell, the feature AND
  // the region unconditionally — one dispatch, all three — so a later test's
  // selection assertions start from nothing.
  //
  // GATED ON VISIBILITY, which is a known hole rather than an oversight: if a
  // test ever leaves a selection set while the panel is hidden — `showRegion`
  // drops a selection whose id has vanished from the snapshot, for instance —
  // this skips the deselect and the next test starts with an invisible
  // selection. Raised in review on #271. Asserted rather than assumed below, so
  // the skip is loud instead of silent.
  if (await page.locator("#details").isVisible()) {
    await page.locator("#details .panel-close").click();
    await expect(page.locator("#details")).toBeHidden();
  }
  // The postcondition the branch above cannot guarantee on its own.
  expect(
    await page.evaluate(() => document.querySelectorAll(".panel-stats").length),
  ).toBe(0);

  // THE GEO-EVENT, which this helper could not reset at all until W6. Gated on
  // a marker actually being present, like every step here: the common case is a
  // test that never pressed the button, and that must stay two cheap reads.
  //
  // The clear lives in the picker, so a closed picker is opened first. The
  // button opens it only when it is closed, and that press ALSO re-runs the
  // search alongside it; the count assertion below waits for the cleared
  // state, so a winner that search redraws after the clear fails loudly here
  // rather than leaking into the next test.
  //
  // THE OPEN CHECK IS NOT REDUNDANT: nothing but Search or Clear closes the
  // picker, not a click elsewhere, so a test may end with it open, and the
  // clear is pressed directly then. No test on the shared page presses the
  // geo-event button today; a reset helper exists to be insensitive to the
  // states that do not exist yet.
  if ((await page.locator("#map .geo-winner").count()) > 0) {
    const picker = page.locator("#geo-event-picker");
    if (!(await picker.isVisible())) await page.locator("#geo-event").click();
    await page.locator("#geo-event-clear").click();
    await expect(page.locator("#map .geo-winner")).toHaveCount(0);
  }

  // Free: a presentation toggle that never refetches.
  const showBelow = page.locator("#show-below");
  if ((await showBelow.isChecked()) !== baseline.showBelow) {
    await setting(page, "#show-below", (c) => c.setChecked(baseline.showBelow));
  }

  // THE BASELINE IS WHATEVER THE BOOT PRODUCED, not a state this helper
  // imposes, and that is the correction the pilot bought. Forcing cells ON made
  // the reset re-check a layer that the previous test had switched off — a
  // refetch — only for the next test to switch it off again. That off/on/off
  // churn is state no per-test boot ever goes through, and it broke a 3D pick
  // that passed in isolation and failed after its predecessor. Restoring to the
  // captured default means the common case is genuinely a no-op.
  const cells = page.locator("#layer-cells");
  if ((await cells.isChecked()) !== baseline.cells) {
    await cells.setChecked(baseline.cells);
    // Only a switch-ON refetches (`layersNeedingData`); switching off is a
    // redraw and needs no wait.
    if (baseline.cells) await waitForRefresh(page);
  }

  // The most expensive reset in the file: a category change re-runs the
  // pipeline. Last, and only when it actually differs.
  const category = page.locator("#category");
  if ((await category.inputValue()) !== baseline.category) {
    await category.selectOption(baseline.category);
    await waitForRefresh(page);
  }
}

/**
 * Acts on a control in the settings drawer: opens the drawer and the folded
 * section the control sits in, runs `act` on it, and closes the drawer again.
 *
 * WHY THIS EXISTS: every setting lives in a closed drawer, most of them in a
 * `<details>` section that starts folded, and Playwright refuses to click,
 * check, fill or select a control that is not visible. Reading one
 * (`toBeChecked`, `inputValue`) needs none of this. Closing afterwards keeps
 * the page in the state a user sees between changes, so a later click on the
 * canvas does not land on the drawer. A control outside the drawer (the bar's
 * `cells` switch) is acted on directly.
 *
 * @template T
 * @param {import('@playwright/test').Page} page
 * @param {string} selector
 * @param {(control: import('@playwright/test').Locator) => Promise<T>} act
 * @returns {Promise<T>}
 */
export async function setting(page, selector, act) {
  const control = page.locator(selector).first();
  const inDrawer = await control.evaluate(
    (el) => el.closest("#settings-drawer") !== null,
  );
  if (!inDrawer) return act(control);
  const drawer = page.locator("#settings-drawer");
  // THE LIGHT DIALOG covers the drawer it opens from, as a user sees it: they
  // go back to the drawer, change the setting and open the dialog again.
  const dialog = page.locator("#light-dialog");
  const dialogWasOpen = await dialog.isVisible();
  if (dialogWasOpen) {
    await page.locator("#light-back").click();
    await expect(dialog).toBeHidden();
  }
  if (!(await drawer.isVisible())) await page.locator("#settings-open").click();
  await expect(drawer).toBeVisible();
  await unfoldSectionOf(control);
  try {
    return await act(control);
  } finally {
    if (dialogWasOpen && !(await dialog.isVisible())) {
      const opener = page.locator("#light-open");
      await unfoldSectionOf(opener);
      await opener.click();
      await expect(dialog).toBeVisible();
    }
    // Closing the drawer closes the light dialog stacked over it, so a
    // dialog that is open now (reopened above, or opened by `act`) keeps
    // its drawer.
    if ((await drawer.isVisible()) && !(await dialog.isVisible())) {
      await page.locator("#settings-open").click();
    }
  }
}

/**
 * Unfolds the drawer section (a `<details>`) a control sits in, if folded.
 *
 * @param {import('@playwright/test').Locator} control
 */
async function unfoldSectionOf(control) {
  const section = control.locator("xpath=ancestor::details[1]");
  if (
    (await section.count()) > 0 &&
    (await section.getAttribute("open")) === null
  ) {
    await section.locator(":scope > summary").click();
    await expect(section).toHaveAttribute("open", "");
  }
}

/** The bar's panels and their openers, closed by `closePanels`. */
const PANEL_OPENERS = [
  ["#settings-drawer", "#settings-open"],
  ["#info-panel", "#info-open"],
  ["#sun-pop", "#sun-chip"],
];

/**
 * Closes every panel the command bar can open, and the light dialog.
 *
 * @param {import('@playwright/test').Page} page
 */
export async function closePanels(page) {
  if (await page.locator("#light-dialog").isVisible()) {
    await page.locator("#light-close").click();
  }
  for (const [panel, opener] of PANEL_OPENERS) {
    if (await page.locator(panel).isVisible()) {
      await page.locator(opener).click();
    }
  }
  await expectNoPanelOpen(page);
}

/**
 * Asserts that nothing the bar opens covers the views: a raw mouse click on
 * the canvas or the map is only meaningful with every panel closed.
 *
 * @param {import('@playwright/test').Page} page
 */
export async function expectNoPanelOpen(page) {
  for (const [panel] of PANEL_OPENERS) {
    await expect(page.locator(panel)).toBeHidden();
  }
  await expect(page.locator("#light-dialog")).toBeHidden();
}

/**
 * Hands the keyboard back to the page itself before a hotkey: the registry
 * ignores keys typed into fields, and closing a panel returns focus to the
 * button that opened it.
 *
 * A BLUR, NOT A CLICK ON THE 3D VIEW. A click on the scene orders the walking
 * agent to the point under it, so it changes the very picture a hotkey test
 * diffs and leaves a route on screen for every later step. The old click
 * landed on empty sky only because the pane's top-left corner was sky; with
 * the command bar over that strip, no point is reliably sky at every
 * viewport.
 *
 * @param {import('@playwright/test').Page} page
 */
export async function focusPageForHotkeys(page) {
  await page.evaluate(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement) active.blur();
  });
}

/**
 * The payload with every element id, way node and relation member ref moved
 * into the id range of the `query`th answer (the first keeps its ids).
 *
 * @param {{ elements: Array<Record<string, any>> }} payload
 * @param {number} query
 */
function withIdsShifted(payload, query) {
  const shift = (query - 1) * 1e10;
  for (const element of payload.elements) {
    element.id += shift;
    if (Array.isArray(element.nodes)) {
      element.nodes = element.nodes.map(
        (/** @type {number} */ id) => id + shift,
      );
    }
    if (Array.isArray(element.members)) {
      for (const member of element.members) member.ref += shift;
    }
  }
  return payload;
}
