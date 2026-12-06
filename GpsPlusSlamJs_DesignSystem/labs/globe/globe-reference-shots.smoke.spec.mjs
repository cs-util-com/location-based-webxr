// @ts-check
/**
 * The reference views of the globe, captured to PNG for a before/after
 * comparison of a refactor (the view-core move out of `globe-lab.js`, the
 * full-globe editor plan 2026-10-27-1850). A capture tool, not a check of a
 * look: it runs only when `GLOBE_SHOTS_DIR` names the folder the images go
 * to, and `globe-reference-shots-compare.mjs` puts two such folders side by
 * side.
 *
 *   GLOBE_SHOTS_DIR=/tmp/globe-shots/before pnpm run test:e2e labs/globe/globe-reference-shots.smoke.spec.mjs
 *   node labs/globe/globe-reference-shots-compare.mjs /tmp/globe-shots/before /tmp/globe-shots/after /tmp/globe-shots/diff
 *
 * The page is the owner's reference link with time and motion pinned: the
 * time is fixed (the sun stands and the stars do not turn), the clouds' far
 * drift rate is 0 (`cloudDrift=0`: they drift on the monotonic clock even
 * with the time pinned, so only the rate holds them still), every view is
 * a held camera (`placeView`, which also ends
 * the approach and resets the speed dust), and every network answer is
 * local and deterministic: the height tiles are the relief's synthetic
 * surface generated in the page, Overpass answers an empty city, and the
 * OSM map is a numbered test pattern per tile. A request to any other host
 * fails the run, so a capture never depends on the network.
 *
 * A second test runs on Playwright's clock: one view with the clouds'
 * default drift (`7-drift.png`), and a per-frame trace of the intro flight
 * (`trace.json`: the camera's pose, the clouds' offset, the world frame's
 * target and the speed dust), stepped frame by frame, so state a refactor
 * changed shows even where no image would.
 *
 * A third test holds the reference flight (the lab's `holdDiveAt`) where
 * it passes about 120, 60 and 20 km (`11-flight-120km.png` to
 * `13-flight-20km.png`, facts in `flight.json`), and the held views gain
 * the same bands (`8-shell-band-120km.png` to `10-shell-band-20km.png`):
 * the altitudes where the cloud shell volume's look lives, which the first
 * seven views pass over (`globe-reference-shots-views.mjs`).
 *
 * `GLOBE_SHOTS_SHELL=1` captures the second set: the same views and trace
 * with the spherical cloud volume, its high layer and its ground shadow on
 * (`SHELL_KNOBS`). The shell is off by default (`cloudShellVolume=0`), so
 * the default set never draws it; a refactor of the clouds captures both
 * sets, into two folders, so the default look stays covered too.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import {
  BAND_VIEWS,
  FLIGHT_HOLDS,
  diveTimeFor,
} from "./globe-reference-shots-views.mjs";
import { routeCityFixture } from "./globe-smoke-helpers.mjs";

const OUT = process.env.GLOBE_SHOTS_DIR ?? "";

/** The owner's reference link (2026-10-28 investigation §1), as given. */
const REFERENCE_HASH =
  "at=46.948,7.4474&land=1&flight=2&osm=1&eye=1&dust=1&time=2026-10-05T11:00:00Z";

/**
 * The motion pinned for a comparison: the clouds drift on real time even
 * with the clock pinned (`time=`), so two runs of one build caught them at
 * different places (58 % of the approach view's pixels differed by more
 * than one level). A far rate of 0 holds them at their seeded place.
 */
const PINNED = "&cloudDrift=0";

/**
 * The second set's knobs (r980 review, verdict 1): the spherical volume,
 * its high layer and its ground shadow at half strength.
 */
const SHELL_KNOBS = "&cloudShellVolume=1&cloudHigh=1&cloudShellShadow=0.5";

/** The link this run captures: the reference, or it with the shell on. */
const LINK =
  REFERENCE_HASH + (process.env.GLOBE_SHOTS_SHELL === "1" ? SHELL_KNOBS : "");

const AT = { lat: 46.948, lng: 7.4474 };

/** The instant Playwright's clock is installed at: the link's `time=`. */
const INSTALL_MS = Date.UTC(2026, 9, 5, 11);

