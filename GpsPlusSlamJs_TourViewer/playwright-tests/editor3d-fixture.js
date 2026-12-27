// @ts-check
import { expect } from "@playwright/test";
import { OSM_TILES_BASE_URL } from "osm-h3/source";

import {
  encodeRgbPng,
  terrariumPng,
} from "../../scripts/e2e/terrarium-png.mjs";
import {
  bottomStartPx,
  dockWidths,
  phoneGroupPx,
} from "../src/editor/editor-shell/dock-layout.ts";

/** A 1x1 grey PNG: a map tile the page can decode. Encoded here, not
 *  pasted: a hand-copied one carried a broken checksum, so the browser
 *  refused every map tile the tests answered. */
const MAP_TILE = encodeRgbPng(1, 1, [128, 128, 128]);

/** The sample square's ground over sea level (m): Mapterhorn there, to
 *  within a metre. A flat relief at it puts the sample's stations on the
 *  ground, and a camera above it, as on the real hosts. */
export const SQUARE_GROUND_M = 515.5;

/**
 * Answer the relief's host with a flat ground at the square's height (512 px
 * Terrarium tiles, as Mapterhorn serves them) and the map's with a plain
 * tile; refuse the globe's whole-Earth imagery, counting any ask (or,
 * with `globeAssets: "serve"`, let the dev server answer it, still
 * counted: the editor on the globe view draws it). The globe view's
 * buildings are answered too, for their worker (`answerCityData`):
 * the project's tile host with a 404 (not stored, so each tile goes to
 * the race and the real host is never reached), Overpass with
 * `overpass` (an Overpass JSON
 * object, every tile the same; no buildings by default), the heights
 * with the same flat ground. `groundM` stands that ground at another
 * height (m); `groundAt(col, row)` gives each tile pixel its own height
 * instead (m; every tile the same), for uneven ground. Nothing leaves
 * the machine.
 * @param {import("@playwright/test").Page} page
 * @param {{ globeAssets?: "refuse" | "serve", overpass?: object, groundM?: number, groundAt?: (col: number, row: number) => number }} [options]
 */
export async function answerHosts(
  page,
  {
    globeAssets = "refuse",
    overpass = NO_BUILDINGS,
    groundM = SQUARE_GROUND_M,
    groundAt = () => groundM,
  } = {},
) {
  const flat = terrariumPng(512, 512, groundAt);
  await answerCityData(page, flat, overpass);
  await page.route("https://tiles.mapterhorn.com/**", (route) => {
    if (!/\/\d+\/\d+\/\d+\.webp/.test(route.request().url())) {
      return route.abort();
    }
    return route.fulfill({
      status: 200,
      contentType: "image/png",
      body: flat,
    });
  });
  await page.route("https://tile.openstreetmap.org/**", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: MAP_TILE }),
  );
  const imagery = { asks: 0 };
  await page.route("**/globe-assets/**", (route) => {
    imagery.asks++;
    return globeAssets === "serve" ? route.continue() : route.abort();
  });
  return imagery;
}

/** An Overpass answer with nothing in it. */
const NO_BUILDINGS = Object.freeze({ version: 0.6, elements: [] });

/** The Overpass hosts the Osm library's pool asks. */
const isOverpassHost = (/** @type {URL} */ url) =>
  /(^|\.)overpass-api\.de$|^overpass\.private\.coffee$|^overpass\.kumi\.systems$/.test(
    url.hostname,
  ) ||
  (url.hostname === "maps.mail.ru" && url.pathname.includes("/overpass/"));

/**
 * The project's tile host, which the city worker asks before the Overpass
 * race. Taken from the package, so a moved host stays intercepted.
 */
const TILES_HOSTNAME = new URL(OSM_TILES_BASE_URL).hostname;

/**
 * The buildings' data for the city worker, routed on the page's context.
 * A dedicated worker's requests DO pass the page's own routes, and a page
 * route wins over a context route, so the worker's height tiles are
 * answered by the page's Mapterhorn route in `answerHosts` and this
 * route's height branch is only the fallback for a page without one:
 * Overpass with `overpass`, Mapterhorn's heights with `flat`, the tile
 * host with a 404 for every tile and fill (not stored, the fill refused:
 * the library hands each tile to the race at once, so the Overpass
 * fixture and its count keep their meaning), and a CORS preflight
 * answered (the worker's requests are cross-origin, so the browser checks
 * the headers on a fulfilled response too). The requests answered are
 * counted in `cityRequests`.
 * @param {import("@playwright/test").Page} page
 * @param {Buffer} flat
 * @param {object} overpass
 */
