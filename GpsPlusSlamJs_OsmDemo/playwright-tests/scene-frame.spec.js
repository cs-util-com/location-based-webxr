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

import { test, expect } from "./e2e-test.js";

import {
  APP_LOOK_TOKEN,
  AT_FIXTURE,
  stubNetwork,
  waitForRefresh,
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

test.describe("one world to the whole Earth", () => {
  // Small: the software renderer pays for every pixel of air and clouds.
  test.use({ viewport: { width: 480, height: 360 } });

  // WHY THIS TEST MATTERS. The globe costs megabytes. A link that leaves it
  // out must not fetch a byte of it, and `world=zoom` only once the user zooms
  // out.
  test("asks for the globe only at the zoom-out @pr", async ({ page }) => {
    await stubNetwork(page);
    const asked = watchGlobeRequests(page);
    const scene = page.locator("#scene");

    await page.goto(`${AT_FIXTURE}&world=off`);
    await waitForRefresh(page);
    expect(asked).toEqual([]);
    expect(await scene.getAttribute("data-world")).toBeNull();

    await page.goto(`${AT_FIXTURE}&world=zoom&ring=off`);
    await expect(scene).toHaveAttribute("data-world", "city", REPAINT);
    await waitForRefresh(page);
    expect(asked).toEqual([]);

    const globe = page.waitForRequest(/world-globe/);
    const box = await scene.boundingBox();
    if (box === null) throw new Error("the scene has no box");
    await page.mouse.move(box.x + box.width / 2, box.y + 0.8 * box.height);
    await expect(async () => {
      await page.mouse.wheel(0, 1000);
      await expect(scene).not.toHaveAttribute("data-world", "city", {
        timeout: 500,
      });
    }).toPass(REPAINT);
    await globe;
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
  });

  // WHY THIS TEST MATTERS. The whole way through the real renderer: a broken
  // shader or a globe that never settles shows nowhere else.
  test("goes out to the whole Earth and returns to the city", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await stubNetwork(page);
    const scene = page.locator("#scene");
    await page.goto(`${AT_FIXTURE}&world=zoom&zoomrun=20&ring=off`);
    await expect(scene).toHaveAttribute("data-world", "globe", {
      timeout: 120_000,
    });
    await expect(scene).toHaveAttribute("data-zoomrun", "done", {
      timeout: 90_000,
    });
    await expect(scene).toHaveAttribute("data-world", "city", REPAINT);
  });
});

test.describe("the land around the city (`farland=on`)", () => {
  test("comes with the first houses, while the neighbours still load", async ({
    page,
  }) => {
    // WHY THIS TEST MATTERS. The neighbour cells take up to a minute more
    // than the first houses, which stand on a plate until the land comes. The
    // neighbours' answers are held, so land that waited for them never comes.
    const counts = await stubNetwork(page, { holdOtherTiles: true });
    await page.goto(`${AT_FIXTURE}&farland=on`);
    const scene = page.locator("#scene");
    await expect(scene).toHaveAttribute("data-far-land", /^\d+$/, {
      timeout: 60_000,
    });
    await expect(scene).toHaveAttribute("data-ring", "loading");
    counts.releaseOverpass();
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

    await expect.poll(groundCentre, REPAINT).toBe("0,0");
    await expect(scene).toHaveAttribute("data-ground-reach", "2400");

    await walkByMapClick(page);
    await waitForRefresh(page);

    // THE POINT: the window still moved with the user, outage or not.
    await expect.poll(groundCentre, REPAINT).not.toBe("0,0");
    const moved = (await groundCentre()) ?? "";
    const [dx, dy] = moved.split(",").map(Number);
    expect(Math.hypot(dx ?? 0, dy ?? 0)).toBeGreaterThan(20);
  });
});
