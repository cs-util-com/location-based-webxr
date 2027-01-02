// @ts-check
/**
 * How far the ground reaches, with heights and during a DEM outage. The frame
 * across a normal walk runs in the layer test of `layers-and-ground.spec.js`,
 * on its boot.
 *
 * Split out of the single 4 486-line `osm-demo.spec.js` so the suite's shape
 * and its growth are visible; `fixtures.js` carries the shared setup and the
 * reasoning for why the whole suite is offline.
 */

import { readFile } from "node:fs/promises";

import { test, expect } from "./e2e-test.js";

import {
  APP_LOOK_TOKEN,
  AT_FIXTURE,
  stubNetwork,
  waitForRefresh,
  userAndGround,
  walkByMapClick,
  REPAINT,
} from "./fixtures.js";

test.describe("the ground's reach", () => {
  test("covers the whole neighbour ring when the heights arrive", async ({
    page,
  }) => {
    // WHY THIS TEST MATTERS. The far ground comes from a request of its own
    // that the worker may refuse, and a page that never sends it looks like
    // one whose request was refused: the city's outer cells stand on nothing.
    await stubNetwork(page);
    await page.goto(AT_FIXTURE);
    await waitForRefresh(page);
    await expect(page.locator("#scene")).toHaveAttribute(
      "data-ground-reach",
      "5568",
      REPAINT,
    );
  });
});

/**
 * The globe's own requests: its code and images. By path, so the dev server's and a build's names both match.
 *
 * @param {import('@playwright/test').Page} page
 */
function watchGlobeRequests(page) {
  /** @type {string[]} */
  const seen = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (/world-globe|GpsPlusSlamJs_Globe|globe-assets/.test(pathname)) {
      seen.push(pathname);
    }
  });
  return seen;
}

/**
 * The log a `perf=1` page downloads, its JSON part. The page must have come
 * without the save picker, whose dialog would take the download's place.
 *
 * @param {import('@playwright/test').Page} page
 */
async function readPerfLog(page) {
  const downloaded = page.waitForEvent("download");
  await page.getByTestId("perf-log-export").click();
  const path = await (await downloaded).path();
  const [, json = ""] = (await readFile(path, "utf8")).split(
    /\r?\n== JSON ==\r?\n/,
  );
  return JSON.parse(json.split("\n")[0] ?? "");
}

/**
 * The switches that only the city's own frames obey.
 *
 * @param {import('@playwright/test').Page} page
 */
const cityOnlyControls = (page) => [
  page.locator("#render-distance-label"),
  page.locator("label:has(#light-ao)"),
];

test.describe("one world to the whole Earth", () => {
  // Small: the software renderer pays for every pixel of air and clouds.
  test.use({ viewport: { width: 480, height: 360 } });

  // WHY THIS TEST MATTERS. The whole suite but for a few tests opens the page
  // with `world=off`, and counts on a page without a byte of the globe. The
  // page of a visitor has to ask for it, at once.
  test("asks for the globe, but not with the suite's `world=off` @pr", async ({
    page,
  }) => {
    await stubNetwork(page);
    const asked = watchGlobeRequests(page);
    const scene = page.locator("#scene");

    await page.goto(`${AT_FIXTURE}&world=off`);
    await waitForRefresh(page);
    expect(asked).toEqual([]);
    expect(await scene.getAttribute("data-world")).toBeNull();

    const globe = page.waitForRequest(/world-globe/);
    await page.goto(`${AT_FIXTURE}&ring=off&${APP_LOOK_TOKEN}`);
    await globe;
    await expect(scene).toHaveAttribute(
      "data-world",
      /^(loading|globe)$/,
      REPAINT,
    );
  });

  // WHY THIS TEST MATTERS. This is the page every visitor opens. The city
  // alone ends a few kilometres out, and a page that showed it first, or for
  // one moment, would be the limited view the globe replaces.
  test("opens in the globe without a key, and never shows the city alone", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await stubNetwork(page);
    // From the first element on, so that no stage before the first look is
    // missed.
    await page.addInitScript(() => {
      /** @type {(string | null)[]} */
      const stages = [];
      Object.assign(window, { worldStages: stages });
      new MutationObserver((changes) => {
        for (const { target } of changes) {
          if (target instanceof Element) {
            stages.push(target.getAttribute("data-world"));
          }
        }
      }).observe(document, { subtree: true, attributeFilter: ["data-world"] });
    });
    await page.goto(`${AT_FIXTURE}&ring=off&${APP_LOOK_TOKEN}`);
    await waitForRefresh(page);
    await expect(page.locator("#scene")).toHaveAttribute(
      "data-world",
      "globe",
      { timeout: 180_000 },
    );
    const stages = await page.evaluate(() =>
      Reflect.get(window, "worldStages"),
    );
    expect(new Set(stages)).toEqual(new Set(["loading", "globe"]));
    // Neither does anything in the globe's frames.
    for (const control of cityOnlyControls(page)) {
      await expect(control).toHaveCSS("display", "none");
    }
  });

  // WHY THIS TEST MATTERS. The globe's code is loaded on demand, and a line
  // can break before it is there. Then the page has to say so and show the
  // city by itself, houses and all, with the controls only that view obeys.
  test("shows the city and says so when the globe does not load", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await stubNetwork(page);
    await page.addInitScript(() => delete window.showSaveFilePicker);
    await page.route(/world-globe[^/]*\.(js|ts)/, (route) => route.abort());
    await page.goto(`${AT_FIXTURE}&ring=off&perf=1&${APP_LOOK_TOKEN}`);
    const scene = page.locator("#scene");
    await expect(scene).toHaveAttribute("data-world", "failed", {
      timeout: 60_000,
    });
    await expect(scene).toContainText("The globe did not load");
    await waitForRefresh(page);
    for (const control of cityOnlyControls(page)) {
      await expect(control).not.toHaveCSS("display", "none");
    }
    // The time of the first frame with a house in it: null until then.
    await expect(async () => {
      const { world, ground } = (await readPerfLog(page)).sections;
      expect(world.stage).toBe("failed");
      expect(world.firstBuildingAtMs).toEqual(expect.any(Number));
      expect(ground.ao).toBe("on");
    }).toPass({ timeout: 60_000 });
  });

  // WHY THIS TEST MATTERS. The whole way through the real renderer: a broken
  // shader or a globe that never settles shows nowhere else.
  test("goes out to the whole Earth and returns to the place", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await stubNetwork(page);
    const scene = page.locator("#scene");
    await page.goto(`${AT_FIXTURE}&zoomrun=20&ring=off&${APP_LOOK_TOKEN}`);
    await expect(scene).toHaveAttribute("data-world", "globe", {
      timeout: 120_000,
    });
    await expect(scene).toHaveAttribute("data-zoomrun", "done", {
      timeout: 90_000,
    });
    // Still the one world: no other way to draw the city takes over.
    await expect(scene).toHaveAttribute("data-world", "globe");
  });
});

