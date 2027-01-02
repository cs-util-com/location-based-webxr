// @ts-check
/**
 * The building shadows in the city view (`?cityShadows=`, `city-shadows.ts`):
 * the light dialog's switch, the shadow that follows the time slider, an
 * orbit that renders no map, and a timelapse whose map renders follow the
 * sun steps rather than the frames.
 */
import { test, expect } from "./e2e-test.js";

import {
  REPAINT,
  settledFrame,
  stubNetwork,
  waitForRefresh,
} from "./fixtures.js";

/**
 * The June 21 morning: a fixed date, so the sun's path never moves with the
 * season. 07:00 and 17:00 (apparent solar), not 10:00 and 16:00: from the
 * fixture's default view the 10:00 shadows fall mostly behind what casts
 * them (68, 1 and 0 pixels darkened at the thresholds below, 2026-11-29);
 * the darkened counts measured then, per threshold:
 * 07:00 788/196/21, 08:00 379/64/8, 09:00 196/1/0, 10:00 68/1/0,
 * 17:00 3881/1879/967, 18:00 11666/4486/1810.
 */
// Without cars: a car that drives changes pixels between two pictures that
// differ in their shadows only, and a view with one in it never goes quiet.
const JUNE_MORNING = `/?lat=${50.9231}&lng=${6.9445}&date=2026-06-21&time=07:00&ao=off&without=cars`;

/** The darkening thresholds the masks are swept over (luma levels, 0-255). */
const THRESHOLDS = [10, 20, 40];

/**
 * The least darkened pixels per threshold, for each mask (the pixels in one
 * mask and not the other need half of it). About a third of the morning's
 * measured counts (788, 196, 21 at 07:00; the afternoon's are larger): a
 * shadow that weakened to a third, or a mask that stayed equal, fails it.
 */
const SHADOW_MASK_FLOORS = [250, 60, 6];

/**
 * Switches the building shadows through the light dialog (the l key opens
 * it, Escape closes it; no pointer touches the scene), waits for the view's
 * tier and for the switch to leave its in-progress state.
 */
async function setShadows(page, on) {
  const dialog = page.locator("#light-dialog");
  if (await dialog.isHidden()) await page.locator("body").press("l");
  await expect(dialog).toBeVisible();
  const box = page.locator("#light-shadows");
  await box.evaluate((el, checked) => {
    if (!(el instanceof HTMLInputElement) || el.checked === checked) return;
    el.checked = checked;
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }, on);
  const view = page.locator("#scene");
  if (on) {
    await expect(view).not.toHaveAttribute("data-city-shadows", "off", REPAINT);
  } else {
    await expect(view).toHaveAttribute("data-city-shadows", "off", REPAINT);
  }
  await expect(box).toBeEnabled(REPAINT);
  await expect(box).toBeChecked({ checked: on });
  await page.locator("body").press("Escape");
  await expect(dialog).toBeHidden();
}

/**
 * One orbit drag across the scene's middle: MapControls rotates on the
 * right button (a left drag is a pan), so the target and the distance stay
 * and no map has a reason to render.
 */
async function rotate(page, dx) {
  const box = await page.locator("#scene canvas").boundingBox();
  if (box === null) throw new Error("no canvas box");
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down({ button: "right" });
  await page.mouse.move(cx + dx, cy, { steps: 4 });
  await page.mouse.up({ button: "right" });
}

/** The map renders so far (`data-city-shadow-renders`). */
const renders = (page) =>
  page.locator("#scene").getAttribute("data-city-shadow-renders").then(Number);

/**
 * Stores, under `maskKey`, for each threshold the pixels whose largest
 * channel drop from frame `offKey` to frame `onKey` reaches it: the same
 * pixel compared with itself, so the scene's own detail cancels out.
 */
const storeMask = (page, maskKey, onKey, offKey) =>
  page.evaluate(
    ([m, a, b, thresholds]) => {
      const w = /** @type {any} */ (window);
      const on = w[a].data;
      const off = w[b].data;
      if (on.length !== off.length)
        throw new Error("the frames differ in size");
      const masks = thresholds.map(() => new Uint8Array(on.length / 4));
      for (let i = 0; i < on.length; i += 4) {
        let drop = 0;
        for (let c = 0; c < 3; c += 1)
          drop = Math.max(drop, off[i + c] - on[i + c]);
        thresholds.forEach((t, k) => {
          if (drop >= t) masks[k][i / 4] = 1;
        });
      }
      w[m] = masks;
      return masks.map((mask) => mask.reduce((n, v) => n + v, 0));
    },
    [maskKey, onKey, offKey, THRESHOLDS],
  );

/** Per threshold, the pixels in mask `a` and not in mask `b`. */
const onlyIn = (page, a, b) =>
  page.evaluate(
    ([x, y]) => {
      const w = /** @type {any} */ (window);
      return w[x].map((mask, k) =>
        mask.reduce((n, v, i) => n + (v === 1 && w[y][k][i] === 0 ? 1 : 0), 0),
      );
    },
    [a, b],
  );