/** The link with its `time=` one second on: a clock restart, then back. */
const REFERENCE_HASH_NEXT_SECOND = LINK.replace("T11:00:00Z", "T11:00:01Z");

/** The intro flight's frames the trace records (16 ms each). */
const TRACE_FRAMES = 240;

/**
 * Fails the run on a request to a host that is not the dev server: every
 * answer a capture depends on is a local route. Registered FIRST, so the
 * specific routes (registered after it, and so asked first) answer their
 * hosts and only what they leave falls through to it.
 */
async function refuseForeignHosts(context, foreign) {
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === "127.0.0.1" || url.hostname === "localhost") {
      return route.fallback();
    }
    foreign.push(url.origin + url.pathname);
    return route.abort();
  });
}

/**
 * The fixed views: `altitudeKm` above the ellipsoid, or `aglM` above the
 * drawn ground under the place (read from the page after a first hold at
 * 3 km, so the street view stands on whatever surface the relief draws).
 */
const VIEWS = [
  // The whole Earth, looking straight down (pitch -89: -90 has no heading).
  { name: "1-space", altitudeKm: 20_000, headingDeg: 0, pitchDeg: -89 },
  // Space looking away from the Earth: the stars, the sky pass, the sun.
  { name: "2-space-sky", altitudeKm: 20_000, headingDeg: 180, pitchDeg: 25 },
  // The approach: the curvature, the atmosphere's rim, the cloud shadows.
  { name: "3-approach", altitudeKm: 300, headingDeg: 0, pitchDeg: -35 },
  // Above the clouds: the relief from the band, the OSM map far away.
  { name: "4-above-clouds", altitudeKm: 30, headingDeg: 20, pitchDeg: -25 },
  // Below the clouds: haze, the ground sky, the relief and the map.
  { name: "5-below-clouds", aglM: 1500, headingDeg: 200, pitchDeg: -8 },
  // Landed, at street level: the eye camera, the map underfoot, the horizon.
  { name: "6-street", aglM: 2, headingDeg: 30, pitchDeg: 2 },
  // Added later, after the first six so those capture as before: the
  // cloud bands at 120, 60 and 20 km, where the shell volume's look lives.
  ...BAND_VIEWS,
];

/**
 * A 256 px OSM test pattern for tile z/x/y: a two-colour checker by the
 * tile's parity with a border and its numbers, so a tile drawn at the wrong
 * place or level shows.
 */
async function routeOsmPattern(context, page) {
  const cache = new Map();
  await context.route(
    (url) => url.hostname === "tile.openstreetmap.org",
    async (route) => {
      const [z, x, y] = new URL(route.request().url()).pathname
        .replace(/\.png$/, "")
        .split("/")
        .slice(-3)
        .map(Number);
      const key = `${z}/${x}/${y}`;
      if (!cache.has(key)) {
        const b64 = await page.evaluate(
          async ([tz, tx, ty]) => {
            const c = new OffscreenCanvas(256, 256);
            const g = c.getContext("2d");
            g.fillStyle = (tx + ty) % 2 === 0 ? "#d8c9a8" : "#a9c3d6";
            g.fillRect(0, 0, 256, 256);
            g.strokeStyle = "#5a2a2a";
            g.lineWidth = 6;
            g.strokeRect(3, 3, 250, 250);
            g.fillStyle = "#202020";
            g.font = "bold 28px sans-serif";
            g.fillText(`${tz}/${tx}/${ty}`, 16, 140);
            const bytes = new Uint8Array(
              await (
                await c.convertToBlob({ type: "image/png" })
              ).arrayBuffer(),
            );
            let s = "";
            for (const b of bytes) s += String.fromCharCode(b);
            return btoa(s);
          },
          [z, x, y],
        );
        cache.set(key, Buffer.from(b64, "base64"));
      }
      return route.fulfill({
        status: 200,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Content-Type": "image/png",
        },
        body: cache.get(key),
      });
    },
  );
}

/**
 * Waits until the held view has stopped loading: the globe's tiles and
 * maps, the relief's queues and the OSM map's requests hold still for
 * `quietMs` (children of a parsed tile are queued only at the next update,
 * so one idle poll is not enough).
 */