test.describe("the scene frame during a DEM outage", () => {
  test("keeps the ground under the user even when the terrain fails to load", async ({
    page,
  }) => {
    // WHY THIS TEST MATTERS, AND WHAT IT CAUGHT. Raised in review on #269. When
    // the DEM returns nothing the field is `undefined` — the ground stays flat,
    // deliberately, because a sea-level hole shaped like the outage reads as
    // terrain. The shipped code then left the ground plane WHERE IT WAS, on the
    // reasoning that moving a flat plane is invisible.
    //
    // That reasoning covered the appearance and missed the COVERAGE. The plane
    // is finite: without heights it reaches 2400 m from its centre and stops. A
    // user who walks past that during an outage ends up off the edge of it with
    // no ground beneath them at all — and because the re-anchor threshold is
    // 5 km, that is reachable well inside one anchor.
    //
    // So a failed load still has to report WHERE it was asked to look. This is
    // the assertion that it does.
    await stubNetwork(page, { failTerrain: true });
    await page.goto(AT_FIXTURE);
    await waitForRefresh(page);

    const scene = page.locator("#scene");
    const groundCentre = () => scene.getAttribute("data-ground-centre");

    // The outage is real: the status line says so rather than reporting relief.
    await expect(page.locator("#status")).toContainText(/terrain unavailable/);

    await expect.poll(groundCentre, REPAINT).not.toBe(null);
    const before = await groundCentre();
    await expect(scene).toHaveAttribute("data-ground-reach", "2400");

    // Into another map cell: the ground lies round the user's cell. At 32
    // times the metres a pixel a click goes 2.4 km, and still inside the 5 km of one anchor.
    // Leaflet drops a click during its zoom animation, so each one waits until
    // the step before has both begun (the proxy's scale) and ended.
    const zoomScale = () =>
      page.locator("#map .leaflet-proxy").getAttribute("style");
    for (let i = 0; i < 5; i += 1) {
      const scale = await zoomScale();
      await page.locator("#map .leaflet-control-zoom-out").click();
      await expect.poll(zoomScale).not.toBe(scale);
      await expect(page.locator("#map .leaflet-zoom-anim")).toHaveCount(0);
    }
    await walkByMapClick(page, { minDistancePx: 200 });
    await waitForRefresh(page);

    // THE POINT: the window still moved with the user, outage or not.
    await expect.poll(groundCentre, REPAINT).not.toBe(before);
    const { walkedM, groundAheadM } = await userAndGround(page);
    expect(walkedM).toBeGreaterThan(1500);
    expect(walkedM).toBeLessThan(5000);
    expect(groundAheadM).toBeGreaterThan(750);
  });
});