async function answerCityData(page, flat, overpass) {
  const cors = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST",
    "Access-Control-Allow-Headers": "*",
  };
  const body = JSON.stringify(overpass);
  await page.context().route(
    (url) =>
      isOverpassHost(url) ||
      url.hostname === TILES_HOSTNAME ||
      url.hostname === "tiles.mapterhorn.com",
    (route) => {
      const request = route.request();
      if (request.method() === "OPTIONS") {
        return route.fulfill({ status: 204, headers: cors });
      }
      const url = new URL(request.url());
      if (url.hostname === TILES_HOSTNAME) {
        cityRequests.tileHost += 1;
        return route.fulfill({ status: 404, headers: cors, body: "" });
      }
      if (isOverpassHost(url)) {
        cityRequests.overpass += 1;
        return route.fulfill({
          status: 200,
          headers: { ...cors, "Content-Type": "application/json" },
          body,
        });
      }
      return route.fulfill({
        status: 200,
        headers: { ...cors, "Content-Type": "image/png" },
        body: flat,
      });
    },
  );
}

/**
 * The city worker's Overpass and tile host requests answered so far
 * (this test process). Height tiles are not counted: the page's own
 * Mapterhorn route answers the worker's requests too, so a count could
 * not tell them from the relief's; the specs' height-parity check covers
 * them.
 */
export const cityRequests = { overpass: 0, tileHost: 0 };

/**
 * Keep every promise the page leaves rejected, from before its first
 * script runs. The map's and the relief's tiles are decoded inside the
 * tiles library, off the page's own code: a tile that cannot be decoded
 * shows nowhere but here. Read the list with `rejections(page)`.
 * @param {import("@playwright/test").Page} page
 */
export async function keepRejections(page) {
  await page.addInitScript(() => {
    const seen = /** @type {string[]} */ ([]);
    /** @type {any} */ (window).__rejections = seen;
    addEventListener("unhandledrejection", (event) => {
      seen.push(String(event.reason?.message ?? event.reason));
    });
  });
}

/**
 * The rejections `keepRejections` kept so far.
 * @param {import("@playwright/test").Page} page
 * @returns {Promise<string[]>}
 */
export function rejections(page) {
  return page.evaluate(() => /** @type {any} */ (window).__rejections ?? []);
}

/**
 * The 3D view's stats from the page's test hook, or null while it does
 * not show.
 * @param {import("@playwright/test").Page} page
 */
export function view3d(page) {
  return page.evaluate(() => {
    const hook = /** @type {any} */ (window).__tourEditor;
    return hook.view3d();
  });
}

/**
 * The ceiling on waiting for frames (ms). It is not what a test measures:
 * the view draws every frame, and a check counts frames, not time. A
 * software-drawn view at a desktop size draws only 4 to 8 frames a second
 * (measured 2026-10-23: about 7 locally, about 5 on the CI runner, about 4.5
 * under a 6x CPU throttle), so 30 frames take 4 to 7 s, past a poll's 5 s
 * default - which failed a check on the CI runner while the view drew on.
 * This bounds only a view that stopped drawing: 30 frames in it is 0.5 a
 * second.
 */
const FRAMES_WAIT_MS = 60_000;

/**
 * Wait until the 3D view has drawn more than `n` frames past now.
 * @param {import("@playwright/test").Page} page
 * @param {number} n
 */
export async function afterFrames(page, n) {
  /** @param {any} stats */
  const framesOf = (stats) => /** @type {number} */ (stats?.frames ?? 0);
  const from = framesOf(await view3d(page));
  await expect
    .poll(async () => framesOf(await view3d(page)), {
      timeout: FRAMES_WAIT_MS,
    })
    .toBeGreaterThan(from + n);
}

/**
 * Wait until the page has drawn `n` animation frames past now: for a
 * layout that follows within frames while the 3D view may draw none (the
 * globe counts no frame while its canvas has no size, as when a maximized
 * group hides it).
 * @param {import("@playwright/test").Page} page
 * @param {number} n
 */