async function settle(page, { timeoutMs, quietMs = 3000 }) {
  const started = Date.now();
  await page.waitForFunction(
    (quiet) => {
      const s = window.__globeLab.state();
      const idle =
        s.pendingTiles === 0 &&
        s.mapsLoaded === s.mapsTotal &&
        (!s.relief || s.relief.share <= 0 || s.relief.settled);
      const key = [
        s.loadedTiles,
        s.relief?.stats?.loaded,
        s.relief?.visibleTiles,
        s.osm?.requests,
      ].join(",");
      const w = /** @type {any} */ (window);
      if (!idle || w.__shotKey !== key) {
        w.__shotKey = key;
        w.__shotSince = performance.now();
        return false;
      }
      return performance.now() - w.__shotSince >= quiet;
    },
    quietMs,
    { timeout: timeoutMs, polling: 250 },
  );
  return (Date.now() - started) / 1000;
}

/**
 * Routes every network answer locally (a foreign host is recorded in
 * `foreign`), opens the lab at `hash`, waits for it to be ready and hides
 * everything but the drawing: the panel, the readout (it counts frames)
 * and the status lines are DOM over the canvas; the credits are read as
 * text.
 */
async function openReference(page, context, hash, foreign) {
  await refuseForeignHosts(context, foreign);
  await routeCityFixture(context, page, { version: 0.6, elements: [] });
  await routeOsmPattern(context, page);
  await page.goto(`/labs/globe/#${hash}`);
  await page.waitForFunction(
    () => window.__globeLab?.ready || window.__globeLab?.error,
    null,
    { timeout: 120_000 },
  );
  expect(await page.evaluate(() => window.__globeLab.error)).toBeNull();
  await page.addStyleTag({
    content: "body > :not(#globe-canvas) { visibility: hidden !important; }",
  });
}

const holdView = (page, view) =>
  page.evaluate((v) => window.__globeLab.placeView(v), view);

/**
 * The held view's facts for `views.json` and `flight.json`: the credits,
 * the tile counts, the relief, the near plane and the cloud states.
 */
const viewFacts = (page) =>
  page.evaluate(() => {
    const s = window.__globeLab.state();
    return {
      credits: document.getElementById("globe-credits")?.textContent ?? "",
      loadedTiles: s.loadedTiles,
      relief: s.relief
        ? {
            share: s.relief.share,
            visibleTiles: s.relief.visibleTiles,
            groundUnderCameraM: s.relief.groundUnderCameraM,
          }
        : null,
      osmRequests: s.osm?.requests ?? null,
      cameraNear: s.eye?.near ?? null,
      // The clouds' states (r980 review, verdict 2): the flat layer's
      // share and the two volumes' switches, shares, laws and decks. A
      // held view with the drift pinned is deterministic, so this covers
      // the cloud state the intro trace cannot. `drawn` (a frame count,
      // set by how long the view took to settle) is left out.
      cloudFlat: s.cloudFlat ?? null,
      cloudVolume: s.cloudVolume
        ? { ...s.cloudVolume, drawn: undefined }
        : null,
      cloudShellVolume: s.cloudShellVolume
        ? { ...s.cloudShellVolume, drawn: undefined }
        : null,
    };
  });

/**
 * The shell's switch in every added view: on in the shell set, off in the
 * default set. A renamed knob, or a default that changed, would otherwise
 * capture one set's look under the other's name exactly where the shell
 * lives.
 */
function expectShellSwitch(rows) {
  const on = process.env.GLOBE_SHOTS_SHELL === "1";
  expect(
    rows.map((r) => [r.name, r.cloudShellVolume?.enabled === true]),
  ).toEqual(rows.map((r) => [r.name, on]));
}