/** Moves the time slider to the first step at or after `time` (apparent solar) on 2026-06-21. */
async function slideTo(page, time) {
  await page.evaluate(async (hhmm) => {
    // A dev-server URL resolved from the page root, as in scene-3d.spec.js.
    const clock = await import("/src/sun-clock.ts");
    const place = { lat: 50.9231, lng: 6.9445 };
    const hours = clock.parseSolarTime(hhmm);
    if (hours === null) throw new Error(`bad time ${hhmm}`);
    const pinned = clock.instantAt(
      { year: 2026, month: 6, day: 21 },
      place,
      hours,
    );
    const input = document.getElementById("sun-time");
    if (!(input instanceof HTMLInputElement)) throw new Error("no #sun-time");
    const steps = Number(input.max);
    input.value = String(
      Math.ceil(clock.instantToSlider(pinned, place) * steps - 1e-9),
    );
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, time);
}

/** Waits until `data-frames` stops rising (two polls 500 ms apart agree). */
async function untilQuiet(page) {
  const scene = page.locator("#scene");
  let previous = -1;
  await expect
    .poll(
      async () => {
        const now = Number(await scene.getAttribute("data-frames"));
        const unchanged = now === previous;
        previous = now;
        return unchanged;
      },
      { timeout: 30_000, intervals: [500] },
    )
    .toBe(true);
}

test.describe("the building shadows", () => {
  // WHY THIS TEST MATTERS: it answers whether the buildings cast shadows
  // that move with the sun. Mask A is the ground the morning shadows
  // darken, mask B the ground the afternoon shadows darken, each the same
  // pixel with shadows on and off, so only the shadows differ. The
  // shadows must darken ground at both suns, leave ground the morning
  // darkened and reach ground it did not; and an orbit, which changes no
  // shadow, must render no map and let the scene go quiet.
  //
  // RECORDED MUTATION (run once, locally, 2026-11-29): dropping the
  // sun-step re-render (`sunChanged` keeping the first sun) fails "the
  // slider re-renders the maps"; with that check skipped it fails "A not B
  // at 10": the masks stay almost equal (A not B 3/6/1 and B not A 53/20/14
  // against 782/196/21 and 3909/1871/969 unmutated).
  test("the shadows darken the ground, follow the time slider, and an orbit renders no map @pr", async ({
    page,
  }) => {
    await stubNetwork(page);
    // Damping off: with it, an orbit eases for about 170 frames, which on a
    // software renderer is over a minute before the scene goes quiet.
    await page.goto(`${JUNE_MORNING}&cityShadows=1&damping=off`);
    await waitForRefresh(page);
    const view = page.locator("#scene");
    await expect(view).toHaveAttribute("data-city-shadows", "high");

    await test.step("mask A: the morning, on then off", async () => {
      await settledFrame(page, "__shAOn");
      await setShadows(page, false);
      await settledFrame(page, "__shAOff");
    });

    const before = await test.step("on again, drawn", async () => {
      await setShadows(page, true);
      await settledFrame(page, "__shReady");
      return renders(page);
    });

    await test.step("the slider re-renders the maps", async () => {
      await slideTo(page, "17:00");
      await expect.poll(() => renders(page), REPAINT).toBeGreaterThan(before);
    });

    await test.step("mask B: the afternoon, on then off", async () => {
      // Shadows are not switched on again after the slider: this "on" frame
      // is the slider's render, not a re-enable's.
      await settledFrame(page, "__shBOn");
      await setShadows(page, false);
      await settledFrame(page, "__shBOff");
    });

    const a = await storeMask(page, "__maskA", "__shAOn", "__shAOff");
    const b = await storeMask(page, "__maskB", "__shBOn", "__shBOff");
    const aNotB = await onlyIn(page, "__maskA", "__maskB");
    const bNotA = await onlyIn(page, "__maskB", "__maskA");
    console.log(
      `building shadows, darkened pixels at thresholds ${THRESHOLDS.join("/")}: A ${a.join("/")}, B ${b.join("/")}, A not B ${aNotB.join("/")}, B not A ${bNotA.join("/")}`,
    );
    // FLOORS from the measured counts at all three thresholds (see the
    // comment above SHADOW_MASK_FLOORS).
    THRESHOLDS.forEach((t, k) => {
      const floor = SHADOW_MASK_FLOORS[k];
      expect(a[k], `mask A at ${t}`).toBeGreaterThan(floor);
      expect(b[k], `mask B at ${t}`).toBeGreaterThan(floor);
      expect(aNotB[k], `A not B at ${t}`).toBeGreaterThan(floor / 2);
      expect(bNotA[k], `B not A at ${t}`).toBeGreaterThan(floor / 2);
    });

    await test.step("an orbit renders no map and the scene goes quiet", async () => {
      await setShadows(page, true);
      await settledFrame(page, "__shOrbit");
      const atOrbit = await renders(page);
      const framesAtOrbit = Number(await view.getAttribute("data-frames"));
      await rotate(page, 80);
      await untilQuiet(page);
      expect(Number(await view.getAttribute("data-frames"))).toBeGreaterThan(
        framesAtOrbit,
      );
      expect(await renders(page)).toBe(atOrbit);
    });
  });

  // WHY THIS TEST MATTERS: the time-of-day look changes its weights as a
  // timelapse plays; a map that re-rendered on a weight change or per frame
  // would cost a shadow pass every frame on the phone. The maps may render
  // only on sun steps: two maps a step at most. A timelapse alone draws
  // about one frame per sun step (a CI run read 5 frames for 4 steps), and
  // then per-step and per-frame renders give the same count; so the test
  // orbits while the timelapse runs (an orbit renders no map, the test
  // above) until the window holds a sun step and at least 3 more frames
  // than steps, which puts per-frame renders at least 6 over the bound, or
  // until the renders already break the bound. The window is that state,
  // not a number of renders, so it holds however long a frame takes (on a
  // software GPU, seconds).
  //
  // THE WINDOW'S EDGES ARE CUTS WHERE THE MAPS HAVE CAUGHT UP WITH THE SUN
  // STEPS. `data-sun-steps` counts a step before the frame that renders its
  // maps; an edge read in that gap counts a step without its two maps, and
  // at the start that puts one pair too many in the window. Each edge is
  // read in one page call, where `data-city-shadow-sun-steps` equals
  // `data-sun-steps`. Read so, the window opens at once, with no warm-up
  // orbit before it: three local runs without one held exactly two maps a
  // step.
  //
  // THE NEIGHBOUR CELLS ARE IN THE CITY BEFORE THE WINDOW OPENS. When the last
  // of them joins, the casters change and both maps render without a sun step,
  // rightly, which put one pair too many in the window.
  //
  // RECORDED MUTATION (run once, in CI, 2026-11-29): maps forced to render
  // every frame (a random part appended to the caster generation in
  // `city-shadows.ts`) fails the bound, with the frames precondition held:
  // 12 frames, 8 sun steps, 26 map renders against at most 16, and on the
  // retry 22 frames, 15 steps, 54 renders against at most 30.
  // The same mutation against the window above, run locally: 17 frames,
  // 8 sun steps, 34 map renders against at most 16.
  test("in a timelapse the maps render only on sun steps", async ({ page }) => {
    await stubNetwork(page);
    await page.goto(
      `/?lat=${50.9231}&lng=${6.9445}&date=2026-06-21&scheme=timeofday&timelapse=600&cityShadows=1&ao=off`,
    );
    await waitForRefresh(page);
    const view = page.locator("#scene");
    await expect(view).toHaveAttribute("data-city-shadows", "high");
    await expect(view).toHaveAttribute("data-ring", "ready", REPAINT);
    const counts = () =>
      page.evaluate(() => {
        const d = document.getElementById("scene")?.dataset ?? {};
        return {
          frames: Number(d["frames"]),
          steps: Number(d["sunSteps"]),
          caughtUp: Number(d["cityShadowSunSteps"]),
          renders: Number(d["cityShadowRenders"]),
        };
      });
    const read = async () => {
      let cut;
      await expect
        .poll(async () => {
          cut = await counts();
          return cut.caughtUp === cut.steps;
        }, REPAINT)
        .toBe(true);
      return cut;
    };
    const start = await read();
    let dx = 40;
    // The cut the window ended on: a stray pair can heal over later steps
    // (a step whose far map is current renders one map), so the bound is
    // held to the cut that broke it, never to a later one.
    let end = start;
    await expect
      .poll(
        async () => {
          // Frames between sun steps: each drag eases out over a few.
          dx = -dx;
          await rotate(page, dx);
          const now = await read();
          end = now;
          const steps = now.steps - start.steps;
          const broken = now.renders - start.renders > 2 * steps;
          return (
            broken || (steps > 0 && now.frames - start.frames >= steps + 3)
          );
        },
        { timeout: 30_000 },
      )
      .toBe(true);
    const frames = end.frames - start.frames;
    const steps = end.steps - start.steps;
    const mapRenders = end.renders - start.renders;
    console.log(
      `timelapse with shadows: ${frames} frames, ${steps} sun steps, ${mapRenders} map renders`,
    );
    expect(mapRenders).toBeLessThanOrEqual(2 * steps);
    expect(steps).toBeGreaterThan(0);
    expect(
      frames,
      "frames between sun steps, so per-frame renders would show",
    ).toBeGreaterThanOrEqual(steps + 3);
  });
});