export async function afterPageFrames(page, n) {
  await page.evaluate(
    (count) =>
      new Promise((resolve) => {
        let left = count;
        const tick = () => {
          left -= 1;
          if (left <= 0) resolve(undefined);
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
    n,
  );
}

/**
 * The frames the relief may take to carry the ground on the globe. Its
 * hand-over waits for every relief tile in view to be parsed, about one a
 * frame, so it is bound by frames, not time: measured 2026-11-03 on the
 * sample tour at street level, 150 to 172 frames at 1x to 6x CPU slowdown,
 * which took 57 s to 75 s at the software renderer's 2 to 3 frames a
 * second; again with the street map's hold on (the relief keeping a
 * mapped tile until its children have their map), 102 to 132 frames over
 * eleven hand-overs of the globe, hold, gain and clouds specs: the hold
 * adds none. This allows about 2.3 times the most measured, and three
 * times the most with the hold.
 */
const RELIEF_HANDOVER_FRAMES = 400;

/**
 * How long the relief may make no progress (no frame drawn, no tile
 * queued, downloaded, parsed or loaded) before the wait calls it stalled
 * (ms).
 */
const RELIEF_STALL_MS = 60_000;

/**
 * Wait until the relief carries the ground on the globe view. Fails when
 * the relief takes more than `RELIEF_HANDOVER_FRAMES` frames, or when it
 * stalls for `RELIEF_STALL_MS`, naming its readout (`globe.relief`) - not
 * after a fixed time, which a slow runner's frame rate alone overruns.
 * The caller's test timeout must leave room for the frames at its runner's
 * frame rate (400 frames at 2 a second is 200 s).
 * @param {import("@playwright/test").Page} page
 */
export async function reliefCarries(page) {
  /** @param {any} stats */
  const signature = (stats) => {
    const r = stats?.globe?.relief;
    return JSON.stringify([
      stats?.frames,
      r?.loadProgress,
      r?.queued,
      r?.downloading,
      r?.parsing,
      r?.loaded,
    ]);
  };
  const first = await view3d(page);
  const fromFrames = first?.frames ?? 0;
  let last = signature(first);
  let lastChangeAt = Date.now();
  /** @type {any} */
  let seen = first;
  await expect
    .poll(
      async () => {
        const stats = await view3d(page);
        seen = stats;
        if (stats?.globe?.carrier === "relief") return "relief";
        const now = Date.now();
        const sig = signature(stats);
        if (sig !== last) {
          last = sig;
          lastChangeAt = now;
        }
        if ((stats?.frames ?? 0) - fromFrames > RELIEF_HANDOVER_FRAMES) {
          return "over its frames";
        }
        if (now - lastChangeAt > RELIEF_STALL_MS) return "stalled";
        return "waiting";
      },
      { timeout: 20 * 60_000, intervals: [2_000] },
    )
    .not.toBe("waiting");
  expect(
    seen?.globe?.carrier,
    `the relief did not take over; frames ${String((seen?.frames ?? 0) - fromFrames)}, relief ${JSON.stringify(seen?.globe?.relief)}`,
  ).toBe("relief");
  // The hand-over's frames, read from the run's log to re-measure
  // `RELIEF_HANDOVER_FRAMES`.
  console.log(
    `relief hand-over: ${String((seen?.frames ?? 0) - fromFrames)} frames`,
  );
}

/** The editor's link: its 3D view is the globe. */
export const GLOBE_VIEW = "/edit.html";

/**
 * Load the editor page for a spec about the editor rather than the globe:
 * every tour it opens shows at street level from its first frame
 * (`noApproach`) and without the heavy clouds (`noClouds`), several times
 * faster a frame in this software renderer. The caller answers the hosts
 * (`answerHosts`) first and waits for the page.
 * @param {import("@playwright/test").Page} page
 */
export async function gotoEditor(page) {
  await noApproach(page);
  await noClouds(page);
  await page.goto(GLOBE_VIEW);
}

/**
 * The editor page with the sample tour open, as a creator gets it: on the
 * globe, its three stations placed (loaded by `gotoEditor`).
 * @param {import("@playwright/test").Page} page
 */
export async function openSampleIn3d(page) {
  await gotoEditor(page);
  await expect(page.locator("body")).toHaveAttribute("data-editor", "ready");
  await page.locator(".start-choice:has(#start-example)").click();
  await page.locator("#start-open").click();
  await expect(page.locator("body")).toHaveAttribute("data-view", "3d", {
    timeout: 60_000,
  });
  await expect.poll(async () => (await view3d(page))?.stations).toBe(3);
}

/**
 * Open `zip` through the page's file input, as a dropped file.
 * @param {import("@playwright/test").Page} page
 * @param {Buffer} zip
 * @param {string} name
 */
export async function openZip(page, zip, name) {
  const chooser = page.waitForEvent("filechooser");
  await page.locator(".start-choice:has(#start-tour)").click();
  await page.locator("#drop").click();
  await (
    await chooser
  ).setFiles({ name, mimeType: "application/zip", buffer: zip });
  await page.locator("#start-open").click();
}

/**
 * A recording added beside the open tour as debug data, its card in the
 * 3D view: the layer done, both of the recording's captures drawn.
 * @param {import("@playwright/test").Page} page
 */
export async function addDebugData(page) {
  const recording = await page.request.get(
    "http://127.0.0.1:5197/ranges-ok/recording-tour.zip",
  );
  await page.locator("#debug-add-input").setInputFiles({
    name: "walk.zip",
    mimeType: "application/zip",
    buffer: await recording.body(),
  });
  // The read waits behind the globe's frames, slow in software.
  await expect(page.locator("#debug-status")).toContainText(
    "2 camera captures shown.",
    { timeout: 90_000 },
  );
}

/**
 * Open the next tours straight at street level on the globe view, without
 * the approach from high above: for a spec about the view itself, whose
 * camera must be where the tour opens from its first frame.
 * @param {import("@playwright/test").Page} page
 */
export async function noApproach(page) {
  await page.addInitScript(() => {
    /** @type {any} */ (window).__tourEditorApproach = { off: true };
  });
}

/**
 * Start with View > Clouds unticked, so every globe open draws without the
 * heavy clouds from its first frame. Measured in this software renderer
 * (2026-11-03): with them the globe draws about 1.4 frames a second and one
 * click takes 9-10 s (a CI runner, slower still, ran clicks past their
 * tests' budgets); without them about 6 frames a second and 1.8 s. For a
 * spec that is not about the clouds. Call it before the page loads.
 * @param {import("@playwright/test").Page} page
 */
export async function noClouds(page) {
  await page.addInitScript(() => {
    /** @type {any} */ (window).__tourEditorClouds = { off: true };
  });
}

/** Whether this run takes the screenshots for the check by eye
 *  (PLAYWRIGHT_CAPTURE=1): a test may skip the resizes that only serve
 *  them. */
export const capturing = process.env.PLAYWRIGHT_CAPTURE === "1";

/**
 * A screenshot for the check by eye, taken only with PLAYWRIGHT_CAPTURE=1:
 * no assertion reads it, and in this software renderer each one waits on
 * the globe's frames.
 * @param {import("@playwright/test").Page | import("@playwright/test").Locator} target
 * @param {string} path
 */
export async function capture(target, path) {
  if (!capturing) return;
  await target.screenshot({ path });
}

/** @typedef {{ x: number, y: number, width: number, height: number }} Box */
/** @typedef {{ box: Box | null, shown: boolean, styles: Record<string, string> }} LaidOut */

/**
 * Every element each selector matches - its box, whether it is shown, and
 * the named computed styles - read in ONE round trip to the page. Each
 * read through Playwright waits on a main thread busy drawing the 3D view
 * in software, so a layout check of a few dozen boxes cost seconds per
 * size when read one by one; read here, the checks then run in the test
 * on the data. A box is null without a layout box (Playwright's
 * `boundingBox` null); `shown` is Playwright's `isVisible` (a non-empty
 * box, not `visibility: hidden`). It reads one moment: where a value
 * eases in, poll this read rather than assert it once.
 * @param {import("@playwright/test").Page} page
 * @param {string[]} selectors
 * @param {string[]} [styles] computed style properties, in CSS spelling
 * @returns {Promise<Record<string, LaidOut[]>>}
 */
export function layoutOf(page, selectors, styles = []) {
  return page.evaluate(([sels, props]) => {
    /** @type {Record<string, any[]>} */
    const out = {};
    for (const selector of sels) {
      out[selector] = [...document.querySelectorAll(selector)].map((el) => {
        const r = el.getBoundingClientRect();
        const box =
          el.getClientRects().length === 0
            ? null
            : { x: r.x, y: r.y, width: r.width, height: r.height };
        const css = getComputedStyle(el);
        return {
          box,
          shown:
            box !== null &&
            r.width > 0 &&
            r.height > 0 &&
            css.visibility !== "hidden",
          styles: Object.fromEntries(
            props.map((p) => [p, css.getPropertyValue(p)]),
          ),
        };
      });
    }
    return out;
  }, /** @type {const} */ ([selectors, styles]));
}

/**
 * The box of a selector's `index`th match in a `layoutOf` read, or a throw
 * naming it when it is missing or not laid out. Without an index the
 * selector must match exactly one element, as a Playwright locator's
 * `boundingBox` requires.
 * @param {Record<string, LaidOut[]>} layout
 * @param {string} selector
 * @param {number} [index]
 * @returns {Box}
 */
export function boxIn(layout, selector, index) {
  const all = layout[selector] ?? [];
  if (index === undefined && all.length !== 1) {
    throw new Error(`${String(all.length)} matches, not one: ${selector}`);
  }
  const b = all[index ?? 0]?.box ?? null;
  if (b === null) throw new Error(`no box: ${selector} [${String(index)}]`);
  return b;
}

/**
 * Whether a selector's `index`th match is shown in a `layoutOf` read.
 * @param {Record<string, LaidOut[]>} layout
 * @param {string} selector
 * @param {number} [index]
 */
export function shownIn(layout, selector, index = 0) {
  return layout[selector]?.[index]?.shown === true;
}

/**
 * A computed style (one `layoutOf` was asked for) of a selector's
 * `index`th match, or "" when it is missing.
 * @param {Record<string, LaidOut[]>} layout
 * @param {string} selector
 * @param {string} property
 * @param {number} [index]
 */
export function styleIn(layout, selector, property, index = 0) {
  return layout[selector]?.[index]?.styles[property] ?? "";
}

/** The docking's tab strip over a group (`editor-shell.css`'s theme). */
export const DOCK_TABS_PX = 30;

/** A phone's docked tab strip (`editor-shell.css`'s `.dock-phone`). */
export const DOCK_PHONE_TABS_PX = 44;

/**
 * A phone's one docked group's first size in a window (`dock-layout.ts`'s
 * `phoneGroupPx`): its height held upright, its width held sideways, of
 * the layout below the top bar and its line and above the bottom bar
 * (40, 3 and 24 px).
 * @param {number} width the window's
 * @param {number} height the window's
 */
export function dockPhoneGroupPx(width, height) {
  return phoneGroupPx(
    width > height ? "sideways" : "upright",
    width,
    height - 40 - 3 - 24,
  );
}

/**
 * The docked list's and right column's first widths at a window width
 * (`dock-layout.ts`'s `dockWidths`).
 * @param {number} width
 */
export function dockWidthsAt(width) {
  return dockWidths(width);
}

/**
 * The bottom group's first height (`dock-layout.ts`'s `bottomStartPx`):
 * from the layout's height below the top bar, its line and above the bottom
 * bar (`editor-shell.css`: 40, 3 and 24 px, not in `dock-layout.ts`).
 * @param {number} height the window's
 */
export function dockBottomPx(height) {
  return bottomStartPx(height - 40 - 3 - 24);
}

/**
 * Waits after a window resize until the docked layout fills the new
 * window (the docking lays its groups out a frame later, and its side
 * groups take their widths a frame after that). The panels dock at every
 * width, a phone's included.
 * @param {import("@playwright/test").Page} page
 * @param {number} width the window's
 */
export async function dockSettled(page, width) {
  // The docking lays out on the page's frames, which the globe's frames
  // slow in this software renderer: a loaded machine ran the 5 s default
  // out before the first layout.
  await expect
    .poll(
      () =>
        page.evaluate(() =>
          Math.round(
            document.querySelector(".dock-host")?.getBoundingClientRect()
              .right ?? 0,
          ),
        ),
      { timeout: 30_000 },
    )
    .toBe(width);
  await afterFrames(page, 3);
}

/**
 * Shows the list (`#tree-body`) where it is out of sight. Docked on a
 * phone, upright or on its side, the list and the details share one
 * group, and a tap on a station's row shows its details in the list's
 * place: a test that goes on to a row in the list shows the list again,
 * by the List button where the top bar is a phone's and by the group's
 * List tab where it is the desk's.
 *
 * The docking loads after the 3D view shows. Until it stands the list is
 * hidden, a phone's List button is there but shows no list, and a desk
 * never shows a List tab to press. It is laid out in one go, so its List
 * tab in the page, shown or not, says that it stands. From then on the
 * list is in the page exactly while it is its group's front panel: it is
 * then shown within frames, with nothing to press.
 * @param {import("@playwright/test").Page} page
 */
export async function showList(page) {
  const dock = page.locator(".dock-host");
  const tab = dock.locator('.dock-tab[data-panel="list"]');
  await tab.waitFor({ state: "attached" });
  const list = dock.locator("#tree-body");
  if ((await list.count()) === 0) {
    const button = page.locator("#studio-list");
    await ((await button.isVisible()) ? button : tab).click();
  }
  await list.waitFor();
}