// WHY: a refactor that must leave the globe looking exactly as before needs
// the same views rendered before and after it; this captures them with
// everything that moves on its own pinned, so a difference is the code's.
test("the reference views render and settle", async ({ page, context }) => {
  test.skip(!OUT, "set GLOBE_SHOTS_DIR to capture the reference views");
  test.setTimeout(3_600_000);
  mkdirSync(OUT, { recursive: true });
  const errors = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  const foreign = [];
  await openReference(page, context, `${LINK}${PINNED}`, foreign);
  const report = [];
  for (const v of VIEWS) {
    let altitudeKm = v.altitudeKm;
    if (altitudeKm === undefined) {
      await holdView(page, {
        ...AT,
        altitudeKm: 3,
        headingDeg: 0,
        pitchDeg: -89,
      });
      await settle(page, { timeoutMs: 900_000 });
      const groundM = await page.evaluate(
        () => window.__globeLab.state().relief?.groundUnderCameraM ?? 0,
      );
      altitudeKm = (groundM + v.aglM) / 1000;
    }
    const view = {
      ...AT,
      altitudeKm,
      headingDeg: v.headingDeg,
      pitchDeg: v.pitchDeg,
    };
    await holdView(page, view);
    const seconds = await settle(page, { timeoutMs: 900_000 });
    await page.screenshot({ path: join(OUT, `${v.name}.png`) });
    const facts = await viewFacts(page);
    report.push({ ...v, view, settledInS: seconds, ...facts });
    console.log(`${v.name}: settled in ${seconds.toFixed(1)} s`);
  }
  writeFileSync(join(OUT, "views.json"), JSON.stringify(report, null, 2));
  // The shell set must turn the shell on in some view (its `enabled`; views
  // 3-6 did): a renamed knob would otherwise capture the default look as
  // the shell set.
  if (process.env.GLOBE_SHOTS_SHELL === "1") {
    expect(report.some((r) => r.cloudShellVolume?.enabled === true)).toBe(true);
  }
  expectShellSwitch(
    report.filter((r) => BAND_VIEWS.some((b) => b.name === r.name)),
  );
  // The routes draw their tiles in the page (the OSM pattern, the city
  // fixture's heights); a tile still in flight when the test ends would
  // fail the run after every view passed.
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await context.unrouteAll({ behavior: "ignoreErrors" });
  expect(errors).toEqual([]);
  expect(foreign).toEqual([]);
});

// WHY: the pinned views above hold the clouds still, so a refactor that
// broke their drift, or moved the frame's state without changing a held
// image (the intro's camera path, the world frame's target, the dust),
// would pass them. On Playwright's clock the frames are stepped 16 ms at a
// time from one paused instant, so two builds compute the same frames and
// any difference in the trace is the code's.
test("the drift view and the intro trace on Playwright's clock", async ({
  page,
  context,
}) => {
  test.skip(!OUT, "set GLOBE_SHOTS_DIR to capture the reference views");
  test.setTimeout(3_600_000);
  mkdirSync(OUT, { recursive: true });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const foreign = [];
  await page.clock.install({ time: INSTALL_MS });
  await openReference(page, context, LINK, foreign);
  const approach = VIEWS.find((v) => v.name === "3-approach");
  const view = {
    ...AT,
    altitudeKm: approach.altitudeKm,
    headingDeg: approach.headingDeg,
    pitchDeg: approach.pitchDeg,
  };
  await holdView(page, view);
  await settle(page, { timeoutMs: 900_000 });
  // From here the clock stands; only runFor moves it.
  // The pause lands on a FIXED instant, two hours after the install: the
  // clouds' drift is seeded from the instant (`cloudLonOffsetRad`), so two
  // captures paused at different instants differ in the drift view and the
  // clouds' offset however equal their code (2026-10-28: a pause 1 s ahead
  // of Date.now() in one run and 60 s in the other gave a constant offset
  // of 0.2999 rad). A pause relative to Date.now() also failed with "Cannot
  // fast-forward to the past" after a long load. Only a load past the two
  // hours steps on, by whole hours, and the log says so. (The clock restart
  // below seeds the clouds from the clock's own start; the fixed pause
  // keeps every later frame's instant equal between captures too.)
  let paused = false;
  for (let hours = 2; hours <= 6 && !paused; hours++) {
    try {
      await page.clock.pauseAt(INSTALL_MS + hours * 3_600_000);
      console.log(`clock paused at install + ${hours} h`);
      paused = true;
    } catch (e) {
      if (!String(e).includes("to the past")) throw e;
    }
  }
  expect(paused).toBe(true);
  // A changed `time=` and back restarts the clock at this paused instant
  // and re-seeds the clouds there (the lab's hash reaction: a changed clock
  // setting restarts the clock and resets the drift). The clouds' drift
  // runs on the monotonic clock even with `time=` pinned, so without the
  // restart their seed still carried the real load time up to the clock's
  // first start, and two captures of one build differed in the drift view.
  // Each hash change resolves after the page's own `hashchange` listener
  // (registered at load, so it runs first) has applied it: two changes
  // read together would look like none.
  const setHash = (hash) =>
    page.evaluate(
      (h) =>
        new Promise((resolve) => {
          window.addEventListener("hashchange", () => resolve(null), {
            once: true,
          });
          location.hash = h;
        }),
      hash,
    );
  await setHash(REFERENCE_HASH_NEXT_SECOND);
  await setHash(LINK);
  await holdView(page, view);
  await page.clock.runFor(5000);
  await page.screenshot({ path: join(OUT, "7-drift.png") });
  // The intro flight from this instant: another target and back restarts
  // it (and re-seeds the clouds), then every frame's state is recorded
  // right after the frame ran.
  await setHash(`${LINK.replace("at=46.948,7.4474", "at=0,0")}&cloudDrift=0.5`);
  await setHash(LINK);
  await page.evaluate(() => {
    const w = /** @type {any} */ (window);
    w.__trace = [];
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) =>
      raf((t) => {
        cb(t);
        const s = w.__globeLab.state();
        w.__trace.push({
          cameraDistanceM: s.cameraDistanceM,
          cameraDirection: s.cameraDirection,
          cameraForward: s.cameraForward,
          cloudLonOffsetRad: s.cloudLonOffsetRad,
          worldFrame: s.worldFrame,
          dust: s.dust,
        });
      });
  });
  for (let i = 0; i < TRACE_FRAMES; i++) await page.clock.runFor(16);
  const trace = await page.evaluate(() => /** @type {any} */ (window).__trace);
  writeFileSync(join(OUT, "trace.json"), JSON.stringify(trace, null, 1));
  console.log(`trace: ${trace.length} frames`);
  expect(trace.length).toBeGreaterThan(TRACE_FRAMES / 2);
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await context.unrouteAll({ behavior: "ignoreErrors" });
  expect(errors).toEqual([]);
  expect(foreign).toEqual([]);
});

// WHY: the held views look at the bands from one fixed pose; the owner
// sees them from the reference flight, whose camera pitches and moves as it
// dives. Held at fixed times on the flight's own clock, the flight is the
// same in two builds, so its shots at 120, 60 and 20 km compare like the
// held views and catch a cloud layer that is lost only on the flight's path.
test("the reference flight held at the cloud bands", async ({
  page,
  context,
}) => {
  test.skip(!OUT, "set GLOBE_SHOTS_DIR to capture the reference views");
  test.setTimeout(3_600_000);
  mkdirSync(OUT, { recursive: true });
  const errors = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  const foreign = [];
  await openReference(page, context, `${LINK}${PINNED}`, foreign);
  // The link's flight (`land=1`) exists once the lab is ready to fly; it is
  // held at its start at once, so it never runs on while the times are read.
  await page.waitForFunction(
    () => window.__globeLab.diveAltitudeAt(0) !== null,
    null,
    { timeout: 180_000, polling: 250 },
  );
  await page.evaluate(() => window.__globeLab.holdDiveAt(0));
  const altitudeAt = (ms) =>
    page.evaluate((t) => window.__globeLab.diveAltitudeAt(t), ms);
  const report = [];
  for (const h of FLIGHT_HOLDS) {
    const dive = await diveTimeFor(altitudeAt, h.altitudeKm * 1000);
    await page.evaluate((t) => window.__globeLab.holdDiveAt(t), dive.ms);
    const seconds = await settle(page, { timeoutMs: 900_000 });
    await page.screenshot({ path: join(OUT, `${h.name}.png`) });
    report.push({
      ...h,
      dive,
      settledInS: seconds,
      ...(await viewFacts(page)),
    });
    console.log(
      `${h.name}: dive at ${dive.ms.toFixed(0)} ms (${(dive.altitudeM / 1000).toFixed(1)} km), settled in ${seconds.toFixed(1)} s`,
    );
  }
  writeFileSync(join(OUT, "flight.json"), JSON.stringify(report, null, 2));
  expectShellSwitch(report);
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await context.unrouteAll({ behavior: "ignoreErrors" });
  expect(errors).toEqual([]);
  expect(foreign).toEqual([]);
});
