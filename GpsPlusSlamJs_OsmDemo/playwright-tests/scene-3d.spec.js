// @ts-check
/**
 * The 3D pane: what it draws, how it lays out at any device pixel ratio, the
 * lighting controls and the POI models. The slowest file in the suite, because
 * every test here rasterises WebGL in software.
 *
 * Split out of the single 4 486-line `osm-demo.spec.js` so the suite's shape
 * and its growth are visible; `fixtures.js` carries the shared setup and the
 * reasoning for why the whole suite is offline.
 */

import { readFile } from "node:fs/promises";
import { test, expect } from "./e2e-test.js";

import {
  AT_FIXTURE,
  countNonSkyPixels,
  diffFromStash,
  expectCanvasFillsContainer,
  installFrameProbe,
  stashFrame,
  stashStableFrame,
  stubNetwork,
  waitForRefresh,
  enableCellLayer,
  REPAINT,
  pinQuestClock,
  expectNoPanelOpen,
  setting,
  settledFrame,
  focusPageForHotkeys,
  SUN_PIN_DATE,
} from "./fixtures.js";

test.describe("the 3D view", () => {
  test("draws pixels and buildings, repaints after a resize, shows the terrain as a ramp, and the GPU path matches the CPU one @pr", async ({
    page,
  }) => {
    // THREE READ-MOSTLY BEHAVIOURS ON ONE BOOT, kept in file order so nothing
    // had to be moved to fuse them. The middle one resizes the viewport and
    // therefore PUTS IT BACK before it ends: the building step after it isolates
    // its pixels with a `min > 110 && max - min < 40` predicate whose counts were
    // measured at the boot size, and handing it a 1000x700 canvas would change
    // what it is counting for a reason that has nothing to do with buildings.
    //
    // `ao=off`: the GPU step compares the CPU ground against the GPU ground,
    // and the AO is drawn only on the first (it is off while the ground is
    // displaced on the GPU), so with it on the A/B would count the AO.
    await stubNetwork(page);
    await page.goto(`${AT_FIXTURE}&ao=off`);
    await waitForRefresh(page);

    await test.step("actually draws pixels, not just a canvas element", async () => {
      const canvas = page.locator("#scene canvas");
      await expect(canvas).toBeVisible();
      // THE PHYSICAL SKY, not the fallback: every lighting claim in this suite,
      // the heat-ramp loudness margin above all, was measured under it, and the
      // fallback is silent.
      await expect(page.locator("#scene")).toHaveAttribute(
        "data-sky",
        "physical",
      );

      // THE PIXEL PROOF. A present canvas of the right size proves nothing: a
      // scene with the camera inside a wall, a mesh with no geometry, or a render
      // that never ran all produce exactly that. This reads the drawing buffer
      // (which is why the renderer sets `preserveDrawingBuffer`) and counts
      // pixels that are not the background colour.
      const painted = await page.evaluate(() => {
        const el = document.querySelector("#scene canvas");
        if (!(el instanceof HTMLCanvasElement)) return -1;
        const probe = document.createElement("canvas");
        probe.width = el.width;
        probe.height = el.height;
        const ctx = probe.getContext("2d");
        if (ctx === null) return -1;
        ctx.drawImage(el, 0, 0);
        const { data } = ctx.getImageData(0, 0, probe.width, probe.height);
        // Background is #11131a; anything meaningfully lighter is geometry.
        let count = 0;
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          if (r + g + b > 0x11 + 0x13 + 0x1a + 60) count++;
        }
        return count;
      });

      expect(painted).toBeGreaterThan(500);
    });

    await test.step("lays out at its container's size at dpr 1", async () => {
      // The desktop half of the high-dpr layout check below: at dpr 1 the
      // attribute size and the container size coincide, so this guards a
      // future change that sizes the canvas some third way. It rides this
      // boot (desktop viewport, dpr 1) instead of paying a boot of its own.
      await expectCanvasFillsContainer(page);
    });

    await test.step("repaints after a viewport resize, without waiting for a camera drag", async () => {
      // WHY THIS TEST MATTERS (finding R2-3). The view renders ON DEMAND — a
      // permanent rAF loop was measured and rejected (it made this suite ~6x
      // slower and would burn phone battery repainting a static city), so frames
      // are scheduled only from the `controls` change event and the render entry
      // points. `resize()` updated the renderer and the camera and scheduled
      // NOTHING. Setting `canvas.width`/`height` clears the drawing buffer, so
      // the pane went blank and STAYED blank until the user happened to drag the
      // camera — which is exactly how it was reported ("bis zum nächsten Mal,
      // wenn ich die Kamera dragge, dann ist es wieder da").
      //
      // The pixel step above cannot catch this: it only ever looks at one
      // viewport. The assertion has to be "resize, then look, WITHOUT touching
      // the camera" — any pointer interaction repairs the symptom and makes a
      // broken build pass.
      //
      // NO PRE-RESIZE TO A "KNOWN DESKTOP WIDTH" HERE, and the missing line is a
      // fix rather than an omission. While this was its own test that
      // `setViewportSize` ran BEFORE `goto`, so the scene was painted once at a
      // stable size and the reading below was safe. Sharing a boot moved it
      // AFTER the paint, where resizing clears the drawing buffer and the very
      // next `painted()` races the repaint that refills it — it read 0 against a
      // `> 500` floor, in a serial run, with the scene plainly on screen. The
      // boot viewport is already a known desktop width, so the line bought
      // nothing and cost a race.
      const canvas = page.locator("#scene canvas");
      await expect(canvas).toBeVisible();

      /** Non-background pixels in the drawing buffer. Same probe as above. */
      const painted = () =>
        page.evaluate(() => {
          const el = document.querySelector("#scene canvas");
          if (!(el instanceof HTMLCanvasElement)) return -1;
          const probe = document.createElement("canvas");
          probe.width = el.width;
          probe.height = el.height;
          const ctx = probe.getContext("2d");
          if (ctx === null) return -1;
          ctx.drawImage(el, 0, 0);
          const { data } = ctx.getImageData(0, 0, probe.width, probe.height);
          let count = 0;
          for (let i = 0; i < data.length; i += 4) {
            if (data[i] + data[i + 1] + data[i + 2] > 0x11 + 0x13 + 0x1a + 60) {
              count++;
            }
          }
          return count;
        });

      expect(await painted()).toBeGreaterThan(500);

      // WAIT FOR THE SCENE TO GO QUIESCENT BEFORE RESIZING, or this test is
      // flaky in the direction that hides the bug. `waitForRefresh` returns when
      // the status line says "N cells", but the startup terrain load schedules
      // its own frame through `setTerrain`, and that frame can land AFTER the
      // resize — repainting the canvas for a reason unrelated to `resize()` and
      // making a broken build pass. (Observed: this test passed once against
      // unfixed code for exactly that reason before the wait was added.)
      //
      // Polling for a stable drawing buffer rather than sleeping: the condition
      // being waited on is "nothing is repainting any more", which is precisely
      // what two identical reads establish.
      const fingerprint = () =>
        page.evaluate(() => {
          const el = document.querySelector("#scene canvas");
          return el instanceof HTMLCanvasElement ? el.toDataURL() : "";
        });
      let previous = await fingerprint();
      await expect
        .poll(async () => {
          const current = await fingerprint();
          const stable = current === previous;
          previous = current;
          return stable;
        }, REPAINT)
        .toBe(true);

      // Still a DESKTOP width, so the mobile overlay layout does not change what
      // is on screen for reasons unrelated to repainting.
      await page.setViewportSize({ width: 1000, height: 700 });

      // Poll rather than assert once: the repaint is one rAF away, and the
      // resize listener has to run first. A bare read races the frame.
      await expect.poll(painted, REPAINT).toBeGreaterThan(500);

      // BACK TO THE BOOT SIZE for the step after this one — see the note at the
      // top of this test. The claim above has already been asserted, so
      // restoring costs nothing but one more repaint.
      await page.setViewportSize({ width: 1280, height: 720 });
      await expect.poll(painted, REPAINT).toBeGreaterThan(500);
    });

    await test.step("renders the BUILDINGS, not just the affordance grid", async () => {
      // WHY THIS TEST EXISTS, and why the one below it was not enough. "actually
      // draws pixels" counts everything that is not the background, so the hex grid
      // alone satisfies it — and that is exactly what shipped: every
      // `MeshStandardMaterial` in the scene (buildings, trees, ground plane, plates)
      // failed to compile its fragment shader, leaving a scene of nothing but the
      // grid, while a green suite and a status line reporting "21 volumes" both said
      // it was fine.
      //
      // Buildings are keyed on NEUTRALITY, not brightness. The material is 0xc8ccd8
      // but it renders at about (133,137,148) once lit, so a brightness threshold
      // picked by eye from the source colour misses them entirely — which is exactly
      // what the first version of this test did, reporting 0 while the buildings were
      // plainly on screen in the captured PNG.
      //
      // Everything else in the frame is either saturated (the heat ramp's purples and
      // teals), blue (the sky, up to 92,108,140 — and max-min 48) or dark (the ground,
      // 0x3a4356). Only the buildings are simultaneously bright and near-grey, so
      // `min > 110 && max - min < 40` isolates them — the predicate below. Measured,
      // not guessed: 13,874 pixels at the default framing.

      const buildingPixels = () =>
        page.evaluate(() => {
          const el = document.querySelector("#scene canvas");
          if (!(el instanceof HTMLCanvasElement)) return -1;
          const probe = document.createElement("canvas");
          probe.width = el.width;
          probe.height = el.height;
          const ctx = probe.getContext("2d");
          if (ctx === null) return -1;
          ctx.drawImage(el, 0, 0);
          const { data } = ctx.getImageData(0, 0, probe.width, probe.height);
          let count = 0;
          for (let i = 0; i < data.length; i += 4) {
            const r = data[i] ?? 0;
            const g = data[i + 1] ?? 0;
            const b = data[i + 2] ?? 0;
            const max = Math.max(r, g, b);
            const min = Math.min(r, g, b);
            if (min > 110 && max - min < 40) count++;
          }
          return count;
        });

      // The fixture has 21 building volumes at the default framing. A generous floor:
      // the assertion that matters is "not zero", because zero is what a shader that
      // failed to compile produces.
      await expect.poll(buildingPixels, REPAINT).toBeGreaterThan(2000);
    });

    // THE GROUND BEHAVIOURS RIDE THE SAME DESKTOP BOOT (they were a second
    // per-PR test with an identical boot). They come after the pixel, resize
    // and building steps because the ramp step changes the ground mode, and
    // the ramp step has to precede the A/B that changes it again.
    await test.step("shows the terrain as a height ramp, which is the default ground", async () => {
      // WHY THIS TEST MATTERS (W24, DEC-R2-25). The ramp exists to answer "did the
      // DEM load, or is this place simply flat?" — a question DEC-R2-1's deliberately
      // near-flat look leaves to a single number in the status line. A ramp that is
      // built but never reaches the screen answers nothing, and that is not a
      // hypothetical here: the plates layer spent ten work items in exactly that
      // state, counted and reported and completely invisible.
      //
      // So this asserts PIXELS, and asserts the ramp's own colours rather than "the
      // canvas changed". The ramp is saturated by construction and the scene it
      // replaces is not — every other surface in this view is a desaturated blue-grey
      // — so counting strongly-saturated pixels distinguishes the ramp from any
      // amount of ordinary repainting.

      // Counts the ramp's OWN two ends, not "saturated pixels".
      //
      // The first version of this counted saturation, and it would have passed on a
      // ground rendered entirely in `NO_DATA_RGB` magenta — which is the exact
      // failure the ramp exists to make visible, so the test would have been green
      // on the worst possible output. Measured before it was rewritten: the real
      // ramp's floor renders as rgb(64,64,160) and its top as rgb(224,224,224),
      // after three's linear-to-sRGB output conversion.
      //
      // Asserting BOTH ends is what makes it a ramp rather than a flat wash: cool
      // for the low ground, bright and neutral for the high ground. Magenta
      // (255,0,255) satisfies neither — blue does not lead red, and green is 0.
      const rampEnds = () =>
        page.evaluate(() => {
          const el = document.querySelector("#scene canvas");
          if (!(el instanceof HTMLCanvasElement))
            return { cool: -1, bright: -1 };
          const probe = document.createElement("canvas");
          probe.width = el.width;
          probe.height = el.height;
          const ctx = probe.getContext("2d");
          if (ctx === null) return { cool: -1, bright: -1 };
          ctx.drawImage(el, 0, 0);
          const { data } = ctx.getImageData(0, 0, probe.width, probe.height);
          let cool = 0;
          let bright = 0;
          for (let i = 0; i < data.length; i += 4) {
            const r = data[i] ?? 0;
            const g = data[i + 1] ?? 0;
            const b = data[i + 2] ?? 0;
            // Blue leads BOTH others by a clear margin — the ramp's floor. The sky
            // gradient is also blue-ish but far less separated, and the untinted
            // ground is a near-neutral blue-grey.
            if (b > r + 60 && b > g + 60) cool += 1;
            // Bright and near-neutral — the ramp's top stop.
            if (r > 190 && g > 190 && b > 170) bright += 1;
          }
          return { cool, bright };
        });

      // THE SPAN, MEASURED RELATIVE TO THE FRAME ITSELF.
      //
      // `bright` above is an ABSOLUTE band (`r > 190 && g > 190 && b > 170`)
      // and ACESFilmicToneMapping re-maps every colour in the scene. An
      // absolute band is exactly the assertion that then goes red for the
      // right reason and gets "fixed" by lowering the number until it passes
      // again — which ends with a suite that cannot detect anything.
      //
      // The claim being made is "the ramp SPANS rather than washing out", and
      // that claim never depended on the top stop being at 190. Measuring the
      // spread of the frame's own luma says the same thing and survives any
      // exposure change. The absolute counts are kept alongside as a floor of
      // zero — they still catch "nothing was drawn" — but the span is what
      // carries the meaning.
      const rampSpan = () =>
        page.evaluate(() => {
          const el = document.querySelector("#scene canvas");
          if (!(el instanceof HTMLCanvasElement)) return -1;
          const probe = document.createElement("canvas");
          probe.width = el.width;
          probe.height = el.height;
          const ctx = probe.getContext("2d");
          if (ctx === null) return -1;
          ctx.drawImage(el, 0, 0);
          const { data } = ctx.getImageData(0, 0, probe.width, probe.height);
          const lumas = [];
          for (let i = 0; i < data.length; i += 4) {
            lumas.push(
              0.2126 * (data[i] ?? 0) +
                0.7152 * (data[i + 1] ?? 0) +
                0.0722 * (data[i + 2] ?? 0),
            );
          }
          lumas.sort((a, b) => a - b);
          // p95 − p5, not max − min: one stray specular highlight or one dark
          // window would otherwise decide the answer.
          const at = (q) => lumas[Math.floor(lumas.length * q)] ?? 0;
          return at(0.95) - at(0.05);
        });

      // THE MAGENTA GUARD, STATED DIRECTLY.
      //
      // The comment above explains that the first version of this test counted
      // saturation and would have passed on a ground rendered entirely in
      // `NO_DATA_RGB` magenta — the exact failure the ramp exists to make
      // visible. That guard was implicit in the two-ended band test. Now it is
      // its own assertion, so it cannot be lost when a band is re-tuned.
      const magenta = () =>
        page.evaluate(() => {
          const el = document.querySelector("#scene canvas");
          if (!(el instanceof HTMLCanvasElement)) return -1;
          const probe = document.createElement("canvas");
          probe.width = el.width;
          probe.height = el.height;
          const ctx = probe.getContext("2d");
          if (ctx === null) return -1;
          ctx.drawImage(el, 0, 0);
          const { data } = ctx.getImageData(0, 0, probe.width, probe.height);
          let count = 0;
          for (let i = 0; i < data.length; i += 4) {
            const r = data[i] ?? 0;
            const g = data[i + 1] ?? 0;
            const b = data[i + 2] ?? 0;
            // Red and blue both high, green absent — the shape of magenta at
            // any exposure, which is why it is written as a relationship rather
            // than as three thresholds.
            if (r > g + 80 && b > g + 80) count += 1;
          }
          return count;
        });

      // THE RAMP IS NO LONGER THE DEFAULT, so it has to be selected before it
      // can be asserted on pixels.
      //
      // The claim this step makes is unchanged and is still the valuable one —
      // "choosing the ramp actually reaches the screen", which is what R5-3 was
      // really about. What changed is only that the ramp is now one mode among
      // three appearances rather than the state a fresh load lands in; the
      // default is asserted by the ground-mode picker test instead.
      await setting(page, "#ground-mode", (c) => c.selectOption("cpu-ramp"));
      await expect
        .poll(async () => (await rampEnds()).cool, REPAINT)
        .toBeGreaterThan(20_000);
      // Both ends present, so the ramp spans rather than washing out. Generous
      // floors: what this guards against produces zero of one or both.
      await expect
        .poll(async () => (await rampEnds()).bright, REPAINT)
        .toBeGreaterThan(500);
      // The same claim, made without an absolute band so it survives tone
      // mapping. 40 luma of spread is far below what a working ramp produces
      // and far above what a flat wash does.
      await expect.poll(rampSpan, REPAINT).toBeGreaterThan(40);
      // And it is a RAMP, not the no-data colour. A ground that failed to fetch
      // its DEM is entirely magenta, which the two bands above cannot see.
      await expect.poll(magenta, REPAINT).toBeLessThan(20_000);

      // And it goes away again on the plain entry: an appearance that cannot be
      // turned off is a change to the primary look, which is what DEC-R2-1 forbids
      // — the neutral ground has to stay reachable for the comparison R5-2 is about.
      await setting(page, "#ground-mode", (c) => c.selectOption("cpu"));
      await expect
        .poll(async () => (await rampEnds()).cool, REPAINT)
        .toBeLessThan(2000);

      // ...and comes back, on the OTHER strategy, which is the five-way form's
      // whole point: the ramp is not tied to one displacement path.
      await setting(page, "#ground-mode", (c) => c.selectOption("gpu-ramp"));
      await expect
        .poll(async () => (await rampEnds()).cool, REPAINT)
        .toBeGreaterThan(20_000);
    });

    await test.step("displaces the ground on the GPU, and it matches the CPU path", async () => {
      // WHY THIS TEST CARRIES MORE THAN USUAL. The GPU path is custom GLSL injected
      // into MeshStandardMaterial via onBeforeCompile — the exact surface that took
      // the entire scene down for ten work items when `scene.environment` was set.
      // jsdom cannot compile a shader, so nothing in the unit suite can tell you
      // this code even builds.
      //
      // Three things are asserted, and the first is the one that would have caught
      // the original outage: the console stays clean, so a shader that fails to
      // compile fails HERE rather than being logged and silently not drawn.
      const errors = [];
      page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
      });
      page.on("pageerror", (error) => errors.push(String(error)));

      // A PER-PIXEL comparison, and the threshold is measured rather than chosen.
      //
      // The first version of this compared whole-frame channel sums and allowed 5 %
      // — and it passed with the shader's displacement line deleted, because the
      // fixture's relief moves the summed frame by well under 5 %. It was a vacuous
      // test, caught by mutating the shader rather than by reading it.
      //
      // Counting pixels that differ by more than 3 levels separates the two cases
      // decisively:
      //
      //   GPU displacement working    116 differing pixels of 430 686
      //   GPU displacement deleted   8990 differing pixels of 430 686
      //
      // 77x apart, so 2000 is a floor with enormous margin in both directions. The
      // 116 are real and expected: the CPU path interpolates in float64 and the GPU
      // path samples a half-float texture, so bit-identical output was never the
      // claim. The claim is that they describe the same ground.
      // THE FRAME STAYS IN THE PAGE. This used to return the whole buffer as a JS
      // array — 1280 x 720 x 4 = 3 686 400 elements, serialised over CDP, twice —
      // which made this the slowest test in the suite by a wide margin at 53 s.
      // Stashing the first frame on `window` and doing the comparison in the page
      // ships one integer instead, and asserts exactly the same thing.
      // The probe itself lives in `fixtures.js`, because three tests wanted it and
      // three inline copies is three places for the metric to drift.
      // BOTH APPEARANCES MUST MATCH, or this compares colours instead of geometry.
      // The picker gained a ramp axis in W6 and the DEFAULT is now `cpu-ramp`, so
      // taking the "CPU" frame from the default and the "GPU" frame from `gpu` was
      // comparing ramp-coloured ground against neutral ground — thousands of
      // differing pixels, and nothing to do with displacement. Pinning the plain
      // entry on both sides keeps the A/B about the thing it is named after.
      await installFrameProbe(page);
      await setting(page, "#ground-mode", (c) => c.selectOption("cpu"));
      expect(await stashFrame(page)).toBeGreaterThan(0);
      await expect(page.locator("#status")).toContainText(/ground cpu \d/);

      // The A/B switch is a five-state picker since W6; "GPU ground" is one of its
      // options rather than a checkbox of its own.
      await setting(page, "#ground-mode", (c) => c.selectOption("gpu"));
      await expect(page.locator("#status")).toContainText(/ground gpu \d/);
      const { differing, anyLit } = await diffFromStash(page, 3, true);

      // SAME GROUND. If the two disagreed, switching the toggle would move the
      // buildings relative to the terrain and the GPU would be a second source of
      // truth for ground height — the defect DEC-R2-21 rejected geo-three for, and
      // it would be self-inflicted here. The arithmetic is asserted exactly in
      // terrain-texture.test.ts; this proves the SHADER implements that arithmetic.
      //
      // `-1` means the stash or the canvas was missing, which must fail rather
      // than sail through as "fewer than 2000 differing pixels".
      expect(differing).toBeGreaterThanOrEqual(0);
      expect(differing).toBeLessThan(2000);

      // And something was actually drawn, in the GPU frame.
      expect(anyLit).toBe(true);

      const noise =
        /Rule table fetch failed|net::ERR_FAILED|Failed to load resource/;
      expect(errors.filter((text) => !noise.test(text))).toEqual([]);
    });
  });

  test("draws regions, slabs, roads and POIs, cycles the tile presets, picks a grid cell on real terrain, and shows the buildings from beneath", async ({
    page,
  }) => {
    // ONE DESKTOP BOOT FOR ALL OF THIS (a boot costs about 6 s here). The four layer steps come first; each drives its
    // OWN switch and measures against a frame it stashes itself, so a layer
    // another step left off is a constant rather than an interference. Then
    // the tile presets (the cycle ends on the shipped look again), the grid
    // pick on an untouched camera, and LAST the camera move under the world,
    // which cannot be undone.
    const counts = await stubNetwork(page);
    // `ao=off`: every step here asks about geometry (layers, presets, a pick,
    // what is under the world), not the look. The ambient occlusion adds a
    // second pass to every software-rendered frame, which stretches the
    // camera's damping tail in `rotateUnder` past its settle wait; the AO's
    // own effect on the frame is the ambient-occlusion describe's job.
    // `damping=off`: the camera stops where each drag ends, so a drag costs
    // its own frames and not an eased tail of software-rendered repaints.
    // Nothing here asks about the easing; the app keeps it by default.
    await page.goto(`${AT_FIXTURE}&ao=off&damping=off`);
    await waitForRefresh(page);

    await test.step("fills the regions on the MAP when the areas layer is on", async () => {
      // W15, the 2D half of the same claim W14 draws in 3D. Regions shipped as a
      // 2 px dashed stroke with fill:false — deliberately understated, and the
      // reason the round-1 session missed them entirely, asking whether the flood
      // fill existed about a feature that had been on screen the whole time.
      //
      // Leaflet renders every polygon as an indistinguishable <path>, so the
      // outline and the fill carry different classes and this counts them
      // separately. Without that, "regions are filled" would match the unfilled
      // outline and pass while nothing had changed.

      const outlines = page.locator("#map path.region-outline");
      const fills = page.locator("#map path.region-fill");

      // The boundary is always drawn: it answers "where does this end", which does
      // not stop mattering when the fill answers "how good is it".
      await expect(outlines).not.toHaveCount(0);
      // Filled by default since W9, so the "unfilled" half of the claim has to be
      // reached by switching the layer off first.
      await setting(page, "#layer-areas", (c) => c.uncheck());
      await expect(fills).toHaveCount(0);
      await expect(outlines).not.toHaveCount(0);

      await setting(page, "#layer-areas", (c) => c.check());
      await expect(fills).not.toHaveCount(0);
      // Still outlined as well as filled.
      await expect(outlines).not.toHaveCount(0);

      // The fill is a real colour from the ramp, not a default. Leaflet writes the
      // style onto the path, so this reads what the browser actually applied
      // rather than what the code intended.
      const fill = await fills
        .first()
        .evaluate((node) => node.getAttribute("fill"));
      expect(fill).toMatch(/^#[0-9a-f]{6}$/i);

      await setting(page, "#layer-areas", (c) => c.uncheck());
      await expect(fills).toHaveCount(0);
    });

    await test.step("draws merged regions as slabs, in the map's own colours", async () => {
      // BUILT IS NOT VISIBLE — the lesson the plates layer taught by being counted
      // and reported for ten work items while nothing was drawn. Every geometry
      // layer since gets a pixel assertion, not only a counter one.
      //
      // The fixture has one region in the displayed category, and it is coloured
      // through the SAME
      // heatColour/fixedScale pair the 2D map paints with. That sharing is the point
      // of W14: a region reading as "good" in one pane and "poor" in the other is
      // the cross-view disagreement the store exists to prevent.

      // The affordance grid paints highest at 55 % opacity and would tint every
      // ground pixel; the slab is what is under test.
      await page.locator("#layer-cells").uncheck();

      // A DIFFERENCE COUNT, NOT A COLOUR FILTER — and this is the THIRD test in
      // this file to make that move for the same reason, after the road layer and
      // the POI markers.
      //
      // What was here counted "vivid" pixels as `r > g + 4 && b > r + 8`, measured
      // against a histogram of the scene as it looked then:
      //
      //   off   rgb(40,40,56) x375362      the ground
      //   on    rgb(40,32,64) x177961      the slab over it
      //
      // Red led green on the slab and equalled it on the ground, which separated
      // the two cleanly. The shiny-surfaces work then made the GROUND violet as
      // well, so the filter now matches the ground it was supposed to exclude:
      // switching the slabs on swaps violet pixels for other violet pixels and the
      // `+20 000` margin is not reached. It failed about one run in four, always
      // with the slab drawn correctly and the status line reporting it.
      //
      // Counting pixels that CHANGED cannot be broken by a palette, which is the
      // whole point — the claim being made is "switching this layer on changes a
      // large part of the picture, and switching it off puts it back", and that
      // claim never depended on which colours were involved.
      await installFrameProbe(page);

      // Off first: W9 draws the slabs by default, so the stashed frame has to be
      // one without them or the difference this measures is zero.
      await setting(page, "#layer-areas", (c) => c.uncheck());
      await expect(page.locator("#status")).not.toContainText(/\d+ area slabs/);
      await stashStableFrame(page);

      const changed = async () => (await diffFromStash(page, 24)).differing;

      await setting(page, "#layer-areas", (c) => c.check());
      await expect(page.locator("#status")).toContainText(/\d+ area slabs/);
      // ~178 000 pixels of slab were measured when this counted a colour band, and
      // a difference count sees at least as many. 20 000 is a floor with a wide
      // margin, and what it guards against produces ZERO.
      await expect.poll(changed, REPAINT).toBeGreaterThan(20_000);

      await setting(page, "#layer-areas", (c) => c.uncheck());
      await expect.poll(changed, REPAINT).toBeLessThan(20_000);
    });

    await test.step("draws roads, and the ground changes when they come on", async () => {
      // BUILT IS NOT VISIBLE. The plates layer was counted and reported for ten
      // work items while nothing was drawn, so every new geometry layer now gets a
      // pixel assertion rather than a counter assertion alone.
      //
      // Roads are the darkest thing in the scene by design (0x2f333d against a
      // ground of 0x3a4356), so the honest measure is how many DARK pixels appear
      // in the lower half where the ground fills the frame.

      // THE AFFORDANCE GRID COMES OFF FIRST, and that is not the test dodging its
      // job. `layer-order.ts` deliberately paints `cells` highest — it is the
      // finest-grained claim and the thing being inspected — and it is 55 %
      // opaque, so it tints every ground pixel in the lower half of the frame.
      // Measured with it on, switching roads on changed the dark-pixel count by
      // exactly zero while the status line correctly read "23 roads (1724 tri)".
      // Isolating the layer under test is what makes the pixel assertion about
      // roads rather than about the grid's alpha.
      // `exact`, because "cells" also substring-matches "show cells below the
      // threshold" and Playwright's strict mode rejects the ambiguity.
      await page.locator("#layer-cells").uncheck();

      // Counts pixels that CHANGED against the roads-off frame.
      //
      // THIS USED TO COUNT A FIXED TONE BAND and that is the interesting part.
      // Two earlier attempts had already failed: counting dark pixels in the lower
      // half matched 215 343 of ~230 400 either way (the metric was saturated),
      // and the road material at 0x2f333d rendered within a few levels of the
      // ground, so switching the layer on moved 77 pixels out of 460 800. The fix
      // then was to lighten the material to 0x8b909c and count the narrow grey
      // band it renders in.
      //
      // That band is a proxy for "a road is on screen", and it is a proxy that
      // breaks whenever the SHADING changes rather than the roads. W12 moved the
      // sun onto the camera's azimuth and the count fell from ~6900 to 1604 — with
      // the roads drawn perfectly and the status line still reading "23 roads". A
      // test that fails when the lighting improves is measuring the wrong thing,
      // and W23 is about to recolour roads per class, which would break it again.
      //
      // A difference count is immune to both: it asserts what the layer actually
      // claims — that switching it on changes a large part of the picture and
      // switching it off puts it back — without pinning a palette or a light.
      // THE FRAME STAYS IN THE PAGE — see `installFrameProbe`. This used to pull
      // 3 686 400 array elements across the CDP bridge, once per poll iteration.
      await installFrameProbe(page);
      const changedFromStash = async () =>
        (await diffFromStash(page, 24)).differing;

      // Off first: roads draw by default since W9, so a "before" frame with them
      // already on would make the difference this measures zero.
      await setting(page, "#layer-roads", (c) => c.uncheck());
      // THE APP'S OWN SIGNAL FIRST. `stashStableFrame` is a settle, not a
      // barrier — it cannot know which change it is waiting for, and the status
      // line drops the road counter exactly when the layer stops being built.
      await expect(page.locator("#status")).not.toContainText(/\d+ roads/);
      // SETTLED, not merely captured — see `stashStableFrame`. A baseline taken
      // while the terrain or a scoring ring was still arriving is a baseline of a
      // scene that had not finished, and the "switch it back off" assertion then
      // never returns to zero. Measured that way once these four layer steps
      // began sharing a boot: 8100 differing pixels against a `< 3000` floor,
      // held for the full 15 s timeout, with the layer correctly off.
      await stashStableFrame(page);

      await setting(page, "#layer-roads", (c) => c.check());
      await expect(page.locator("#status")).toContainText(/[0-9]+ roads/);
      // ~6900 pixels of road were measured when this counted a tone band, and a
      // difference count sees at least as many. 3000 is a floor with room for a
      // re-captured fixture; the failure it guards against produces ZERO.
      await expect.poll(changedFromStash, REPAINT).toBeGreaterThan(3000);

      // And back off again, so the layer is a toggle rather than a one-way door.
      // Back to the original frame means back to almost no differing pixels.
      await setting(page, "#layer-roads", (c) => c.uncheck());
      await expect.poll(changedFromStash, REPAINT).toBeLessThan(3000);
    });

    await test.step("marks POIs, and clicking one says what it is", async () => {
      // THE WHOLE POINT OF W12, end to end: the notes asked to be able to point at
      // something and be told what it is, and until now the only clickable thing
      // was an affordance cell — an abstraction over the data rather than an object
      // in it.
      //
      // The fixture (Cologne Volksgarten) carries 9 qualifying nodes: benches,
      // waste baskets, recycling, bicycle parking. Counted from the captured
      // payload rather than guessed, so a re-capture that changes it fails loudly
      // here instead of quietly weakening the test.

      // ON by default since W9, so the "absent" half is reached by switching it
      // off — which also proves the counter disappears rather than sticking.
      await expect(page.locator("#status")).toContainText(/[0-9]+ POI/);
      await setting(page, "#layer-poi", (c) => c.uncheck());
      await expect(page.locator("#status")).not.toContainText("POI");
      await setting(page, "#layer-poi", (c) => c.check());
      await expect(page.locator("#status")).toContainText(/\d+ POI/);

      // BUILT is not VISIBLE — the lesson from the plates layer, which was counted
      // and reported for ten work items while nothing was drawn.
      //
      // THIS USED TO COUNT SATURATED AMBER, because every marker was one shared
      // orange cone. W19 gave the fifty most common kinds their own models in
      // muted material colours — timber, steel, stone — so the amber count went to
      // ZERO with the markers drawn perfectly. That is the second time this round
      // a colour-band proxy broke because the colours deliberately changed (the
      // road-layer test was the first), so this counts pixels that CHANGED against
      // the markers-off frame instead. A palette cannot break it.
      // The frame never leaves the page — see `installFrameProbe`. Shipping it
      // across CDP once per poll iteration was 3 686 400 array elements a go.
      await installFrameProbe(page);

      await setting(page, "#layer-poi", (c) => c.uncheck());
      // The app-level barrier before the settle, for the reason in the roads
      // step above: the counter disappears when the layer stops being built.
      await expect(page.locator("#status")).not.toContainText(/\d+ POI/);
      await stashStableFrame(page);
      await setting(page, "#layer-poi", (c) => c.check());
      await expect(page.locator("#status")).toContainText(/[0-9]+ POI/);

      // THRESHOLD 8, NOT 24, AND THAT IS THE THIRD FORM OF THIS ASSERTION.
      //
      // It counted saturated amber until W19 gave the fifty kinds muted
      // material colours and the amber count went to ZERO with the markers
      // drawn perfectly. It became a whole-frame difference count floored at
      // 10, from a measurement of 29. Rebuilding the models at their source
      // dimensions — the bench 1.8 -> 1.36 m, the wayside cross 1.68 -> 1.26
      // m — and the count fell to 9, reproducibly. Thirty-two models remain,
      // so a floor tuned to today's sizes would fail again on its own.
      //
      // **The instrument was too blunt, not the signal too weak.** `threshold`
      // is the SUM of the three channel deltas, so 24 meant ~8 levels per
      // channel — and the markers are correctly lit by a 3.4 degree golden-hour
      // sun (DEC-R6-3), which makes them genuinely low-contrast against the
      // ground rather than invisible. At 8 the same pixels are counted with room
      // to spare, and the floor below is re-derived from a fresh measurement
      // rather than inherited.
      //
      // What this still guards against is unchanged and is the whole point: a
      // layer that reports its count in the status line and draws nothing
      // produces exactly zero at any threshold.
      // MEASURED at 26 on the park fixture at threshold 8, against 9 for the
      // same scene at 24 — so the signal was there and the instrument was
      // blunt. The floor stays at 10, which is 2.6x below the measurement.
      //
      // **If this ever falls under 10 again, the answer is NOT a lower floor.**
      // Thirty-two models remain to be rebuilt at their source dimensions and
      // markers only get smaller, so the next step is to scope the difference to
      // the screen region the markers occupy instead of diluting it across 3.7 M
      // unchanged pixels. Lowering the floor a third time would leave a number
      // that passes whatever happens.
      const changed = async () => (await diffFromStash(page, 8)).differing;
      await expect.poll(changed, REPAINT).toBeGreaterThan(10);
    });

    await tilePresetSteps(page);
    await gridPickAndTerrainSteps(page, counts);
    await underTheWorldSteps(page);
  });

  test("keeps buildings unpickable, grades the sky, and redraws on a camera move", async ({
    page,
  }) => {
    // THREE BEHAVIOURS ON ONE BOOT, with the camera drag last: it is the only
    // one of the three that leaves the view somewhere else.
    //
    // AT THE GOLDEN HOUR THE SKY ASSERTION WAS CALIBRATED AT, pinned by
    // `?time=` since the boot moved to the 20° afternoon. Measured there at the
    // top-left sample: 63,57,50, a pale hazy sky with a spread of 13, the same
    // with or without clouds; the golden hour's warm sky is what the
    // "chromatic, not a grey wash" claim below was calibrated against, so it
    // keeps its threshold there.
    await stubNetwork(page);
    await page.goto(`${AT_FIXTURE}&time=17:36`);
    await waitForRefresh(page);

    await test.step("a building stays unpickable, which W12 must not have undone", async () => {
      // THE INVARIANT W12 COULD MOST EASILY HAVE BROKEN. Buildings were excluded
      // from the raycast set deliberately, so that hitting one does not silently
      // select the cell behind it as though the building had been chosen.
      // Generalising picking to two kinds of answer is exactly the change that
      // would undo it by accident, so it gets its own assertion rather than being
      // left to the unit test's defence-in-depth branch.

      const panel = page.locator("#details");
      await expect(panel).toBeHidden();

      // The buildings sit in the upper-middle of the frame at the default camera;
      // the affordance grid is drawn over the ground, not over the roofs.
      const canvas = page.locator("#scene canvas");
      const box = await canvas.boundingBox();
      if (box === null) throw new Error("no canvas box");
      await expectNoPanelOpen(page);
      await page.mouse.click(
        box.x + box.width * 0.55,
        box.y + box.height * 0.42,
      );

      // Either nothing was selected, or a CELL was — never a building. What must
      // not happen is a panel describing a building as though it were pickable.
      if (await panel.isVisible()) {
        await expect(panel).not.toContainText("building");

        // AND THEN CLOSED, which this step did not have to care about while it
        // owned a whole page. The click above may legitimately select the cell
        // behind the building, and the panel is a DOM overlay across the scene —
        // so the camera-drag step below would grab the PANEL instead of the
        // canvas, the camera would not move, and that step would fail for a
        // reason that has nothing to do with the camera. Observed exactly once,
        // on the first run after these three were fused.
        await panel.locator(".panel-close").click();
        await expect(panel).toBeHidden();
      }
    });

    await test.step("has a graded sky, so the ground reads against it", async () => {
      // WHY THIS TEST MATTERS (DEC-R2-2). The background was 0x11131a and the ground
      // 0x1d2230 — two near-blacks, which is the whole reported symptom.
      //
      // WHAT IT ASSERTS, AND WHY THE THRESHOLD IS SMALL. The gradient's SHAPE is
      // pinned by five unit tests in `sky-gradient.test.ts` (orientation,
      // monotonicity, opacity, contrast against the ground). This test's job is only
      // that it reached the canvas.
      //
      // The threshold has to be small because only a sliver of sky is on screen: the
      // ground plane is 2.8 km across, so at this camera it fills everything below
      // ~7% of the frame height, and the gradient across that sliver is about 1 luma.
      // An earlier version asserted +8 between 2% and 45% — which passed only because
      // the ground plane was not being drawn at all (every MeshStandardMaterial had
      // failed to compile), so it was measuring sky against sky. It started failing
      // the moment that was fixed.

      // WHAT THIS ASSERTS, AND WHAT IT DELIBERATELY DOES NOT. The gradient's SHAPE —
      // orientation, monotonicity, opacity, contrast against the ground — is pinned by
      // five unit tests in `sky-gradient.test.ts`, where it can be checked exactly.
      // This test only establishes that the gradient reached the canvas.
      //
      // The slope is NOT asserted here, and that is a measurement rather than a
      // preference: the ground plane is 2.8 km across, so only a thin band of sky is
      // on screen at this camera, and the luma change across that band is about 1 —
      // below the dithering noise, and a threshold on it would be flaky by
      // construction. An earlier version asserted +8 luma and passed only because
      // every MeshStandardMaterial had failed to compile, so the ground plane was not
      // drawn and it was comparing sky against sky.
      const sky = await page.evaluate(() => {
        const el = document.querySelector("#scene canvas");
        if (!(el instanceof HTMLCanvasElement)) return null;
        const probe = document.createElement("canvas");
        probe.width = el.width;
        probe.height = el.height;
        const ctx = probe.getContext("2d");
        if (ctx === null) return null;
        ctx.drawImage(el, 0, 0);
        // Top-left: above the horizon at any framing this scene uses.
        const [r, g, b] = ctx.getImageData(2, 2, 1, 1).data;
        return {
          r: r ?? 0,
          g: g ?? 0,
          b: b ?? 0,
          luma: 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0),
        };
      });
      if (sky === null) throw new Error("no canvas");

      // NOT the old near-black. 0x11131a is luma ~19, and that flat dark background
      // against a barely-lighter ground is the whole reported symptom.
      expect(sky.luma).toBeGreaterThan(40);
      // And it is SKY-coloured rather than grey. This asserted `b > r + 20` — the
      // gradient is a desaturated blue, so blue led red by a clear margin.
      //
      // THAT FORM CANNOT SURVIVE A PHYSICAL SKY, and it is worth saying why
      // rather than just widening it. The sky becomes three's `Sky` shader
      // driven by a real sun elevation, defaulting to a low golden-hour sun —
      // at which point the sky is legitimately WARM and red leads blue. "Blue
      // leads red" was never the claim; it was one time of day's version of
      // the claim.
      //
      // What is actually being asserted is that the background is CHROMATIC
      // rather than the flat near-neutral it replaced. Channel spread says that
      // at any hour, and it fails on exactly what it should: a grey wash, a
      // black clear colour, or a canvas that was never painted.
      const spread =
        Math.max(sky.r, sky.g, sky.b) - Math.min(sky.r, sky.g, sky.b);
      expect(spread).toBeGreaterThan(20);
    });

    await test.step("the ground redraws when the camera moves", async () => {
      // WHAT THIS ASSERTS: the ground redraws when the camera moves. That is all,
      // and the name overstates it — kept, with this correction, because the
      // overstatement is the interesting part.
      //
      // IT DOES NOT ASSERT THE SPECULAR FACET CUE, AND NO PIXEL TEST HERE CAN.
      // DEC-R2-1 chose a reflective ground so a highlight would slide across the
      // facets as the camera moves, making relief readable without a colour ramp.
      // Before building W23 on that premise it was measured, by counting the
      // standard deviation of ground luminance across the lower band:
      //
      //   material as shipped (roughness 0.42, flatShading)  SD = 2.51
      //   deliberately matte control (roughness 1, smooth)   SD = 2.49
      //
      // The two are indistinguishable. The reason is geometric rather than a
      // material-tuning problem: Cologne's relief is about +/-25 m across a 2.8 km
      // plane, so adjacent facets differ by well under a degree, and a roughness
      // 0.42 lobe is far too broad to resolve that. The cue is not weak here, it is
      // absent — and it had never been observed on a real device either, because
      // the ground plane was compiled out by the shader outage from W20 until the
      // 2026-07-30 fix.
      //
      // The practical consequence is that the height ramp, not this, is what
      // answers "did the DEM load?". Whether the reflective ground should
      // change is an open design question; nothing here presumes it.
      //
      // Sampled from a band low in the frame, where the ground fills the view,
      // rather than the whole canvas — otherwise the existing "dragging moves the
      // camera" test would already cover it and this would prove nothing extra.

      const groundBand = () =>
        page.evaluate(() => {
          const el = document.querySelector("#scene canvas");
          if (!(el instanceof HTMLCanvasElement)) return "";
          const probe = document.createElement("canvas");
          probe.width = el.width;
          probe.height = el.height;
          const ctx = probe.getContext("2d");
          if (ctx === null) return "";
          ctx.drawImage(el, 0, 0);
          // A low, wide strip: mostly ground plane at the default camera.
          const y = Math.floor(el.height * 0.85);
          const { data } = ctx.getImageData(0, y, el.width, 1);
          let sum = 0;
          for (let i = 0; i < data.length; i += 4) {
            sum += data[i] + data[i + 1] + data[i + 2];
          }
          return String(sum);
        });

      const before = await groundBand();
      expect(before).not.toBe("");

      const canvas = page.locator("#scene canvas");
      const box = await canvas.boundingBox();
      if (box === null) throw new Error("no canvas box");
      await expectNoPanelOpen(page);
      // DRAGGED AT THE LEFT QUARTER, NOT THE CENTRE, and this is a real bug in
      // the test rather than a tweak. The step above can legitimately select a
      // cell, and the details panel then covers the RIGHT HALF of the 3D pane —
      // including its centre. A drag starting there lands on the panel, so
      // MapControls never sees it and the camera does not move at all.
      //
      // It passed anyway while the sun followed the camera: the damping
      // settle alone changed the lighting enough to change the strip. With a
      // physical sun, an unmoved camera gives a byte-identical strip, so the
      // test finally reported what was always true.
      const dragX = box.x + box.width * 0.25;
      const dragY = box.y + box.height / 2;
      await page.mouse.move(dragX, dragY);
      await page.mouse.down();
      await page.mouse.move(dragX - 40, dragY - 20);
      await page.mouse.up();

      await expect.poll(groundBand, REPAINT).not.toBe(before);
    });
  });

  /**
   * Picks a grid cell, stands on real terrain, and reports what it built.
   * The grid pick runs first because it is the one that needs an untouched
   * camera; the two after it read the status line.
   */
  async function gridPickAndTerrainSteps(page, counts) {
    // CELLS ON: they start OFF since DEC-R7b-6, and this test's first step is
    // ABOUT the grid. Without this the sweep still passes -- by picking the
    // region slab that lies under the grid -- so the M3 regression it was
    // written to catch could come back green. The panel it opened would also be
    // `renderRegion`, whose `.panel-summary` only exists when the region's
    // spread is wide enough, making the closing assertion fixture-dependent.
    await enableCellLayer(page); // async since round 10 stage B

    await test.step("draws the affordance grid too, and a click on it opens the panel", async () => {
      // Finding M3: the 3D pane showed buildings and nothing else, so the two
      // views disagreed about what the app was even displaying. The grid being
      // present is asserted through a PICK rather than through pixels, because a
      // pick proves the geometry is both drawn and correctly indexed — a coloured
      // hexagon nobody can identify would pass a pixel test and still be useless.
      const canvas = page.locator("#scene canvas");
      const box = await canvas.boundingBox();
      if (box === null) throw new Error("no canvas box");
      await expectNoPanelOpen(page);

      const panel = page.locator("#details");
      await expect(panel).toBeHidden();

      // Sweep an arc through the middle of the scene: the fixture's grid covers the
      // centre, but the exact pixel depends on the camera.
      //
      // WHY THE WHOLE SWEEP RETRIES, from a captured failure (2026-08-02). The
      // scene was fully built and the grid plainly drawn, but that run had scored a
      // SMALLER working set than a passing one. The status line read
      // `845 cells · 1 <category> regions · 19 chunks scored / 0 reused` against
      // the usual `1692 cells · 3 <category> regions · 37 scored / 19 reused`
      // (captured while the demo defaulted to `walkable`; DEC-G3 has since made
      // it `battleArea`, which changes the counts but not the reasoning). A smaller set is a smaller grid, and a
      // fixed arc of five offsets can then sit past its far edge, which is what the
      // screenshot shows. A republish landing under the sweep produces the same
      // symptom, and one screenshot cannot separate the two.
      //
      // So this asserts the claim rather than a mechanism: "a click on the grid
      // opens the panel" is not weakened by trying more than once, and repeating
      // costs nothing in the common case because the first offset usually hits.
      // Two earlier hypotheses were written and then DISPROVED — that
      // `isVisible()` races the on-demand repaint (a single-offset sweep passed
      // 5/5 with the old instant check), and that no cell was drawn at all (the
      // screenshot shows one). Do not replace this with a longer timeout.
      //
      // The offsets also now reach further DOWN the view, which is nearer the
      // camera and inside the grid in every run observed.
      const sweep = async () => {
        for (const [dx, dy] of [
          [0, 0],
          [-40, 20],
          [40, 20],
          [0, 60],
          [-80, 60],
          [0, 120],
          [-60, 140],
          [60, 140],
        ]) {
          await page.mouse.click(
            box.x + box.width / 2 + dx,
            box.y + box.height / 2 + dy,
          );
          if (await panel.isVisible()) return true;
        }
        return false;
      };
      await expect.poll(sweep, { timeout: 20_000 }).toBe(true);

      await expect(panel).toBeVisible();
      // The SAME panel a 2D click opens — one selection, one explanation, and the
      // panel does not know which view produced it.
      await expect(panel.locator(".panel-summary")).not.toBeEmpty();
    });

    await test.step("stands the buildings on real terrain, and credits where it came from", async () => {
      // The DEM tile is served as a REAL PNG, so this exercises the entire path:
      // fetch, decode, bilinear sample, displace. If the encoding in `fixtures.js`
      // were wrong, `createImageBitmap` would reject, every sample would come back
      // undefined, and the status line would say "unavailable" instead — which is
      // exactly what makes this assertion worth making.
      await expect
        .poll(async () => page.locator("#status").textContent(), {
          timeout: 10000,
        })
        .toMatch(/terrain/);
      await expect(page.locator("#status")).not.toContainText(
        "terrain unavailable",
      );
      expect(counts.terrain).toBeGreaterThan(0);

      // Attribution is required wherever the data is shown. The elevation
      // credits live in the map footer's Credits view, one tap from the line,
      // and only while terrain is on screen.
      //
      // VISIBLE once opened, not merely present in `textContent`, which also
      // matches the closed view and would report the credit as shown.
      const credits = page.locator("#map .map-attribution-toggle");
      await credits.click();
      await expect(
        page
          .locator("#map .map-attribution-credit")
          .filter({ hasText: /Mapzen/ }),
      ).toBeVisible();
      await credits.click();

      // And the terrain is actually doing something, not merely fetched. The
      // relief is in the status line because a viewer needs it for the same
      // reason a test does: "the DEM loaded and this place is flat" and "the DEM
      // did not load" render identically, and only a number tells them apart.
      // The fixture tile spans 0..40 m, so the relief must be tens of metres.
      const status = await page.locator("#status").textContent();
      const relief = /terrain ±(\d+) m/.exec(status ?? "");
      expect(relief).not.toBeNull();
      expect(Number(relief?.[1] ?? 0)).toBeGreaterThan(5);
    });

    await test.step("reports what it built, including the honesty flags", async () => {
      // `guessed building heights` is the mesh layer's honesty flag and this is
      // the only place it becomes visible. The census said only ~16 % of buildings
      // carry a `height` tag, so a demo reporting zero guesses over real data
      // would mean the flag stopped being set, not that OSM improved.
      //
      // The word BUILDING is load-bearing and was added on 2026-07-29 (finding
      // M13): read as bare "guessed heights", the counter was taken for terrain
      // relief. It is MORE load-bearing now than when that was reported — there
      // is real terrain since W11, and the status line carries its relief as a
      // second height right next to this one. The two answer different questions:
      // how many footprints carried no `height` tag, and how much relief the DEM
      // found.
      await expect(page.locator("#status")).toContainText("volumes");
      await expect(page.locator("#status")).toContainText(
        "guessed building heights",
      );
      await expect(page.locator("#status")).toContainText("triangles");
    });
  }
});

// The canvas-fills-its-container check runs at TWO device pixel ratios, since
// the bug it guards is identically zero at dpr 1: at dpr 1 inside the first
// test of "the 3D view" above, at dpr 2 inside the phone-layout test of
// `boot-and-shell.spec.js`.

/*
 * From UNDER the world, with `No ground` (reported after the round-3 deploy).
 *
 * The report was "I turned off ground and looked at the 3D world from below,
 * and there was still some additional ground layer rendered — basically a full
 * black plane". These steps are the reproduction, and what it establishes is that
 * **no geometry is drawn under the scene at all**: what fills the view is the
 * sky background, whose zenith end is a near-black blue and whose lower half is
 * a flat mid blue-grey. Both read as a surface and neither is one.
 *
 * The camera can get there because `MapControls` inherits `OrbitControls`'
 * default `maxPolarAngle` of PI — nothing stops it going under the world.
 */
/** Rotates the camera down by `dy` pointer-pixels (MapControls: RIGHT = ROTATE). */
const rotateUnder = async (page, dy) => {
  const box = await page.locator("#scene canvas").boundingBox();
  if (box === null) throw new Error("no canvas box");
  await expectNoPanelOpen(page);
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down({ button: "right" });
  // ONE move: the rotation's total is the same however many moves lead
  // there, and each move costs frames on a software-rendered runner.
  await page.mouse.move(cx, cy + dy);
  await page.mouse.up({ button: "right" });
  // Wait for the picture to stop moving (a page booted with damping on
  // would still be easing).
  let previous = "";
  await expect
    .poll(
      async () => {
        const now = await page.evaluate(() => {
          const el = document.querySelector("#scene canvas");
          return el instanceof HTMLCanvasElement ? el.toDataURL() : "";
        });
        const stable = now === previous;
        previous = now;
        return stable;
      },
      { timeout: 15000, intervals: [300] },
    )
    .toBe(true);
};

/**
 * The building edges a pose must show over its sky-only baseline to count as
 * the deep pose under the city (r1162 delta review, MAJOR 1). Measured on the
 * fixture at every 40 px turn: turn 1 is the shallow pose (690 edges over a
 * sky of 0, seeded palette; 1025 class), turn 2 the deep one (1001 over 46 =
 * 955 seeded; 1360 over 46 = 1314 class), and turns 3-5 repeat turn 2 exactly
 * (the rotation goes no further). 800 sits between 690 and 955: it fails the
 * shallow pose with the seeded palette and passes the deep pose with either.
 * CI (Linux SwiftShader) renders the same deep pose with 999 edges, not
 * 1001-1122 (r1167, three retries), so with the sky's 46 (assumed: the
 * sky-only count on CI was not measured) its geometry is
 * about 953: a margin of about 19 % over 800 there, 19 % locally (955).
 * Reversing values: a floor above about 950 fails the deep pose on CI, and
 * the deep pose losing about a sixth of its edges (under 800) fails it
 * everywhere; a shallow pose gaining about a sixth (over 800) only lets the
 * loop stop one turn early, as before this bound, and the residual check
 * still runs there.
 * The class palette's shallow pose (1025) already passes, so with that
 * palette the bound rests on the ratio and meanY checks.
 */
const BENEATH_GEOMETRY_MIN = 800;

/** Shows the buildings from beneath, and no ground under them. */
async function underTheWorldSteps(page) {
  await test.step("shows the buildings from beneath, and no ground under them", async () => {
    // THE DETAILS PANEL COMES DOWN FIRST: the grid pick before this may have
    // opened it over the right half of the pane, and the rotation below drags
    // from the pane's centre.
    const panel = page.locator("#details");
    if (await panel.isVisible()) {
      await panel.locator(".panel-close").click();
      await expect(panel).toBeHidden();
    }
    await setting(page, "#ground-mode", (c) => c.selectOption("none"));
    // EVERY GROUND-HUGGING LAYER OFF, so what is left is the question actually
    // being asked. The affordance grid is DoubleSide and traces the terrain, so
    // it is the one thing that DOES look like ground from below — and since W9
    // the plates, the roads and the region slabs are on by default and lie flat
    // on the same surface, which is the same problem three more times over.
    // THE FORESTS TOO: their invented trees stand on the ground and are not
    // what this step asks about; with them on, the rotation's settle poll
    // never saw two equal frames and the step timed out. The suite boots
    // them off (`forests=off`), held here so a boot that changed it fails
    // loudly. The street furniture stands on the ground the same way.
    await expect(page.locator("#forests")).not.toBeChecked();
    for (const layer of [
      "cells",
      "plates",
      "roads",
      "areas",
      "poi",
      "furniture",
    ]) {
      const box = page.locator(`#layer-${layer}`);
      if (await box.isChecked())
        await setting(page, `#layer-${layer}`, (c) => c.uncheck());
    }

    // ROTATED IN STEPS UNTIL THE CAMERA IS DEMONSTRABLY UNDER THE SCENE, rather
    // than by a magic number of pointer-pixels. `OrbitControls` maps a full
    // canvas height to 2*PI, so a fixed drag means a different angle at every
    // viewport — the first version of this test used 90 px, worked at one size
    // and put the buildings out of frame at another.
    //
    // The stop condition is the proof: the buildings' centre of mass is in
    // the upper third, which is what "looking up at them from underneath"
    // means and what looking down at them cannot produce, AND they are in
    // frame: their edges are at least ten times the sky's at the same pose
    // (the sky-only baseline below), AND there is a deep pose's worth of
    // building geometry over that sky (BENEATH_GEOMETRY_MIN). The ratio alone
    // was not enough (r1162 delta review): the first turn's sky has 0 edges,
    // so "a tenth of the sky" reduced to "any building edge" and the loop
    // stopped one turn early, at the shallow pose.
    let withBuildings = { count: 0, meanY: 1 };
    let skyOnly = { count: Infinity, meanY: 1 };
    let steps = 0;
    // THE ROTATION STOPS AT THE POLE (turns 3-5 repeat turn 2 exactly), so
    // two turns in a row with the same counts mean no further turn can
    // change the answer: the loop ends there, and the assertions below fail
    // with their own message. Without the stop a missed floor ran into the
    // test's timeout.
    //
    // ONE SKY-ONLY PAGE, TURNED IN STEP with this one (see `openSkyOnlyPage`):
    // after every turn here it has taken the same turns, so its frame is the
    // sky at this pose, measured where this pose is beneath the city.
    let previous = "";
    const sky = await openSkyOnlyPage(page);
    try {
      while (steps < 8) {
        await page.bringToFront();
        await rotateUnder(page, 40);
        await sky.bringToFront();
        await rotateUnder(sky, 40);
        steps++;
        withBuildings = await countNonSkyPixels(page);
        const counts = `${withBuildings.count}/${withBuildings.meanY}`;
        if (counts === previous) break;
        previous = counts;
        if (withBuildings.meanY >= 0.35) continue;
        skyOnly = await countNonSkyPixels(sky);
        const geometry = withBuildings.count - skyOnly.count;
        if (
          skyOnly.count < withBuildings.count / 10 &&
          geometry > BENEATH_GEOMETRY_MIN
        )
          break;
      }
    } finally {
      await sky.close();
    }
    await page.bringToFront();
    expect(withBuildings.meanY).toBeLessThan(0.35);
    expect(withBuildings.count - skyOnly.count).toBeGreaterThan(
      BENEATH_GEOMETRY_MIN,
    );

    // THE SKY-ONLY BASELINE (r1155). From beneath, the frame keeps a few
    // dozen hard edges that are not geometry: the scattering sky converges to
    // a steep point at the nadir, and the orbit target's dot sits beside it
    // (measured 2026-11-08: 68 edges, 53 at the apex and 15 at the dot, with
    // buildings and trees off; 46 at the deep pose since r1162). That fixed
    // cost broke the old bare 20x ratio once the seeded palette made the
    // buildings from below a little softer. So the sky is measured on its own: a second
    // page boots the same fixture, turns EVERY layer off, buildings and trees
    // included, and takes the same turns. Its frame is the sky at this pose,
    // by construction rather than by the hide step under test. It is taken
    // in the loop above, at each pose that is beneath the city.
    // AND NO GROUND UNDER THEM: in "No ground" with nothing on, the frame from
    // below is that small sky remainder. A ground plane drawn under the world
    // would put its silhouette across the whole width (hundreds of edges).
    // The bound is a tenth of the buildings' edges: measured 46 against 1001
    // (seeded palette) and 1360 (class palette) at the deep pose, so it would
    // only flip if the sky alone reached 1/10 of the city.
    expect(skyOnly.count).toBeLessThan(withBuildings.count / 10);

    // AND THE GEOMETRY IS GONE. With the buildings and trees off here, what
    // is left over the sky-only baseline must be a 20th of what the buildings
    // put over it. A ratio rather than zero: a scattering sky carries a sun,
    // and tone mapping can steepen a gradient enough to trip a step here and
    // there between two boots. Proven to go red with the hide step removed.
    await setting(page, "#layer-buildings", (c) => c.uncheck());
    await setting(page, "#layer-trees", (c) => c.uncheck());
    // The forests are trees too, and the fixture maps a wood: off at boot.
    await expect(page.locator("#forests")).not.toBeChecked();
    // The street furniture stands up from the ground too.
    await setting(page, "#layer-furniture", (c) => c.uncheck());
    const geometryEdges = (count) => count - skyOnly.count;
    await expect
      .poll(async () => {
        const residual = (await countNonSkyPixels(page)).count;
        console.log(
          `beneath: with buildings ${withBuildings.count}, sky only ${skyOnly.count}, residual ${residual}`,
        );
        return geometryEdges(residual);
      })
      .toBeLessThan(geometryEdges(withBuildings.count) / 20);
  });
}

/**
 * A second page of the same context for `underTheWorldSteps`' sky-only
 * baseline: the same fixture and viewport, every layer and the ground off
 * from the start, and not yet turned. The caller turns it in step with the
 * page under test and closes it. One page for every turn, rather than a
 * fresh boot per measured pose turned from the start: either way it has
 * taken the same turns in the same order when it is measured.
 */
async function openSkyOnlyPage(page) {
  const sky = await page.context().newPage();
  try {
    await stubNetwork(sky);
    // `ao=off` for the same reason as the boot of the test that calls this:
    // the AO's second pass makes every software-rendered frame slower, so
    // the damping tail in `rotateUnder` outlasts its settle wait. And
    // `damping=off` as there, so both pages reach the same pose. And
    // `forests=off` by hand: this page is not the suite's `page`, so its
    // navigation does not get the suite's default, and the trees would be
    // geometry the sky baseline must not hold.
    await sky.goto(`${AT_FIXTURE}&ao=off&damping=off&forests=off`);
    await waitForRefresh(sky);
    await setting(sky, "#ground-mode", (c) => c.selectOption("none"));
    for (const layer of [
      "cells",
      "plates",
      "roads",
      "areas",
      "poi",
      "buildings",
      "trees",
      "furniture",
    ]) {
      const box = sky.locator(`#layer-${layer}`);
      if (await box.isChecked())
        await setting(sky, `#layer-${layer}`, (c) => c.uncheck());
    }
    return sky;
  } catch (error) {
    await sky.close();
    throw error;
  }
}

/**
 * W7 / DEC-R5-5 — the POI model gallery, which closes F28.
 *
 * WHY THIS BLOCK IS SHORT, and deliberately so. The page exists for a HUMAN to
 * look at fifty procedural models at true relative scale — DEC-R4-14 declined a
 * contact sheet and F28 recorded the consequence: _"the fifty POI models were
 * judged by no one."_ No assertion can replace that look.
 *
 * What it CAN assert is that the look is possible: the page loads, draws
 * something, and does not log a shader or module error. The gallery imports
 * `POI_MODELS` and builds fifty `MeshStandardMaterial`s — the exact surface that
 * silently took the whole demo scene off screen for ten work items when
 * `scene.environment` was set — so "renders nothing while reporting success" is
 * a real failure mode here rather than a hypothetical one.
 */
test.describe("the POI model gallery", () => {
  test("draws every model, and the console stays clean", async ({ page }) => {
    const errors = [];
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    page.on("pageerror", (error) => errors.push(String(error)));

    // NO NETWORK STUB NEEDED, which is the point of the separate page: no store,
    // no worker, no Overpass, no rule table. If this ever starts needing one,
    // the page has grown a dependency it was built to avoid.
    await page.goto("/gallery.html");

    // The status line reports the count from the data rather than from a
    // hard-coded number, so this catches "the map came back empty" too.
    await expect(page.locator("#gallery-status")).toContainText(
      /\d+ POI models/,
    );
    const status = await page.locator("#gallery-status").textContent();
    expect(Number(/(\d+) POI models/.exec(status ?? "")?.[1])).toBe(50);
    // THE ROOF ROW, counted from the data (DEC-S18). Every family-S marker is
    // drawn a second time as its symbol alone over a stand-in building, which is
    // the state stage 1 will actually use and the one no assertion can judge for
    // legibility. A pixel count cannot tell "the roof row is missing" from "the
    // sheet is smaller", so the count is reported and read.
    const roofStates = Number(
      /(\d+) shown again as a symbol alone/.exec(status ?? "")?.[1],
    );
    // TWENTY-FIVE, NOT TWENTY-SEVEN, and the difference is the point rather than
    // an off-by-two. Stage 0c ported 27 winners, but two of them —
    // `leisure=picnic_table` and `amenity=bench` — are family-L PROPS: real
    // objects at real-world size, with no symbol and no column (DEC-S3,
    // DEC-S14). Only the 25 family-S markers have a symbol that can float over
    // a roof, so only they get a second slot.
    expect(roofStates).toBe(25);

    // PIXELS, not "a canvas exists". A present canvas of the right size is
    // equally consistent with an empty scene, a camera inside the ground, or a
    // render that never ran — the same reason the demo's own boot test counts
    // non-background pixels.
    const litPixels = () =>
      page.evaluate(() => {
        const el = document.querySelector("#gallery canvas");
        if (!(el instanceof HTMLCanvasElement)) return -1;
        const probe = document.createElement("canvas");
        probe.width = el.width;
        probe.height = el.height;
        const ctx = probe.getContext("2d");
        if (ctx === null) return -1;
        ctx.drawImage(el, 0, 0);
        const { data } = ctx.getImageData(0, 0, probe.width, probe.height);
        let lit = 0;
        for (let i = 0; i < data.length; i += 4) {
          // The background is #1b1e26. Anything clearly brighter is geometry.
          if ((data[i] ?? 0) > 60 || (data[i + 1] ?? 0) > 60) lit += 1;
        }
        return lit;
      });
    // POLLED, like every other pixel assertion in this suite. It also covers a
    // real asynchrony: Chromium can bring the GPU context up AFTER the first
    // frame, so the page draws once, loses that context and redraws on
    // `webglcontextrestored` — see `gallery.ts` for the measurement behind that.
    // RECALIBRATED FROM 5000 TO 2500 BY THE SYMBOL PORT, and the drop is the
    // port working rather than a regression. Twenty-seven markers stopped being
    // 3-15 m buildings and became 2.5 m symbols on a column, so the same row
    // covers far fewer pixels: measured 3772 immediately after stage 0c, against
    // 5000+ before it.
    //
    // The number is still doing its job — it separates "the row drew" from "the
    // scene is empty, or the camera is inside the ground" — and the headroom is
    // deliberately generous downward because stage 0d re-frames this page.
    // A tighter bound would fail on the next legitimate change.
    await expect.poll(litPixels, REPAINT).toBeGreaterThan(2500);

    expect(errors).toEqual([]);
  });
});

/**
 * Mean absolute chroma of the 3D canvas.
 *
 * MEAN ABSOLUTE CHROMA, NOT HSV SATURATION, and the first attempt got this
 * wrong in a way worth recording. HSV saturation is a RATIO, so the dark
 * blue-grey ground (0x3a4356 -> chroma 28 on a max of 86) scores 0.33 and
 * reads as "saturated" while looking entirely neutral; the measurement then
 * reported that switching the heat grid ON made the frame LESS saturated,
 * which is true of the ratio and false of the picture.
 *
 * Absolute chroma separates the two cleanly, because that is what "loud"
 * means here: the viridis ramp runs 80-216 levels of chroma (deep purple to
 * yellow), the ground is 28 and the buildings are 16.
 */
const meanChroma = (page) =>
  page.evaluate(() => {
    const el = document.querySelector("#scene canvas");
    if (!(el instanceof HTMLCanvasElement)) return -1;
    const probe = document.createElement("canvas");
    probe.width = el.width;
    probe.height = el.height;
    const ctx = probe.getContext("2d");
    if (ctx === null) return -1;
    ctx.drawImage(el, 0, 0);
    const { data } = ctx.getImageData(0, 0, probe.width, probe.height);
    let sum = 0;
    let count = 0;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i] ?? 0;
      const g = data[i + 1] ?? 0;
      const b = data[i + 2] ?? 0;
      sum += Math.max(r, g, b) - Math.min(r, g, b);
      count += 1;
    }
    return count === 0 ? -1 : sum / count;
  });

/** Mean luma of the warm, low-saturation pixels: the lit buildings and roads. */
const litSurfaceLuma = (page) =>
  page.evaluate(() => {
    const el = document.querySelector("#scene canvas");
    if (!(el instanceof HTMLCanvasElement)) return -1;
    const probe = document.createElement("canvas");
    probe.width = el.width;
    probe.height = el.height;
    const ctx = probe.getContext("2d");
    if (ctx === null) return -1;
    ctx.drawImage(el, 0, 0);
    const { data } = ctx.getImageData(0, 0, probe.width, probe.height);
    let sum = 0;
    let count = 0;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i] ?? 0;
      const g = data[i + 1] ?? 0;
      const b = data[i + 2] ?? 0;
      if (r >= b && Math.max(r, g, b) - Math.min(r, g, b) < 60) {
        sum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
        count += 1;
      }
    }
    return count === 0 ? -1 : sum / count;
  });
/** Mean Rec. 709 luma of the 3D canvas (recorded beside each margin). */
const meanLuma = (page) =>
  page.evaluate(() => {
    const el = document.querySelector("#scene canvas");
    if (!(el instanceof HTMLCanvasElement)) return -1;
    const probe = document.createElement("canvas");
    probe.width = el.width;
    probe.height = el.height;
    const ctx = probe.getContext("2d");
    if (ctx === null) return -1;
    ctx.drawImage(el, 0, 0);
    const { data } = ctx.getImageData(0, 0, probe.width, probe.height);
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) {
      sum +=
        0.2126 * (data[i] ?? 0) +
        0.7152 * (data[i + 1] ?? 0) +
        0.0722 * (data[i + 2] ?? 0);
    }
    return sum / (data.length / 4);
  });

/**
 * POLLED, NOT READ ONCE. The view renders on demand (DEC-R3-9), so a
 * measurement taken immediately after a toggle reads the PREVIOUS frame — the
 * first version of this did exactly that and reported a difference of exactly
 * zero, which looks like a real answer.
 *
 * SETTLED MEANS TWO READS 100 ms APART AGREE, bounded by wall clock. A count of
 * animation frames is no such bound: on a fast page two frames can pass before
 * the repaint lands, and the next read then measures the previous picture.
 */
const settledChroma = async (page) => {
  let previous = -1;
  await expect
    .poll(
      async () => {
        const now = await meanChroma(page);
        const moved = Math.abs(now - previous);
        previous = now;
        return moved;
      },
      { intervals: [100], timeout: 5_000 },
    )
    .toBeLessThan(0.01);
  return previous;
};

/**
 * How much chroma the heat grid ADDS, against one named ground mode.
 *
 * STARTS FROM A KNOWN STATE rather than inheriting one. An earlier version
 * measured "before" first and restored the layer to ON at the end, so the
 * SECOND call's baseline was already the with-cells picture, the toggle was a
 * no-op, and the chroma never moved. Unchecking first makes each call
 * self-contained and the two measurements unambiguous.
 */
const marginFor = async (page, mode) => {
  await setting(page, "#ground-mode", (c) => c.selectOption(mode));

  await page.locator("#layer-cells").uncheck();
  const withoutCells = await settledChroma(page);

  // THE CELLS NOW ARRIVE ASYNCHRONOUSLY (round 10, stage B): the snapshot
  // omits the array while the layer is off, so switching it on is a refresh
  // rather than a redraw.
  //
  // AND THE MAP IS THE WRONG SURFACE TO WAIT ON, which cost a gate run to
  // learn: `enableCellLayer` waits for Leaflet `.affordance-cell` paths, but
  // everything measured here is the 3D CANVAS, whose grid comes from a
  // separate async `buildGrid` worker call. Map cells present does not mean
  // the scene has redrawn, so `settledChroma` could still read the
  // without-cells picture -- and the margin came out exactly 0.
  //
  // Waiting for the SCENE CHROMA TO MOVE is the non-circular signal: it says
  // the scene incorporated the toggle, without assuming which way. 30 s rather
  // than `REPAINT`'s 15 s: this waits on a full refresh -- fetch loop, three
  // progressive rings, a worker mesh build -- not on a repaint. 15 s passed
  // 3/3 standalone and failed under full-suite load.
  const settle = { timeout: 30000 };
  await enableCellLayer(page);
  await expect.poll(() => meanChroma(page), settle).not.toBe(withoutCells);
  const withCells = await settledChroma(page);

  expect(withCells, `${mode}: frame has chroma with cells`).toBeGreaterThan(0);
  expect(
    withoutCells,
    `${mode}: frame has chroma without cells`,
  ).toBeGreaterThan(0);
  return withCells - withoutCells;
};

/**
 * How much the land-use tint must raise the frame's mean green excess over
 * the Volksgarten fixture, in levels. MEASURED in the first browser run
 * (headless Chromium, this test's pose and viewport): 11.60 with the tint
 * off, 14.76 on, a step of 3.16. Set to 2.0, leaving 1.16 levels (about a
 * third of the step) for renderer variance; a tint that greened the park
 * by less than two thirds of today's step fails, and a measured step below
 * 2.0 on another renderer is the value that would reverse this.
 */
const TINT_GREEN_STEP = 2.0;

/** Mean green excess of the 3D canvas: g minus the mean of r and b, 0-255. */
const meanGreenExcess = (page) =>
  page.evaluate(() => {
    const el = document.querySelector("#scene canvas");
    if (!(el instanceof HTMLCanvasElement)) return Number.NaN;
    const probe = document.createElement("canvas");
    probe.width = el.width;
    probe.height = el.height;
    const ctx = probe.getContext("2d");
    if (ctx === null) return Number.NaN;
    ctx.drawImage(el, 0, 0);
    const { data } = ctx.getImageData(0, 0, probe.width, probe.height);
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) {
      sum += (data[i + 1] ?? 0) - ((data[i] ?? 0) + (data[i + 2] ?? 0)) / 2;
    }
    return sum / (data.length / 4);
  });

test.describe("the read-only boot overrides (roofs, markings, furniture, ao, scheme)", () => {
  // WHY THIS TEST MATTERS: `?roofs=off`, `?markings=off`, `?furniture=off`
  // and `?ao=off` are read-only boot overrides for a side-by-side
  // comparison. Each must seed its switch, and the switch must never write
  // the link: a link that changed under a switch would carry a comparison
  // state the sender did not choose. A link naming a scheme the page does
  // not show must lose the parameter on boot, or it would be passed on as if
  // it meant something.
  //
  // ONE BOOT FOR ALL FIVE: each knob owns its own switch and its own key, so
  // they cannot interfere, and a boot here costs more than every check
  // together. The default halves (no knob: the switch starts on, and a
  // switch writes nothing) are in the city-look test, which boots without
  // any knob.
  test("every knob seeds its switch, a switch never writes the link, and an unknown scheme is dropped", async ({
    page,
  }) => {
    await stubNetwork(page);
    await page.goto(
      // `ring=off`: a build switch ends once every drawn cell shows its choice,
      // and seven software-drawn cells take longer than a step may wait. That
      // it waits for all of them is the neighbour ring's own test.
      `${AT_FIXTURE}&ring=off&roofs=off&markings=off&furniture=off&ao=off&scheme=neon`,
    );
    await waitForRefresh(page);

    await test.step("an unknown scheme boots the default and loses the parameter", async () => {
      await expect(page.locator("#colour-scheme")).toHaveValue("painted");
      await expect(page).not.toHaveURL(/[?&]scheme=/);
    });

    await test.step("a knob's value shows in its drawer control, and the quick sun slider mirrors the canonical one", async () => {
      // The knobs are read at boot into the store; the drawer shows what they
      // set, with the drawer closed (a read, not an action) and once opened.
      await expect(page.locator("#invented-roofs")).not.toBeChecked();
      await expect(page.locator("#sun-date")).toHaveValue(SUN_PIN_DATE);
      await page.locator("#settings-open").click();
      await page.locator("#layer-group-look > summary").click();
      await expect(page.locator("#invented-roofs")).toBeVisible();
      await expect(page.locator("#invented-roofs")).not.toBeChecked();
      await page.locator("#layer-group-look > summary").click();
      await page.locator("#settings-open").click();

      await page.locator("#sun-chip").click();
      const quick = page.locator("#sun-time-quick");
      await expect(quick).toHaveValue(
        await page.locator("#sun-time").inputValue(),
      );
      const chipBefore = await page.locator("#sun-chip-time").textContent();
      await quick.fill("150");
      await expect(page.locator("#sun-time")).toHaveValue("150");
      await expect(page.locator("#sun-chip-time")).not.toHaveText(
        chipBefore ?? "",
      );
      await page.locator("#sun-chip").click();
    });

    for (const [id, key] of [
      ["#invented-roofs", "roofs"],
      ["#markings", "markings"],
    ]) {
      await test.step(`${key}=off seeds the switch, and a switch never writes the link`, async () => {
        const box = page.locator(id);
        await expect(box).not.toBeChecked();
        await setting(page, id, (c) => c.check());
        await expect(page.locator(`${id}-status`)).toHaveText("");
        await expect(box).toBeEnabled();
        await expect(box).toBeChecked();
        await expect(page).toHaveURL(new RegExp(`[?&]${key}=off(&|$)`));
      });
    }

    await test.step("furniture=off boots the furniture layer off, and the switch never writes the link", async () => {
      const status = page.locator("#status");
      await expect(page.locator("#layer-furniture")).not.toBeChecked();
      await expect(status).not.toContainText(/d+ furniture/);
      await setting(page, "#layer-furniture", (c) => c.check());
      await expect(status).toContainText(/[1-9]d* furniture/);
      await expect(page).toHaveURL(/[?&]furniture=off(&|$)/);
    });

    await test.step("ao=off boots the ambient occlusion off, and the box never writes the link", async () => {
      const view = page.locator("[data-ao]");
      await expect(view).toHaveAttribute("data-ao", "off");
      await setting(page, "#light-open", (c) => c.click());
      const box = page.locator("#light-ao");
      await expect(box).not.toBeChecked();
      await box.check();
      await expect(view).toHaveAttribute("data-ao", "on");
      await expect(page).toHaveURL(/[?&]ao=off(&|$)/);
    });
  });
});

test.describe("the city-look section", () => {
  // WHY THIS TEST MATTERS: the city-look settings are long-term choices, so
  // they start FOLDED in the settings drawer (they first folded when, loose in
  // the old header, they wrapped it onto a second row and took height from the
  // canvas). This pins that the section starts folded with its controls
  // hidden, and that after unfolding it every switch still rebuilds and ends
  // on its echo.
  test("starts folded, and after unfolding every switch still rebuilds", async ({
    page,
  }) => {
    await stubNetwork(page);
    // `ring=off`: one cell to rebuild per switch, as in the test above.
    await page.goto(`/?lat=${50.9231}&lng=${6.9445}&ring=off`);
    await waitForRefresh(page);
    // NO FRAME READOUT WITHOUT `perf=1`: the default picture and every pixel
    // assertion stay as they were (the readout's own describe boots with the
    // knob). Asserted on this boot because it is one without that knob.
    await expect(page.getByTestId("perf-readout")).toHaveCount(0);
    await expect(page.getByTestId("perf-log-export")).toHaveCount(0);
    const section = page.locator("#layer-group-look");
    await page.locator("#settings-open").click();
    await expect(section).toBeVisible();
    await expect(section).not.toHaveAttribute("open", "");
    for (const id of [
      "#colour-scheme",
      "#invented-roofs",
      "#markings",
      "#layer-furniture",
    ]) {
      await expect(page.locator(id)).toBeHidden();
    }
    await page.locator("#settings-open").click();

    // Without a knob each switch starts on, and switching it off writes no
    // key: the default half of the boot-override test above.
    for (const [box, status, key] of [
      ["#invented-roofs", "#invented-roofs-status", "roofs"],
      ["#markings", "#markings-status", "markings"],
    ]) {
      await expect(page.locator(box)).toBeChecked();
      await setting(page, box, (c) => c.uncheck());
      await expect(page.locator(status)).toHaveText("");
      await expect(page.locator(box)).toBeEnabled();
      await expect(page.locator(box)).not.toBeChecked();
      await expect(page).not.toHaveURL(new RegExp(`[?&]${key}=`));
    }
    const select = page.locator("#colour-scheme");
    await setting(page, "#colour-scheme", (c) => c.selectOption("night"));
    await expect(page).toHaveURL(/[?&]scheme=night(&|$)/);
    await expect(page.locator("#colour-scheme-status")).toHaveText("");
    await expect(select).toBeEnabled();
    const status = page.locator("#status");
    await expect(status).toContainText(/[1-9]\d* furniture/);
    await setting(page, "#layer-furniture", (c) => c.uncheck());
    await expect(status).not.toContainText(/\d+ furniture/);
  });
});

/**
 * The least mean luma (Rec. 709, 0-255) of the BUILDINGS at the night point,
 * −30.1° over the Cologne fixture: what the night floor (`NIGHT_FLOOR` in
 * `atmosphere-rig.ts`) must keep them above. Measured in r1162 (about
 * 5 100 building pixels each) at floor intensity 0 / 0.04 / 0.08 / 0.15:
 * 2.39 / 3.24 / 4.42 / 6.88. 4 fails a floor of 0.04 and below (any floor
 * under about 0.07) and leaves the shipped 0.15 a margin of 2.9; a bound
 * above 6.9 would fail the shipped floor itself.
 */
const NIGHT_BUILDING_LUMA_MIN = 4;

/**
 * Mean luma (Rec. 709, 0-255) of the pixels the buildings change: the frame
 * with them against the frame without, a pixel counting when a channel moves
 * by more than 8. The buildings are switched back on before returning.
 *
 * WHY NOT THE WHOLE FRAME (r1162): the night floor lights the buildings, and
 * in this fixture the frame is mostly ground and sky, which it does not
 * light: the frame's mean at −30.1° is 33.5 with the floor and 31.1 without,
 * too close to bound, while the r1155 sweep's 5.2 against 0.8 was another
 * scene (Heidelberg, the real payload).
 */
const buildingPixelLuma = async (page) => {
  const snap = (key) =>
    page.evaluate((k) => {
      const el = document.querySelector("#scene canvas");
      if (!(el instanceof HTMLCanvasElement)) return -1;
      const probe = document.createElement("canvas");
      probe.width = el.width;
      probe.height = el.height;
      const ctx = probe.getContext("2d");
      if (ctx === null) return -1;
      ctx.drawImage(el, 0, 0);
      const { data } = ctx.getImageData(0, 0, probe.width, probe.height);
      window[k] = data;
      let sum = 0;
      for (let i = 0; i < data.length; i += 4) {
        sum += (data[i] ?? 0) + (data[i + 1] ?? 0) + (data[i + 2] ?? 0);
      }
      return sum;
    }, key);
  const settle = { timeout: 15_000 };
  const withSum = await snap("__buildingLumaWith");
  await setting(page, "#layer-buildings", (c) => c.uncheck());
  await expect
    .poll(() => snap("__buildingLumaWithout"), settle)
    .not.toBe(withSum);
  const withoutSum = await snap("__buildingLumaWithout");
  await setting(page, "#layer-buildings", (c) => c.check());
  await expect
    .poll(() => snap("__buildingLumaBack"), settle)
    .not.toBe(withoutSum);
  return page.evaluate(() => {
    const a = window.__buildingLumaWith;
    const b = window.__buildingLumaWithout;
    // A resize between the two snapshots would compare unrelated pixels
    // (or read past the shorter one) and still return a number.
    if (!a || !b || a.length !== b.length) {
      throw new Error(
        `buildingPixelLuma: the frames differ in size (${a?.length} and ${b?.length} bytes); the canvas changed between the snapshots`,
      );
    }
    let sum = 0;
    let n = 0;
    for (let i = 0; i < a.length; i += 4) {
      const moved = Math.max(
        Math.abs(a[i] - b[i]),
        Math.abs(a[i + 1] - b[i + 1]),
        Math.abs(a[i + 2] - b[i + 2]),
      );
      if (moved > 8) {
        sum += 0.2126 * a[i] + 0.7152 * a[i + 1] + 0.0722 * a[i + 2];
        n += 1;
      }
    }
    return { n, mean: n === 0 ? -1 : sum / n };
  });
};

/**
 * The time-of-day control and the constraint it is most likely to breach (the
 * affordance heat ramp must stay the loudest thing on screen).
 *
 * TWO CLAIMS, AND THE SECOND IS THE IMPORTANT ONE.
 *
 * The first is that the hotkey reaches the sun at all: nothing but this
 * connects a keypress to a repaint — and a control that exists in the class
 * and not on the page is the exact shape of "the data is right and the
 * picture never changed".
 *
 * The second is DEC-R4-5: **the affordance heat ramp must stay the loudest
 * thing on screen.** Until round 6 that constraint was enforced by looking at
 * screenshots, which means it had never actually been enforced. This is the
 * durable form of it.
 *
 * THE SUN IS REAL: a place, a date (pinned suite-wide to 23 Sep, see
 * `SUN_PIN_DATE`) and a time, stepped through a per-day stop list that is
 * fine near the horizon. The sun-sweep points are booted by URL pin (`?time=`,
 * apparent solar HH:MM) rather than reached by counting key presses: a count
 * ties the test to the step design, and it already went wrong once (a focused
 * <select> swallowed the keys and one sun was "measured" four times).
 */
test.describe("the time of day", () => {
  /**
   * DEC-R4-5 AT EVERY SUN THE USER CAN REACH: the evening golden hour, a 3.6°
   * morning, 24°, the September noon (38.9°), the JUNE noon (62.5°, the
   * highest sun at the fixture; the margin falls as the sun rises), and civil
   * twilight at −2.9° and −5.9°. The labels are the elevations the pinned
   * minutes actually give (computed with the framework's solar position). The
   * six daylight and civil-twilight points share two pages, three points
   * each, reached through the time slider; the two points below civil dusk
   * lie outside the slider's span and boot their own pages by URL pin.
   *
   * THE SLIDER LANDS 15-44 s AFTER EACH PINNED MINUTE. It has 1000 integer
   * steps across `daySpan` (civil dawn to civil dusk of the shown date), so a
   * pinned minute generally falls between two; the test takes the first step
   * at or after it, so the chip still reads that minute (asserted before each
   * measurement), and the sun stands at most about 0.12° of elevation from
   * the booted point (44 s near dusk). The measured values move in their last
   * printed digit against a boot by URL pin; every bound holds unchanged.
   *
   * THE CHIP ASSERTION HOLDS ONLY WHILE ONE STEP IS UNDER 60 s. On the pinned
   * September date a step is about 47 s, so the first step at or after a
   * minute still lies inside it. A date with a longer civil day (a June row
   * here would be about 68 s a step) can land past the next minute, and the
   * chip then reads a later time: such a row boots by URL pin instead.
   *
   * BOTH THE ISOLATED BACKDROP AND THE ONE A USER ACTUALLY SEES (F49), and
   * asserting only one of them is how this gate grew a hole: `cpu` is the plain
   * lit ground, which isolates the relationship DEC-R4-5 is about; `cpu-slope`
   * adds an aspect tint, isoclines and a rim light. The painted ground, the
   * page's default, is not held to this bound; its margin is on record in
   * the painted look's test (`layers-and-ground.spec.js`).
   *
   * **The wrong response to a red here is lowering the bound.** It is either
   * fixing the backdrop or re-judging the decision that made it so (the
   * natural-light EV in `atmosphere-rig.ts` is exactly that, measured). The
   * one re-judgement so far changed the SCENE, not the bound: wooded scenes
   * relax the rule, so the check runs with the forests off and the
   * bound stays 5 (see `expectHeatRampLoudest`).
   *
   * **AND THE CITY MUST STAY VISIBLE, because the margin alone rewards
   * darkness.** A darker backdrop always raises the heat grid's margin, so
   * the first Khronos Neutral retune chose −4.5 EV for a 150 % margin and
   * turned the lit buildings near black; the luma recorded then was measured
   * with the cells ON and could not show it. So each point also holds the LIT
   * SURFACES (the warm, low-saturation pixels: buildings and roads; not the
   * blue sky, not the cyan plates, which ignore the scene light), heat grid
   * OFF, to at least HALF their brightness under the baseline ACES −2 EV look
   * (measured 2026-09-24, below). It passes Neutral −2.75 at every point
   * (~1.4× the floor) and fails −3.75 at every point. The default light
   * settings (−3.15 EV, adaptation 0.83, sky light 3 for linear building
   * colours, gain 1.8 from 18° to 40°) pass every point, the 3.6° morning
   * with the least to spare (17.6 against 16.8).
   */
  // Every row stays: the lit luma is not monotone in elevation (33.6 at 3.6°,
  // 96.8 at 24°, 75.1 at 38.9°), so no row is implied by its neighbours. The
  // June noon (62.5°) runs in the light dialog's June-noon test, which shares
  // its boot.
  const DAY_POINTS = [
    // [label, date, apparent solar time, lit-surface luma under ACES −2 EV,
    //  the share of it the point must reach (half by default); null = the
    //  night, no lit-surface value; and, at the night, the least mean luma
    //  of the building pixels, NIGHT_BUILDING_LUMA_MIN]
    ["the golden hour (3.6°)", "2026-09-23", "17:36", 42.6],
    ["a 3.6° morning", "2026-09-23", "06:23", 33.6],
    ["a 24° morning", "2026-09-23", "08:41", 96.8],
    ["the September noon (38.9°)", "2026-09-23", "12:00", 75.1],
    ["civil twilight at −2.9°", "2026-09-23", "18:17", 20.8],
    ["civil twilight at −5.9°", "2026-09-23", "18:36", 16.5],
  ];
  // Below civil dusk, outside the time slider's span: each boots its own page.
  const NIGHT_POINTS = [
    // The night (r1155): the heat grid must stay the loudest thing under the
    // night floor (`NIGHT_FLOOR` in `atmosphere-rig.ts`) too. No lit-surface
    // value: that metric counts WARM pixels (r >= b) and the night floor is
    // cool, so at −30° it reads 0 however visible the city is; the floor's
    // presence and ramp are held by `atmosphere-rig.test.ts`.
    //
    // THE NIGHT'S CITY IS NOT BLACK (r1162, the r1158 review's MINOR 3): the
    // margins alone reward darkness, and the night floor is what keeps the
    // city readable at −30°, so the buildings' mean luma is held there
    // (NIGHT_BUILDING_LUMA_MIN says what it rests on). The heat grid is ON
    // then, as `marginFor` leaves it: `buildingPixelLuma` reads only the
    // pixels the buildings change, so the cells count only where a building
    // hides them, and the luma read there is the building's.
    ["nautical dusk at −12.1°", "2026-09-23", "19:16", null],
    [
      "the night at −30.1°",
      "2026-09-23",
      "21:28",
      null,
      0.5,
      NIGHT_BUILDING_LUMA_MIN,
    ],
  ];
  // THE DAY POINTS SHARE TWO PAGES, three points each, moved by the time
  // slider (civil dawn to civil dusk, which spans all six): each page boots
  // its first point by URL pin, and each later point is the slider position
  // whose instant is the first at or after the pinned minute, so the chip
  // reads that minute. The chip is asserted before each measurement, and the
  // instant the slider lands on is logged next to the pinned one.
  //
  // TWO PAGES, NOT ONE, for the test timeout rather than for the boot: all
  // six on one page took about 125 s against the 180 s timeout, contention
  // inflates a run 3-4x, and a retry repeats the whole test. Three points a
  // test halve both what one run must fit into the timeout and what a retry
  // repeats, for one extra boot.
  const DAY_HALVES = [DAY_POINTS.slice(0, 3), DAY_POINTS.slice(3)];
  /**
   * Moves the time slider to the first step at or after the pinned minute
   * of the booted day (see THE SLIDER LANDS above) and asserts the chip
   * reads that minute.
   */
  const slideToPinnedMinute = async (page, label, date, time) => {
    const landed = await page.evaluate(
      async ({ date, time }) => {
        // A dev-server URL resolved from the page root, not a node path:
        // it has an exact `ignoreUnresolved` entry in the repo-root
        // `knip.json`. Rename the module and both places move.
        const clock = await import("/src/sun-clock.ts");
        const place = { lat: 50.9231, lng: 6.9445 };
        const [y, m, d] = date.split("-").map(Number);
        const hours = clock.parseSolarTime(time);
        if (hours === null) throw new Error(`bad time ${time}`);
        const day = { year: y, month: m, day: d };
        const pinned = clock.instantAt(day, place, hours);
        const input = document.getElementById("sun-time");
        if (!(input instanceof HTMLInputElement)) {
          throw new Error("no #sun-time");
        }
        // The app maps a value as value / SUN_SLIDER_STEPS (1000, a
        // constant in `src/main.ts`), not by the control's own `max`,
        // so the control must span exactly 0 to that constant.
        if (Number(input.min) !== 0) {
          throw new Error(`slider min ${input.min}, not 0`);
        }
        const steps = 1000;
        if (Number(input.max) !== steps) {
          throw new Error(`slider max ${input.max}, not ${steps}`);
        }
        const value = Math.ceil(
          clock.instantToSlider(pinned, place) * steps - 1e-9,
        );
        input.value = String(value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
        const instant = clock.sliderToInstant(value / steps, day, place);
        return { value, offsetSeconds: (instant - pinned) / 1000 };
      },
      { date, time },
    );
    console.log(
      `${label}: slider ${landed.value}, ${landed.offsetSeconds.toFixed(1)} s after the pinned minute`,
    );
    await expect(page.locator("#sun-chip")).toHaveAccessibleName(
      `Sun time ${time}`,
    );
  };
  for (const points of DAY_HALVES) {
    const [first] = points;
    if (first === undefined) throw new Error("no day points");
    test(`the heat ramp stays the loudest thing at ${points.map(([label]) => label).join(", ")}, moved by the time slider`, async ({
      page,
    }) => {
      await stubNetwork(page);
      await page.goto(
        `/?lat=${50.9231}&lng=${6.9445}&date=${first[1]}&time=${first[2]}&ao=off`,
      );
      await waitForRefresh(page);
      // The slider moves the time within the booted day only, so every point
      // of a half shares the booted date; the first point is the booted one
      // and is measured as booted, the others are reached by the slider.
      expect(new Set(points.map(([, date]) => date))).toEqual(
        new Set([first[1]]),
      );
      for (const [
        index,
        [label, date, time, approvedLit, share = 0.5, minBuildingLuma = null],
      ] of points.entries()) {
        await test.step(`at ${label}`, async () => {
          if (index > 0) await slideToPinnedMinute(page, label, date, time);
          await expectHeatRampLoudest(
            page,
            label,
            approvedLit,
            share,
            minBuildingLuma,
          );
        });
      }
    });
  }

  // THE SAME FLOORS WITH THE BUILDING SHADOWS ON: shadows only darken, so
  // the lit surfaces are the bound they can break (the heat grid's margin
  // only rises over a darker backdrop). New rows, not new bounds: each tier
  // that draws a different shadow (two maps, one map) at every day point.
  // The phone tier is the two-map shape at a smaller map size. On a red,
  // the response is the ramp's full-strength elevation raised through 8,
  // 12, 16 and 20 degrees, never a lower bound.
  for (const tier of ["high", "low"]) {
    for (const points of DAY_HALVES) {
      const [first] = points;
      if (first === undefined) throw new Error("no day points");
      test(`with the ${tier} building shadows the lit surfaces hold their floor at ${points.map(([label]) => label).join(", ")}`, async ({
        page,
      }) => {
        await stubNetwork(page);
        await page.goto(
          `/?lat=${50.9231}&lng=${6.9445}&date=${first[1]}&time=${first[2]}&ao=off&cityShadows=${tier}`,
        );
        await waitForRefresh(page);
        await expect(page.locator("#scene")).toHaveAttribute(
          "data-city-shadows",
          tier,
        );
        // The scene `expectHeatRampLoudest` measures the lit surfaces in.
        await setting(page, "#layer-tint", (c) => c.uncheck());
        await page.locator("#layer-cells").uncheck();
        for (const [
          index,
          [label, date, time, approvedLit, share = 0.5],
        ] of points.entries()) {
          await test.step(`at ${label}`, async () => {
            if (index > 0) await slideToPinnedMinute(page, label, date, time);
            await settledChroma(page);
            const lit = await litSurfaceLuma(page);
            console.log(
              `building shadows ${tier} at ${label}: lit surfaces ${lit.toFixed(1)} (approved ${approvedLit}, floor ${(approvedLit * share).toFixed(1)})`,
            );
            expect(lit, `lit surfaces at ${label}`).toBeGreaterThan(
              approvedLit * share,
            );
          });
        }
      });
    }
  }

  for (const [
    label,
    date,
    time,
    approvedLit,
    share = 0.5,
    minBuildingLuma = null,
  ] of NIGHT_POINTS) {
    test(`DEC-R4-5: the heat ramp stays the loudest thing at ${label}`, async ({
      page,
    }) => {
      await stubNetwork(page);
      await page.goto(
        `/?lat=${50.9231}&lng=${6.9445}&date=${date}&time=${time}&ao=off`,
      );
      await waitForRefresh(page);
      await expectHeatRampLoudest(
        page,
        label,
        approvedLit,
        share,
        minBuildingLuma,
      );
    });
  }
});

/**
 * The heat-ramp rule at one booted sun: the heat grid's margin over the plain and the
 * slope ground, and the lit city's brightness with the grid off. Leaves the
 * ground in the slope mode with the cells ON.
 */
async function expectHeatRampLoudest(
  page,
  label,
  approvedLit,
  share = 0.5,
  minBuildingLuma = null,
) {
  const SLOPE_MODE = "cpu-slope";
  // THE SCENE THIS RULE IS ABOUT HAS NO FORESTS. Wooded scenes relax the
  // heat-ramp loudness rule: where a wood is mapped, the invented crowns may
  // outshine the heat grid. The fixture maps a wood, so the check runs with
  // the forests off (the suite's `forests=off` boot, held here); the bound
  // itself is unchanged.
  await expect(page.locator("#forests")).not.toBeChecked();
  // THE LAND-USE TINT OFF TOO: `litSurfaceLuma` counts warm low-chroma
  // pixels, and O2's commercial, park, farmland and sand colours pass that
  // filter while today's ground fails it, so with the tint on this gate would
  // partly measure ground against floors set for buildings and roads. Off,
  // the ground is today's exactly, and no floor moves. The tint has its own
  // e2e below in this file. On by default, so switched back on below.
  await setting(page, "#layer-tint", (c) => c.uncheck());
  // The lit city first, heat grid off, in the suite's ground mode.
  await page.locator("#layer-cells").uncheck();
  await settledChroma(page);
  const lit = await litSurfaceLuma(page);
  const frame = await meanLuma(page);
  const plain = await marginFor(page, "cpu");
  const onSlope = await marginFor(page, SLOPE_MODE);
  console.log(
    `heat grid at ${label}: plain ${plain.toFixed(2)}, ${SLOPE_MODE} ${onSlope.toFixed(2)}, lit surfaces ${lit.toFixed(1)} (approved ${approvedLit}), frame luma without cells ${frame.toFixed(2)}, luma with cells ${(await meanLuma(page)).toFixed(1)}`,
  );
  expect(plain, `plain ground at ${label}`).toBeGreaterThan(5);
  expect(onSlope, `${SLOPE_MODE} at ${label}`).toBeGreaterThan(5);
  if (approvedLit !== null) {
    expect(lit, `lit surfaces at ${label}`).toBeGreaterThan(
      approvedLit * share,
    );
  }
  if (minBuildingLuma !== null) {
    const city = await buildingPixelLuma(page);
    console.log(
      `${label}: building pixels ${city.n}, building luma ${city.mean.toFixed(2)}`,
    );
    expect(city.n, `building pixels at ${label}`).toBeGreaterThan(1000);
    expect(city.mean, `building luma at ${label}`).toBeGreaterThan(
      minBuildingLuma,
    );
  }
  await setting(page, "#layer-tint", (c) => c.check());
}

/**
 * The affordance-tile look presets.
 *
 * WHY THIS TEST EXISTS RATHER THAN A SCREENSHOT. The presets are an
 * experiment, so what can be asserted is not which look is right - that is a
 * visual judgement - but that the experiment WORKS: the key cycles, each
 * preset actually changes the picture, and the default is the look that
 * shipped.
 *
 * The last of those is what protects the default: the losing branches stay
 * alive until the heat radius widens, so a preset accidentally becoming the
 * default would ship an experiment, and nothing else would notice.
 */
async function tilePresetSteps(page) {
  // CELLS ON: they start OFF since DEC-R7b-6, and this test judges the GRID
  // through the canvas rather than through the Leaflet DOM — so with the
  // layer off it compares two identical pictures and reports 0 changed
  // pixels, which looks like a broken repaint rather than a hidden layer.
  await enableCellLayer(page); // async since round 10 stage B

  await test.step("the default is the look that shipped", async () => {
    // Asserted on the STATUS LINE rather than on pixels: "which preset is
    // active" is a fact about state, and pixels are how the next step checks
    // that the state reaches the screen. Conflating them would make a
    // failure ambiguous.
    await expect(page.locator("#status")).toContainText("tiles current");
  });

  await test.step("pressing the key changes the picture", async () => {
    await installFrameProbe(page);
    await stashStableFrame(page);

    await expectNoPanelOpen(page);
    await focusPageForHotkeys(page);
    await page.keyboard.press("p");

    // The first step away from `current` is `opaque`, which only changes
    // alpha — so this also proves the cheap axes reach the material without a
    // republish.
    await expect(page.locator("#status")).toContainText("tiles opaque");
    await expect
      .poll(async () => (await diffFromStash(page, 24)).differing, REPAINT)
      .toBeGreaterThan(1000);
  });

  await test.step("a geometry preset rebuilds the grid rather than failing", async () => {
    // `prototype` and `bars` change the VERTEX BUFFERS, so they go through the
    // worker. The risk is not that they look wrong — it is that the rebuild
    // throws on an indexing mistake and the grid silently disappears, which a
    // cell-count assertion catches and a screenshot would not.
    for (const expected of ["prototype", "bars"]) {
      await page.keyboard.press("p");
      await expect(page.locator("#status")).toContainText(`tiles ${expected}`);
      await expect(page.locator("#status")).toContainText(/\d+ cells/);
    }
  });

  await test.step("the cycle returns to the default", async () => {
    // Pressing through the whole list must come back, or the shipped look
    // becomes unreachable once someone has pressed the key.
    await page.keyboard.press("p");
    await expect(page.locator("#status")).toContainText("tiles translucent");
    await page.keyboard.press("p");
    await expect(page.locator("#status")).toContainText("tiles current");
  });

  await test.step("the preset is listed in the shortcut help", async () => {
    await page.keyboard.press("?");
    await expect(page.locator("#hotkey-help")).toContainText("preset");
    await page.keyboard.press("?");
  });
}

test.describe("the NPC agent", () => {
  test("routes on a click, walks it, and lets the scene go quiet again", async ({
    page,
  }) => {
    // ONE BOOT FOR THE WHOLE AGENT FLOW, and the reason is measured rather
    // than stylistic. This suite's boot takes ~4.8 s and the e2e stage is 93
    // % of this package's gate, so adding a separate boot per feature test
    // multiplies total runtime. Covering the whole flow in one test keeps
    // boot count down.
    //
    // THE FOUR STEPS, and why they have to share a boot: the control click is
    // what stops the walking assertions being satisfied by an agent that always
    // takes the long way (avoiding a vacuous fixture), and the quiet
    // assertion is only meaningful against frames that were RISING a moment
    // earlier.
    await stubNetwork(page);
    await page.goto(AT_FIXTURE);
    await waitForRefresh(page);

    const scene = page.locator("#scene");

    // NOTHING IS TURNED OFF FIRST, and that is the assertion hiding in the
    // setup. For one commit this test had to `uncheck` the `areas` layer,
    // because a region slab outranked the ground and the four `battleArea`
    // slabs blanket everything near the user at this fixture — so every click
    // resolved to a region and the agent could never be ordered. DEC-R11-21
    // reversed that precedence, and the demo's DEFAULT configuration is what
    // this test now runs against.
    const canvas = page.locator("#scene canvas");
    const box = await canvas.boundingBox();
    if (box === null) throw new Error("no canvas box");
    await expectNoPanelOpen(page);
    /** A click at a fraction of the canvas, in page coordinates. */
    const clickAt = (fx, fy) =>
      page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
    /** The same click, with a named mouse button. */
    const clickAtWith = (fx, fy, button) =>
      page.mouse.click(box.x + box.width * fx, box.y + box.height * fy, {
        button,
      });

    await test.step("a right-click on open ground orders nothing", async () => {
      // THE STEP GOES FIRST because "no route was drawn" is only an assertion
      // while no route has ever been drawn — after the next step there is a
      // stale `data-route` to confuse it, and "unchanged" is a much weaker
      // observation than "still absent".
      //
      // R13-7: the view picked on `pointerup` without reading `event.button`,
      // so this exact gesture ordered the NPC *and* opened the context menu.
      // DEC-R13-8 reserves the secondary button for the coordinate-copy
      // affordance, and reserving it means first making it inert.
      await clickAtWith(0.5, 0.72, "right");
      // A NEGATIVE ASSERTION NEEDS A REAL WINDOW, and `expect.poll(…).toBe(null)`
      // does not give one: it passes at t=0, before the worker could possibly
      // have answered, so it would stay green with the guard deleted. That is
      // exactly the vacuous assertion the comments further down this test warn
      // about. TWO SUCCESSIVE POLLS AGREEING is the same idiom the quiescence
      // step uses, and for the same reason — the poll's own interval supplies
      // the gap, so there is no `waitForTimeout` to tune. If a route does
      // appear, the attribute never goes back to null and this times out.
      let absentBefore = false;
      await expect
        .poll(
          async () => {
            const absent = (await scene.getAttribute("data-route")) === null;
            const twice = absent && absentBefore;
            absentBefore = absent;
            return twice;
          },
          { timeout: 10000, intervals: [500] },
        )
        .toBe(true);
    });

    await test.step("a click on open ground draws a route, near-straight", async () => {
      // THE CONTROL, and it is the first step for the reason the unit suite
      // puts its own control first: without it, "a route was drawn" and "a
      // route wanders" are the same observation. The ratio is what makes it an
      // assertion rather than a sighting.
      //
      // Just below the camera's pivot, which is open ground at the fixture —
      // the buildings sit in the upper-middle of the frame (the existing
      // unpickable test relies on the same layout).
      await clickAt(0.5, 0.72);

      await expect
        .poll(() => scene.getAttribute("data-route"), REPAINT)
        .not.toBe(null);
      const drawn = await scene.getAttribute("data-route");
      const [points, lengthM, straightM] = String(drawn).split(":").map(Number);

      // A polyline, not a single point: the agent has somewhere to walk.
      expect(points).toBeGreaterThan(1);
      expect(lengthM).toBeGreaterThan(0);
      // NEAR-STRAIGHT. A hex grid cannot draw a perfect line and the route is
      // quantised to res-13 cell centres, so 1.6x is loose for the
      // quantisation and far tighter than any detour around a building.
      expect(lengthM).toBeLessThan(straightM * 1.6);
    });

    await test.step("the agent moves, so the scene keeps drawing", async () => {
      // Frames are scheduled ON DEMAND in this view (DEC-R3-9) — there is no
      // permanent rAF loop — so a rising counter here is only explicable by
      // something actually animating.
      const frames = () => scene.getAttribute("data-frames").then(Number);
      const before = await frames();
      await expect.poll(frames, REPAINT).toBeGreaterThan(before);
    });

    await test.step("and the scene goes QUIET once it arrives", async () => {
      // THE ASSERTION THE WHOLE STAGE RESTS ON (DEC-R11-15). The accepted risk
      // was a reintroduced permanent render loop — measured at ~6x slower e2e
      // with one test into a timeout — and this is the only thing that catches
      // one. It had to exist in W3's first commit rather than be added
      // afterwards, because landing the frame scheduling together with new UI
      // is what would make such a regression hard to attribute.
      //
      // QUIESCENCE, not a fixed wait: the walk's duration depends on whatever
      // route the fixture produced, so "it stopped" is the observable and "it
      // stopped by now" is not. Two SUCCESSIVE POLLS agreeing is the whole
      // measurement — the poll's own interval supplies the gap, so there is no
      // `waitForTimeout` here and nothing to tune if the route length changes.
      let previous = -1;
      await expect
        .poll(
          async () => {
            const now = Number(await scene.getAttribute("data-frames"));
            const unchanged = now === previous;
            previous = now;
            return unchanged;
          },
          { timeout: 30000, intervals: [500] },
        )
        .toBe(true);
    });

    await test.step("a second order replaces the first route", async () => {
      // THE SUPERSEDING PATH, which is the one thing about clicking twice that
      // only the running app can show: the click handler, `latestOnly`, the
      // worker queue and the polyline teardown all have to agree that the
      // newest destination wins. The route search is SYNCHRONOUS inside the
      // worker and an `abort` cannot preempt it, so "the newest click wins" is
      // the honest guarantee — and this is what proves it holds.
      //
      // NOT A BUILDING CLICK. DEC-R11-17's blocker — a click on a facade
      // resolving to nothing rather than to the ground behind it — is pinned by
      // five assertions in `pick.test.ts`, and asserting it here would need a
      // building at a KNOWN screen coordinate, which this fixture does not
      // guarantee: the first attempt clicked what the older "buildings stay
      // unpickable" test uses and landed on open ground, drawing a route. A
      // browser test that silently clicks empty ground while claiming to click
      // a building would be a vacuous assertion.
      const before = await scene.getAttribute("data-route");
      // WHERE THE AGENT IS STANDING when the second order is given — the end of
      // the first route, since the step above waited for the walk to finish.
      const stoodAt = await scene.getAttribute("data-agent");
      expect(stoodAt).not.toBeNull();

      await clickAt(0.35, 0.62);
      await expect
        .poll(() => scene.getAttribute("data-route"), REPAINT)
        .not.toBe(before);

      // AND IT DID NOT TELEPORT BACK TO THE START (raised in review on #274).
      // The cycle read the USER's position for both the click target and the
      // agent's, so a second order without moving planned from the user again
      // and snapped the cone back before it began walking. The agent's own
      // position is the start of the new route, so one frame into the walk it
      // is still within a stride of where it stopped.
      const [stoodX, stoodZ] = String(stoodAt).split(",").map(Number);
      // POLLED: a new route first DELETES `data-agent` (the scene's teardown)
      // and rewrites it on the first walked frame, so a read in that gap is
      // `null` → `NaN` — which is what a slow CI runner produced on 2026-09-06
      // (the r648 cascade). Wait for two finite numbers, then compare.
      let agentNow = null;
      await expect
        .poll(async () => {
          const parts = String(await scene.getAttribute("data-agent"))
            .split(",")
            .map(Number);
          if (parts.length === 2 && parts.every(Number.isFinite)) {
            agentNow = parts;
          }
          return agentNow;
        }, REPAINT)
        .not.toBeNull();
      const [nowX, nowZ] = agentNow;
      // Generous: one frame of walking at AGENT_SPEED_MPS is metres, while the
      // teleport this catches is the whole distance of the first route.
      expect(Math.hypot(nowX - stoodX, nowZ - stoodZ)).toBeLessThan(20);
    });

    await test.step("a click on a drawn cell both opens the panel and orders", async () => {
      // STAGE 3 (DEC-R13-6), AND BOTH HALVES HAVE TO BE ASSERTED: opening the
      // panel alone is what shipped before, and ordering alone is the naive
      // fix. Either one on its own passes half of this step.
      //
      // THE CELL LAYER IS OFF BY DEFAULT (DEC-R7b-6), which is exactly why the
      // bug went unnoticed — so the step turns it on first, through the helper
      // that also waits out the progressive widening. Nothing else in this test
      // needs cells, and it runs last for that reason.
      await enableCellLayer(page);

      const panel = page.locator("#details");
      /** Whether the route attribute moved off `was` within a worker round trip. */
      const routeChanged = async (was) =>
        page
          .waitForFunction(
            (previous) =>
              document.querySelector("#scene")?.getAttribute("data-route") !==
              previous,
            was,
            { timeout: 4000 },
          )
          .then(
            () => true,
            () => false,
          );

      // A SWEEP, FOR THE REASON THE OLDER GRID-PICK TEST SWEEPS: the fixture's
      // grid covers the centre of the view, but which pixel is over a CELL
      // depends on how large a working set that run happened to score. A fixed
      // point landed on a region slab instead, which opens the panel and orders
      // nothing — so a single click would fail intermittently, and a weaker
      // assertion would pass on the wrong thing.
      //
      // THE PAIR IS SELF-DISCRIMINATING, which is what makes this a test of
      // DEC-R13-6 rather than of two unrelated facts:
      //
      // - a REGION click opens the panel and leaves the route alone;
      // - a GROUND click orders the agent and opens no panel;
      // - only a CELL does both, which is exactly the behaviour this stage adds.
      //
      // Opening the panel alone is what shipped BEFORE this stage, and ordering
      // alone is the naive fix, so either half on its own proves nothing.
      // THE PANEL IS CLOSED BEFORE EVERY CLICK, and that is not tidiness
      // (raised in review on #276). It stays open once opened, so without this
      // a region click on one offset could leave it visible and a GROUND click
      // on the next offset could change the route — two different clicks
      // satisfying the two halves, which is precisely the vacuous pass this
      // pair was written to prevent. Closing first makes "visible" mean "THIS
      // click opened it".
      const sweep = async () => {
        for (const [dx, dy] of [
          [0, 0],
          [-40, 20],
          [40, 20],
          [0, 60],
          [-80, 60],
          [0, 120],
          [-60, 140],
          [60, 140],
        ]) {
          if (await panel.isVisible()) {
            await panel.locator(".panel-close").click();
            await expect(panel).toBeHidden();
          }
          const before = await scene.getAttribute("data-route");
          await page.mouse.click(
            box.x + box.width / 2 + dx,
            box.y + box.height / 2 + dy,
          );
          if (!(await panel.isVisible())) continue;
          if (await routeChanged(before)) return true;
        }
        return false;
      };
      await expect.poll(sweep, { timeout: 40_000 }).toBe(true);
      await expect(panel).toBeVisible();
    });
  });

  test("brings the beacon into frame even from a CLOSE camera", async ({
    page,
  }) => {
    /**
     * WHY A SECOND, CLOSER TEST (PR #344 review).
     *
     * `lookAtFrom` preserves the current distance, so where it AIMS decides
     * whether the mark lands in frame. Aiming at the ground under the beacon
     * works at the default zoom — the mark is only ~11-26 m above the pivot and
     * the frustum is hundreds of metres wide there — and fails close in, where
     * that same offset pushes the marker off the top of the screen.
     *
     * A beacon check at the default distance cannot see the difference: there
     * both aim points keep the beacon on screen, so it passes against the bug.
     * This one starts the camera at `MIN_CAMERA_DISTANCE_M` via the shareable
     * camera link, which is the route a user takes by pasting one.
     *
     * **MEASURED, and the distance had to be measured too.** Differing pixels
     * when the quest is cleared, aiming at the ground versus at the mark:
     *
     * - `cdist=30`: **5 289** vs **16 072** — a 3x difference, and the only
     *   regime where the two are far enough apart to assert on;
     * - `cdist=45`: 6 439 vs 6 725 — indistinguishable, which is why a first
     *   version of this test at 45 m PASSED against the bug;
     * - `cdist=80`: 2 658 vs 2 067 — the ground aim is marginally better.
     *
     * ⚠️ It also refines the review's wording: aiming at the ground does not
     * push the marker off screen, it cuts roughly two thirds of it off. The fix
     * is the same; the claim is smaller than "invisible".
     */
    await pinQuestClock(page);
    await stubNetwork(page);
    await page.goto(`${AT_FIXTURE}&clat=50.9231&clng=6.9445&cdist=30`);
    await waitForRefresh(page);

    await page.locator("#geo-event").click();
    await expect(page.locator("#map .geo-winner")).not.toHaveCount(0);

    await installFrameProbe(page);
    await stashStableFrame(page);

    // CLEARING IS THE CLEAN EDGE. Searching moves the camera, so the frame
    // changes either way and proves nothing about the beacon; clearing moves
    // nothing but the marker, so a frame that changes changed because the
    // beacon left it.
    await page.locator("#geo-event-clear").click();
    await expect(page.locator("#map .geo-winner")).toHaveCount(0);

    // 10 000 SITS BETWEEN THE TWO MEASURED REGIMES (5 289 aiming at the ground,
    // 16 072 aiming at the mark). Tuned to a measurement rather than guessed,
    // and stated as such: a looser bound would pass against the bug, which is
    // exactly what the 45 m version of this test did.
    await expect
      .poll(async () => (await diffFromStash(page, 24)).differing, {
        timeout: 15_000,
      })
      .toBeGreaterThan(10_000);
  });
});

/**
 * The desktop shadow COMPILE CHECK (`?shadowCheck=1`).
 *
 * WHY THIS EXISTS. The AR sun shadow turns shadow maps on, and three then
 * recompiles EVERY lit material with `USE_SHADOWMAP`, the demo's patched
 * ones included. A chunk that no longer compiles fails silently in AR: a
 * console error and a missing object, on a phone, mid-session. No e2e can
 * enter AR (the suite rejects `requestSession`), so this is the desktop half
 * of the same switch, on the same materials. Nothing receives a shadow on
 * the desktop, so the picture is the ordinary one and each layer is proven
 * the usual way: switching it changes the frame.
 */
test.describe("with shadow maps on (?shadowCheck=1)", () => {
  test("still draws buildings, cells and beacons, and the console stays clean", async ({
    page,
  }) => {
    const errors = [];
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    page.on("pageerror", (error) => errors.push(String(error)));
    await pinQuestClock(page);
    await stubNetwork(page);
    await page.goto(`${AT_FIXTURE}&shadowCheck=1`);
    await waitForRefresh(page);

    // NOT VACUOUS: the switch took effect and a shadow map was really drawn
    // (three allocates it on the first shadow pass). Without this the rest
    // would pass on a build that never turned shadows on.
    await expect(page.locator("#scene")).toHaveAttribute(
      "data-shadow-check",
      "rendered",
    );
    await installFrameProbe(page);

    await test.step("the cells draw", async () => {
      await stashStableFrame(page);
      await enableCellLayer(page);
      // MEASURED 2026-09-24 at the fixture: 132 411 differing pixels. The
      // failure that matters reads 0 (a mutant whose cell shader breaks only
      // under USE_SHADOWMAP drew nothing), so any floor between a few hundred
      // and a third of the measurement gives the same verdict.
      await expect
        .poll(async () => (await diffFromStash(page, 24)).differing, {
          timeout: 15_000,
        })
        .toBeGreaterThan(40_000);
    });

    await test.step("the buildings draw", async () => {
      await stashStableFrame(page);
      await setting(page, "#layer-buildings", (c) => c.uncheck());
      // MEASURED: 6 776 differing pixels; the floor is about a third.
      await expect
        .poll(async () => (await diffFromStash(page, 24)).differing, {
          timeout: 15_000,
        })
        .toBeGreaterThan(2_000);
      await setting(page, "#layer-buildings", (c) => c.check());
    });

    await test.step("a quest beacon draws", async () => {
      await page.locator("#geo-event").click();
      await expect(page.locator("#map .geo-winner")).not.toHaveCount(0);
      // The search republishes the scene once it has found its quest, and the
      // frame settles only after that refresh ends. The busy mark is raised in
      // the same task that draws the marker, so it is up when the wait starts.
      await expect(page.locator("#status")).not.toHaveClass(/is-loading/, {
        timeout: 30_000,
      });
      await stashStableFrame(page);
      // Clearing moves nothing but the marker, as the close-camera test above
      // explains, so the difference is the beacon: measured 248 differing
      // pixels at this distance, against a floor of 100.
      await page.locator("#geo-event-clear").click();
      await expect(page.locator("#map .geo-winner")).toHaveCount(0);
      await expect
        .poll(async () => (await diffFromStash(page, 24)).differing, {
          timeout: 15_000,
        })
        .toBeGreaterThan(100);
    });

    // A shader that fails to compile logs here (THREE.WebGLProgram).
    const noise =
      /Rule table fetch failed|net::ERR_FAILED|Failed to load resource/;
    expect(errors.filter((text) => !noise.test(text))).toEqual([]);
  });
});

/**
 * THE LIGHT DIALOG. Noon lighting is tuned through it, so each claim is a
 * pixel claim at a pinned high sun (the boot sun is 20°, where the gain is 1
 * whatever its maximum), and the dialog's readouts are held to the sweep's
 * own independent measures on the same frame.
 */
test.describe("the light dialog", () => {
  // `ao=off`: the light gates' approved lumas were set on the frame without
  // the ambient occlusion; its own darkening is bounded in its own test.
  const JUNE_NOON = `/?lat=${50.9231}&lng=${6.9445}&date=2026-06-21&time=12:00&ao=off`;
  const readoutLuma = async (page) => {
    const text = (await page.locator("#light-readout").textContent()) ?? "";
    return Number(/Lit surfaces (\d+(?:\.\d+)?)/.exec(text)?.[1] ?? Number.NaN);
  };
  /** Sets a slider as a user does: input while dragging, change on release. */
  const slide = (page, field, value) =>
    page.locator(`#light-${field}`).evaluate((input, v) => {
      input.value = String(v);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }, value);

  // ONE JUNE-NOON BOOT: the sun clock reads `?date=&time=` only at boot, so the
  // heat-ramp check, the readout parity and the dialog's levers all share this
  // state. Parity runs before the levers, because the levers change the light.
  test("at the June noon: the heat ramp stays the loudest thing, the dialog reads the sweep's numbers, and its levers brighten noon, kept in the URL", async ({
    page,
  }) => {
    await stubNetwork(page);
    await page.goto(JUNE_NOON);
    await waitForRefresh(page);

    await test.step("the heat ramp stays the loudest thing at the June noon (62.5°)", async () => {
      // THE NOON BRIGHTENING: at a sun above 45° the buildings and roads are
      // lifted to the approved noon brightness, so this point must reach 95 %
      // of it (a ×1.3 lift measured 59.6, short of 61.5).
      await expectHeatRampLoudest(page, "the June noon (62.5°)", 64.7, 0.95);
    });

    await test.step("reads the same brightness and heat-grid margin as the sweep", async () => {
      // WHY: the dialog's readouts must equal the sweep's own measures on the
      // same view, or tuning would rely on a number the gate does not use.
      // The margin is compared in the suite's ground mode.
      await page.locator("#layer-cells").uncheck();
      await settledChroma(page);
      const inlineLit = await litSurfaceLuma(page);
      // Closed at boot: nothing below has opened it yet.
      await expect(page.locator("#light-dialog")).toBeHidden();
      await setting(page, "#light-open", (c) => c.click());
      // Tolerances from the measurement (2026-09-24: 65.0 vs 65.0, margin 5.31
      // vs 5.31 on the same view): the readout rounds to 0.1 and 0.01, so a
      // real divergence in either measure shows well above them.
      expect(Math.abs((await readoutLuma(page)) - inlineLit)).toBeLessThan(0.2);
      const inlineMargin = await marginFor(page, "cpu-slope");
      await page.locator("#light-check").click();
      await expect(page.locator("#light-readout")).toContainText(
        "Heat grid adds",
      );
      const text = (await page.locator("#light-readout").textContent()) ?? "";
      const margin = Number(/adds ([\d.-]+)/.exec(text)?.[1]);
      console.log(
        `light dialog parity: lit ${inlineLit.toFixed(1)} vs ${(await readoutLuma(page)).toFixed(1)}; margin ${inlineMargin.toFixed(2)} vs ${margin.toFixed(2)}`,
      );
      expect(Math.abs((await readoutLuma(page)) - inlineLit)).toBeLessThan(0.2);
      expect(Math.abs(margin - inlineMargin)).toBeLessThan(0.05);
      // The margin itself, not the dialog's verdict word (the unit tests
      // hold the word on both sides of the bound): this boot view has its
      // mapped wood on, so it sits below the bound by design, and the floor
      // stated in `light-dialog.ts.md` is what catches a collapse of it.
      expect(margin).toBeGreaterThan(1);
      // WHY: the dialog sits inside the 3D view's container, and its clicks
      // (the back arrow on every `setting`, "Check heat grid") used to bubble
      // into a scene pick that ordered the NPC to the ground under the
      // button. Measured in a trace: the back arrow's click set
      // `data-routing`, a route was drawn 0.2 s later, and the walk kept the
      // frame moving under `settledChroma` past its 5 s. No canvas has been
      // clicked in this test, so no order may have been given:
      // `data-routing` is set on every order, a planned one or not, while
      // `data-route` only appears once a route was found.
      await expect(page.locator("#scene")).not.toHaveAttribute("data-routing");
      await expect(page.locator("#scene")).not.toHaveAttribute("data-route");
    });

    await test.step("opens from its button and the l key, closes with Escape, and brightens noon with the gain, the sky light and the EV, kept in the URL", async () => {
      // WHY: each lever the owner tunes must move the lit surfaces the way the
      // M0 spike measured, and the URL must keep the pick through a reload. From
      // the defaults (gain 1.8, sky light 3 since r1158, EV -3.15; DEC-LIGHT-9) each
      // lever is taken to its slider's end, so the step stays well above the
      // threshold whatever the default.
      // BACK TO THE BOOT STATE first: the parity step left the dialog open
      // and the heat grid on, and the brightness compared across the reload
      // below is the boot view's.
      const dialog = page.locator("#light-dialog");
      await page.locator("#light-gainMax").press("Escape");
      await expect(dialog).toBeHidden();
      await page.locator("#layer-cells").uncheck();
      // FORESTS OFF, as in the heat-ramp check above: the fixture maps a
      // wood, and its crowns stand in front of the lit facades. With the old
      // invented woods on, the readout read 24.9 at this view against 65.3
      // without them, so the levers would be judged on the trees rather than
      // on the lit city. The suite boots them off; held here.
      await expect(page.locator("#forests")).not.toBeChecked();
      // And the land-use tint off, for the reason `expectHeatRampLoudest`
      // gives: the readout counts warm low-chroma pixels, which O2's ground
      // colours are, and the levers are about the lit city.
      await setting(page, "#layer-tint", (c) => c.uncheck());
      await settledChroma(page);
      // The dialog opens from its button and the l key, and closes with Escape.
      await setting(page, "#light-open", (c) => c.click());
      await expect(dialog).toBeVisible();
      await page.locator("#light-gainMax").press("Escape");
      await expect(dialog).toBeHidden();
      await page.locator("body").press("l");
      await expect(dialog).toBeVisible();
      const base = await readoutLuma(page);
      expect(base).toBeGreaterThan(50);
      await slide(page, "gainMax", 2.5);
      await expect.poll(() => readoutLuma(page)).toBeGreaterThan(base + 10);
      await page.locator("#light-reset").click();
      await slide(page, "buildingSkyLight", 5);
      await expect.poll(() => readoutLuma(page)).toBeGreaterThan(base + 5);
      await page.locator("#light-reset").click();
      await slide(page, "exposureEv", -2.25);
      await expect.poll(() => readoutLuma(page)).toBeGreaterThan(base + 10);
      await slide(page, "gainMax", 2);
      // Sampled (400 ms, like the camera), so polled rather than read at once.
      await expect
        .poll(() => new URL(page.url()).searchParams.get("light"))
        .toBe("v1:gain=2,ev=-2.25");
      const tuned = await readoutLuma(page);
      await page.reload();
      await waitForRefresh(page);
      // The same view as before the reload: the tint boots on, and the
      // forests stay off (the reload keeps `forests=off`).
      await expect(page.locator("#forests")).not.toBeChecked();
      await setting(page, "#layer-tint", (c) => c.uncheck());
      await settledChroma(page);
      await setting(page, "#light-open", (c) => c.click());
      await expect(page.locator("#light-gainMax")).toHaveValue("2");
      // WHY: the sliders showing the values is not the claim; the VIEW must
      // boot in the tuned look, or the dialog would show tuned values over
      // the shipped look. The same brightness as before the reload: within 2,
      // which is ten times the drift between page loads (measured 0.2) and a
      // tenth of what the tuned look adds (about 20 at EV -2.25), so any
      // value from about 0.5 to 10 gives the same verdict.
      expect(Math.abs((await readoutLuma(page)) - tuned)).toBeLessThan(2);
      expect(tuned).toBeGreaterThan(base + 10);
      await expect(page.locator("#light-exposureEv")).toHaveValue("-2.25");
    });
  });
});

/*
 * The ambient occlusion's bounds, measured at its own view: the June noon
 * booted on the fixture's building cluster (`AO_VIEW`, its middle) and
 * zoomed in by one wheel turn of -1200, so walls, wall feet and the street
 * between the houses fill most of the frame. Drawn with the demo's display
 * exponent 1 (SwiftShader, 639 x 720, the forests off as the suite boots
 * them): 9.92 % of the pixels darkened by 3 or more (45632 of 460080),
 * largest drop 71 levels, the frame's mean luma 45.13 against 45.98 without
 * it (0.982), the lit surfaces 59.3 against 60.5 (0.980).
 *
 * WHY NOT THE BOOT VIEW: it is mostly open park, and since the old invented
 * woods left it the AO darkened only 1.16 % of it (frame 0.998, lit 0.978),
 * too little for a bound between "it draws" and "it draws too much".
 *
 * AO_DARKENED_SHARE_MIN says it does something: about a tenth of the
 * measured share, so only an AO that stopped drawing (or lost most of its
 * radius) fails it. The two ratios and the largest drop say it does not
 * darken too much: each bound sits at about one and a half times the
 * measured darkening (frame 1.8 % -> 2.8 %, lit 2.0 % -> 3.0 %, drop 71 ->
 * 105), so an AO about twice as strong fails all three. Measured with
 * the blend's darkening doubled: frame 0.963, lit 0.959, drop 130.
 */
const AO_VIEW = { lat: 50.9233, lng: 6.943, wheel: -1200 };
const AO_DARKENED_SHARE_MIN = 0.01;
const AO_FRAME_LUMA_RATIO_MIN = 0.972;
const AO_LIT_LUMA_RATIO_MIN = 0.97;
const AO_MAX_DROP_MAX = 105;

test.describe("the ambient occlusion", () => {
  const JUNE_NOON = `/?lat=${50.9231}&lng=${6.9445}&date=2026-06-21&time=12:00`;
  const readoutLuma = async (page) => {
    const text = (await page.locator("#light-readout").textContent()) ?? "";
    return Number(/Lit surfaces (\d+(?:\.\d+)?)/.exec(text)?.[1] ?? Number.NaN);
  };
  /** How frame `onKey` differs from frame `offKey`, per pixel. */
  const compare = (page, onKey, offKey) =>
    page.evaluate(
      ([a, b]) => {
        const on = window[a];
        const off = window[b];
        if (on.data.length !== off.data.length) {
          throw new Error("the frames differ in size");
        }
        const n = on.width * on.height;
        const luma = (d, i) =>
          0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
        let brightened = 0;
        let darkened = 0;
        let identical = true;
        let sumOn = 0;
        let sumOff = 0;
        let maxDrop = 0;
        for (let i = 0; i < on.data.length; i += 4) {
          let up = false;
          let down = 0;
          for (let c = 0; c < 3; c += 1) {
            const d = on.data[i + c] - off.data[i + c];
            if (d !== 0) identical = false;
            if (d > 0) up = true;
            if (-d > down) down = -d;
          }
          if (up) brightened += 1;
          if (down >= 3) darkened += 1;
          if (down > maxDrop) maxDrop = down;
          sumOn += luma(on.data, i);
          sumOff += luma(off.data, i);
        }
        return {
          n,
          identical,
          brightened,
          darkened,
          maxDrop,
          meanOn: sumOn / n,
          meanOff: sumOff / n,
        };
      },
      [onKey, offKey],
    );

  /**
   * Boots the June noon on the building cluster and zooms in (`AO_VIEW`),
   * then waits until the picture stands still. A wheel, never a click: a
   * click on the canvas picks.
   */
  const bootAoView = async (page) => {
    await stubNetwork(page);
    await page.goto(
      `/?lat=${AO_VIEW.lat}&lng=${AO_VIEW.lng}&date=2026-06-21&time=12:00`,
    );
    await waitForRefresh(page);
    const box = await page.locator("#scene canvas").boundingBox();
    if (box === null) throw new Error("no canvas box");
    await expectNoPanelOpen(page);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, AO_VIEW.wheel);
    let previous = "";
    await expect
      .poll(
        async () => {
          const now = await page.evaluate(() => {
            const el = document.querySelector("#scene canvas");
            return el instanceof HTMLCanvasElement ? el.toDataURL() : "";
          });
          const stable = now === previous;
          previous = now;
          return stable;
        },
        { timeout: 30000, intervals: [500] },
      )
      .toBe(true);
    await waitForRefresh(page);
  };
  /** Boots the June noon with the network stubbed, and waits for the scene. */
  const bootJuneNoon = async (page, extra = "") => {
    await stubNetwork(page);
    await page.goto(`${JUNE_NOON}${extra}`);
    await waitForRefresh(page);
  };
  /**
   * Sets the AO box with the light dialog open, then closes the dialog, and
   * returns the dialog's lit-surface reading taken with the box set.
   *
   * NO POINTER EVENTS: the frames compared must come from a scene nothing
   * touches between them (the view is set before, by `bootAoView`). Only the canvas picks now (`pick-gesture.ts`), but the
   * keyboard keeps these steps independent of that guard. The l key opens
   * the dialog, Escape closes it, and the box is changed as its change event.
   */
  const setAo = async (page, on) => {
    const dialog = page.locator("#light-dialog");
    if (await dialog.isHidden()) await page.locator("body").press("l");
    await expect(dialog).toBeVisible();
    await page.locator("#light-ao").evaluate((el, checked) => {
      if (el.checked === checked) return;
      el.checked = checked;
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }, on);
    await expect(page.locator("[data-ao]")).toHaveAttribute(
      "data-ao",
      on ? "on" : "off",
    );
    const lit = await readoutLuma(page);
    await page.locator("body").press("Escape");
    await expect(dialog).toBeHidden();
    return lit;
  };

  // EACH CHECK BOOTS ITS OWN JUNE NOON. They once shared one boot, which put
  // five checks and two boots inside one test's time budget; one check per
  // test keeps each well inside it, and a red names its check.

  // WHY THIS TEST MATTERS: the AO is on by default, so it changes the
  // picture every user sees. It may only DARKEN (a multiply that never
  // exceeds 1), its darkening must stay bounded so the approved light
  // survives it, and switching it off must give back the frame without it
  // exactly.
  //
  // NOT THE SKY: a view raised to show sky never stands still (the frame
  // changes every 300 ms with the AO on and off alike), so no pair of frames
  // can isolate the AO there. That it leaves the sky and the fogged distance
  // alone rests on its factor being exactly 1 past the fade end (the unit and
  // property tests of the framework module, and the fade-before-fog guard in
  // building-view-ambient-occlusion.test.ts).
  test("at the June noon the AO is on by default, only darkens, is bounded and switches off exactly", async ({
    page,
  }) => {
    await bootAoView(page);
    await expect(page.locator("[data-ao]")).toHaveAttribute("data-ao", "on");
    /** Sets the box and stores the settled frame under `key`. */
    const frameWith = async (on, key) => {
      const lit = await setAo(page, on);
      await settledFrame(page, key);
      return lit;
    };
    // On, off, on, off: the two pairs must agree exactly, which is what says
    // the scene stood still and every difference is the AO's.
    const litOn = await frameWith(true, "__aoOn");
    const litOff = await frameWith(false, "__aoOff");
    await frameWith(true, "__aoOnAgain");
    await frameWith(false, "__aoOffAgain");
    expect((await compare(page, "__aoOnAgain", "__aoOn")).identical).toBe(true);
    expect((await compare(page, "__aoOffAgain", "__aoOff")).identical).toBe(
      true,
    );

    const r = await compare(page, "__aoOn", "__aoOff");
    console.log(
      `ambient occlusion at the June noon: ${r.darkened} of ${r.n} pixels darkened by 3 or more, largest drop ${r.maxDrop}, ${r.brightened} brightened; mean luma ${r.meanOn.toFixed(2)} on, ${r.meanOff.toFixed(2)} off; lit surfaces ${litOn} on, ${litOff} off`,
    );
    expect(r.brightened, "pixels the AO brightened").toBe(0);
    expect(r.darkened / r.n).toBeGreaterThan(AO_DARKENED_SHARE_MIN);
    expect(r.meanOn / r.meanOff).toBeGreaterThan(AO_FRAME_LUMA_RATIO_MIN);
    expect(litOn / litOff).toBeGreaterThan(AO_LIT_LUMA_RATIO_MIN);
    expect(r.maxDrop, "the largest drop").toBeLessThan(AO_MAX_DROP_MAX);
  });

  // WHY THIS TEST MATTERS: the AO's normal/depth pass does not run the GPU
  // ground's displacement shader, so in that mode it would shade a flat
  // ground under raised terrain. The switch keeps the wish and the ground
  // mode decides what is drawn; this proves it in the running app, and that
  // going back to the boot's ground mode gives the CPU ground again.
  //
  // It ends by REPORTING (not gating) the heat grid's margin with the AO on
  // and off: the heat-ramp gates run with the AO off, so this line is where a
  // reader sees what the AO does to the one number the light is tuned by. It
  // rides here because this test ends in the boot's look (its ground mode,
  // the AO on), which is what the reading is about.
  test("at the June noon the AO stays off while the ground is displaced on the GPU and comes back after, and reports the heat grid's margin with it on and off", async ({
    page,
  }) => {
    await bootJuneNoon(page);
    await test.step("the AO yields to the GPU ground and comes back on the CPU ground", async () => {
      const view = page.locator("[data-ao]");
      await setAo(page, true);
      const bootMode = await page.locator("#ground-mode").inputValue();
      await setting(page, "#ground-mode", (c) => c.selectOption("gpu"));
      await expect(page.locator("#status")).toContainText(/ground gpu \d/);
      await expect(view).toHaveAttribute("data-ao", "off");
      await setting(page, "#ground-mode", (c) => c.selectOption("cpu"));
      await expect(page.locator("#status")).toContainText(/ground cpu \d/);
      await expect(view).toHaveAttribute("data-ao", "on");
      // The status line names the ground's strategy (cpu or gpu), not its
      // appearance, so the picker is what shows the boot mode is back.
      await setting(page, "#ground-mode", (c) => c.selectOption(bootMode));
      await expect(page.locator("#ground-mode")).toHaveValue(bootMode);
      await expect(page.locator("#status")).toContainText(/ground cpu \d/);
    });

    await test.step("reports the heat grid's margin with the AO on and off", async () => {
      const view = page.locator("[data-ao]");
      const dialog = page.locator("#light-dialog");
      await enableCellLayer(page);
      const heatMargin = async (on) => {
        if (await dialog.isHidden()) await page.locator("body").press("l");
        await page.locator("#light-ao").evaluate((el, checked) => {
          if (el.checked === checked) return;
          el.checked = checked;
          el.dispatchEvent(new Event("change", { bubbles: true }));
        }, on);
        await expect(view).toHaveAttribute("data-ao", on ? "on" : "off");
        // The check reads the heat grid only once it is built; a click that
        // lands before then reports without it, so the click is retried
        // (within the usual repaint budget) until the margin line appears.
        await expect(async () => {
          await page.locator("#light-check").click();
          await expect(page.locator("#light-readout")).toContainText(
            "Heat grid adds",
            { timeout: 2_000 },
          );
        }).toPass(REPAINT);
        const text = (await page.locator("#light-readout").textContent()) ?? "";
        return Number(/adds ([\d.-]+)/.exec(text)?.[1]);
      };
      const marginOn = await heatMargin(true);
      const marginOff = await heatMargin(false);
      console.log(
        `ambient occlusion and the heat grid: margin ${marginOn.toFixed(2)} with the AO on, ${marginOff.toFixed(2)} off`,
      );
    });
  });

  // WHY THIS TEST MATTERS: the tint is on by default, so the default picture
  // changed and the old gates measure it with the tint OFF. This is the gate
  // of the tint itself: the fixture is Cologne's Volksgarten, so a working
  // tint greens the frame; the heat grid must stay the loudest thing over a
  // tinted ground (the bound binds the `today` scheme); and switching it off
  // must give back the switched-off ground exactly, which is what the old
  // gates rely on.
  test("at the June noon the land-use tint greens the Volksgarten, keeps the heat grid the loudest, and off restores today's ground", async ({
    page,
  }) => {
    await bootJuneNoon(page);
    await test.step("the tint greens the park, off restores the ground, and the heat grid stays the loudest", async () => {
      await installFrameProbe(page);
      const tint = page.locator("#layer-tint");
      await expect(tint).toBeChecked();
      await page.locator("#layer-cells").uncheck();
      await expect(page.locator("#forests")).not.toBeChecked();

      await setting(page, "#layer-tint", (c) => c.uncheck());
      await stashStableFrame(page);
      const greenOff = await meanGreenExcess(page);
      await setting(page, "#layer-tint", (c) => c.check());
      await expect
        .poll(async () => (await diffFromStash(page, 24)).differing, REPAINT)
        .toBeGreaterThan(0);
      await settledChroma(page);
      const greenOn = await meanGreenExcess(page);
      console.log(
        `land-use tint: green excess off ${greenOff.toFixed(2)}, on ${greenOn.toFixed(2)}`,
      );
      expect(greenOn, "the park greens the frame").toBeGreaterThan(
        greenOff + TINT_GREEN_STEP,
      );

      // Off again: the switched-off picture, pixel for pixel within the probe's
      // threshold. The stash was taken with the tint APPLIED and switched off
      // (the desktop always builds one, so a never-tinted ground is not
      // reachable here); that switched off equals a never-tinted ground rests
      // on the unit tests of the shader's neutral (`three/ground-tint.test.ts`
      // in the library, "switches off to the neutral ground") and of the
      // material colour (`land-use-tint.test.ts`).
      await setting(page, "#layer-tint", (c) => c.uncheck());
      await expect
        .poll(async () => (await diffFromStash(page, 24)).differing, REPAINT)
        .toBe(0);

      // The heat grid over the tinted ground, by the bound of 5.
      await setting(page, "#layer-tint", (c) => c.check());
      const margin = await marginFor(page, "cpu-slope");
      console.log(`land-use tint: heat grid adds ${margin.toFixed(2)} chroma`);
      expect(margin, "heat grid over the tinted ground").toBeGreaterThan(5);
    });
  });

  // WHY THIS TEST MATTERS: the dropdown is the tool for rating the schemes
  // on the phone. It must repaint the city, say "Applying" until the mesh
  // built in the chosen colours is drawn (the echo, not the click), write
  // the choice into the link, and give back the first picture exactly when
  // its scheme is chosen again.
  test("at the June noon a scheme switch repaints the city, says Applying until the echo, and writes the link", async ({
    page,
  }) => {
    // `ring=off`: one cell to repaint, so no later cell changes the pixels.
    await bootJuneNoon(page, "&ring=off");
    await installFrameProbe(page);
    const select = page.locator("#colour-scheme");
    const status = page.locator("#colour-scheme-status");
    // CELLS OFF: this test compares the city's pixels exactly.
    await page.locator("#layer-cells").uncheck();
    await expect(select).toHaveValue("today");
    await page.evaluate(() => {
      const el = document.querySelector("#colour-scheme-status");
      const seen = [];
      window.__schemeStatus = seen;
      if (el === null) return;
      new MutationObserver(() => seen.push(el.textContent ?? "")).observe(el, {
        childList: true,
        characterData: true,
        subtree: true,
      });
    });
    await stashStableFrame(page);

    await setting(page, "#colour-scheme", (c) => c.selectOption("night"));
    await expect
      .poll(async () => (await diffFromStash(page, 24)).differing, REPAINT)
      .toBeGreaterThan(0);
    await expect(status).toHaveText("");
    await expect(select).toBeEnabled();
    expect(await page.evaluate(() => window.__schemeStatus)).toContain(
      "Applying Night...",
    );
    await expect(page).toHaveURL(/[?&]scheme=night(&|$)/);

    // Back to Today: named in the link, since it is not the app's default,
    // and the first picture again.
    await setting(page, "#colour-scheme", (c) => c.selectOption("today"));
    await expect(page).toHaveURL(/[?&]scheme=today(&|$)/);
    await expect
      .poll(async () => (await diffFromStash(page, 24)).differing, REPAINT)
      .toBe(0);
  });

  // WHY THIS TEST MATTERS: a link carrying `?scheme=` is how a chosen scheme
  // is shared, so it must boot in that scheme, not in the default.
  test("at the June noon a link naming a scheme boots in it", async ({
    page,
  }) => {
    await bootJuneNoon(page, "&scheme=night");
    await expect(page.locator("#colour-scheme")).toHaveValue("night");
  });
});

test.describe("the woods governor's frame readout (?perf=1)", () => {
  // WHY THIS TEST MATTERS: the readout is what the owner reads on his phone
  // to learn whether the forests cost frames, so it must appear for `perf=1`,
  // must show a measured frame time once frames are CHAINED (a drag's
  // damping), and must never appear without the knob: the default picture
  // and every pixel assertion stay as they were. On a desktop pointer the
  // governor is off, so the forests stay at rung 0. The "never without the
  // knob" half is asserted on the city-look test's boot, which has no knob.
  test("perf=1 shows the frame time after a drag, with the forests at rung 0 on a desktop", async ({
    page,
  }) => {
    await stubNetwork(page);
    await page.goto(`/?lat=${50.9231}&lng=${6.9445}&perf=1&treeform=trunk`);
    await waitForRefresh(page);
    const readout = page.getByTestId("perf-readout");
    await expect(readout).toBeVisible();
    await expect(readout).toContainText("forests rung 0 (off)");

    const box = await page.locator("#scene canvas").boundingBox();
    if (box === null) throw new Error("no canvas box");
    await expectNoPanelOpen(page);
    // At the left quarter, clear of a details panel over the right half.
    const x = box.x + box.width * 0.25;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(x - 5 * i, y - 3 * i);
    await page.mouse.up();

    await expect(readout).toHaveText(
      /^frame \d+\.\d ms · p95 \d+\.\d ms · /,
      REPAINT,
    );
    await expect(readout).toContainText("forests rung 0 (off)");
  });

  // WHY THIS TEST MATTERS: the exported perf log file is how a device's
  // measurement reaches someone else, so the button must exist with `perf=1`,
  // its download must use the dated JSON file name and carry every section and
  // a JSON block that parses, and it must not carry the place the link opened
  // at. Its absence without the knob is asserted on the city-look test's boot,
  // beside the readout's.
  test("perf=1 downloads a perf log with every section and no location", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      // The save picker is taken away so the download takes the <a download>
      // fallback that Playwright captures via waitForEvent("download").
      delete window.showSaveFilePicker;
    });
    await stubNetwork(page);
    await page.goto(`/?lat=${50.9231}&lng=${6.9445}&perf=1`);
    await waitForRefresh(page);
    const button = page.getByTestId("perf-log-export");
    await expect(button).toHaveText("Download perf log");
    const downloadPromise = page.waitForEvent("download");
    await button.click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(
      /^\d{4}-\d{2}-\d{2}-\d{4}-osmdemo-perf-log-[a-z0-9-]+\.json$/,
    );
    const filePath = await download.path();
    if (filePath === null) throw new Error("download has no local path");
    const report = (await readFile(filePath, "utf8")).replace(/\r\n/g, "\n");
    // Kept with the run, so a desktop sample of the log is at hand.
    await test.info().attach(download.suggestedFilename(), {
      body: report,
      contentType: "application/json",
    });
    for (const heading of [
      "== Summary ==",
      "== Readout ==",
      "== forests ==",
      "== ground ==",
      "== load ==",
      "== workerTimes ==",
      "== Bursts ==",
      "== Sun steps ==",
      "== Device ==",
      "== Settings ==",
      "== JSON ==",
    ]) {
      expect(report).toContain(heading);
    }
    expect(report).toContain(
      "query woodsauto=(unset) treeform=(unset) perf=1 forestdensity=(unset) forestnear=(unset)",
    );
    expect(report).not.toContain("50.9231");
    expect(report).not.toContain("6.9445");
    const json = JSON.parse(
      report.split("\n== JSON ==\n")[1]?.split("\n")[0] ?? "",
    );
    expect(json.format).toBe("osmdemo-perf-log/3");
    // The ground the frames were drawn with: the suite's pinned mode (cpu-slope).
    expect(json.sections.ground.displacement).toBe("cpu");
    expect(json.sections.ground.appearance).toBe("slope");
    // The boot's own mode is not a switch: no frame ran another ground.
    expect(json.sections.ground.changes).toEqual([]);
    // The AO is on by default on the CPU ground, and the desktop browser's
    // fine pointer keeps the default cap: the log names both.
    expect(json.sections.ground.ao).toBe("on");
    expect(json.sections.ground.pixelRatioCap).toEqual({
      cap: 2,
      source: "default",
    });
    expect(report).toContain("ao on");
    // The suite boots the forests off: the block says so, with no tiles.
    expect(json.sections.forests.on).toBe(false);
    expect(json.sections.forests.state).toBe("off");
    // The load section is there with `perf=1` alone: the ring is on and
    // the centre's first draw has a time on the frames' clock.
    expect(json.sections.load.ring).toBe(true);
    expect(typeof json.sections.load.centreDrawnAtMs).toBe("number");
    // The worker's own times came over with the replies: the heights the
    // first cell waited for, that cell, and the paint.
    const { terrain, cells, paintMs } = json.sections.workerTimes;
    expect(terrain.sampleMs).toBeGreaterThan(0);
    expect(cells.ms.length).toBeGreaterThan(0);
    expect(Math.min(...cells.ms)).toBeGreaterThan(0);
    expect(paintMs).toBeGreaterThan(0);
    expect(json.now.mode).toBe("off");
    expect(json.device.devicePixelRatio).toBeGreaterThan(0);
    // Each burst carries what its first frame drew, read from the renderer.
    expect(
      json.timeline.bursts.some((burst) => burst.drawCost?.calls > 0),
    ).toBe(true);
  });

  // WHY THIS TEST MATTERS: the log's `ao` line is the state at export, while
  // its frames span the session. A sample where the light dialog's box
  // switched the AO off half way must list that switch with its time, or
  // every earlier frame reads as drawn without the pass; the boot's own
  // setting is not a switch (the test above).
  test("perf=1 lists a switch of the light dialog's ao box with its time", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      delete window.showSaveFilePicker;
    });
    await stubNetwork(page);
    await page.goto(`/?lat=${50.9231}&lng=${6.9445}&perf=1`);
    await waitForRefresh(page);
    await expect(page.locator("[data-ao]")).toHaveAttribute("data-ao", "on");
    const dialog = page.locator("#light-dialog");
    await page.locator("body").press("l");
    await expect(dialog).toBeVisible();
    await page.locator("#light-ao").evaluate((el) => {
      el.checked = false;
      el.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await expect(page.locator("[data-ao]")).toHaveAttribute("data-ao", "off");
    await page.locator("body").press("Escape");
    await expect(dialog).toBeHidden();

    const downloadPromise = page.waitForEvent("download");
    await page.getByTestId("perf-log-export").click();
    const download = await downloadPromise;
    const filePath = await download.path();
    if (filePath === null) throw new Error("download has no local path");
    const report = (await readFile(filePath, "utf8")).replace(/\r\n/g, "\n");
    const json = JSON.parse(
      report.split("\n== JSON ==\n")[1]?.split("\n")[0] ?? "",
    );
    expect(json.sections.ground.ao).toBe("off");
    expect(json.sections.ground.changes).toEqual([
      expect.objectContaining({
        displacement: "cpu",
        appearance: "slope",
        ao: "off",
      }),
    ]);
    expect(report).toMatch(
      /at \d+ ms: displacement cpu · appearance slope · ao off/,
    );
  });

  /**
   * Records each `data-orbit` value as the page sets it, with what the page
   * showed at that moment: the forests' state and tiles, and the status
   * line (it reads "N cells" once the first city build has landed).
   */
  async function recordOrbitStates(page) {
    await page.addInitScript(() => {
      const seen = [];
      window.__orbitStates = seen;
      new MutationObserver((records) => {
        for (const record of records) {
          const el = record.target;
          const orbit = el.dataset.orbit;
          if (orbit === undefined || seen.at(-1)?.orbit === orbit) continue;
          seen.push({
            orbit,
            forests: el.dataset.forests,
            tiles: Number(el.dataset.forestTiles ?? "0"),
            status: document.querySelector("#status")?.textContent ?? "",
          });
        }
      }).observe(document, {
        subtree: true,
        attributes: true,
        attributeFilter: ["data-orbit"],
      });
    });
  }
  const orbitStates = (page) => page.evaluate(() => window.__orbitStates);

  // WHY THIS TEST MATTERS: a phone measurement by link alone must hold frame
  // times, and an untouched page chains no frames, so its log's intervals
  // were empty. `orbit=5` turns the camera hands off and the log must then
  // carry timed intervals and say how long the orbit ran. The view keys must
  // also take effect: `cyaw=0&cpitch=45` opens looking north at 45 degrees
  // (the boot view is 315 at 29.1), the orbit ends on that same view, and no
  // writer drops the keys from the link.
  test("orbit=5 with a pinned heading and tilt fills the perf log's intervals hands off", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      delete window.showSaveFilePicker;
    });
    await stubNetwork(page);
    await recordOrbitStates(page);
    await page.goto(
      `/?lat=${50.9231}&lng=${6.9445}&perf=1&cyaw=0&cpitch=45&orbit=5`,
    );
    await waitForRefresh(page);
    const scene = page.locator("#scene");
    await expect(scene).toHaveAttribute("data-orbit", "done", {
      timeout: 30_000,
    });
    await expect(scene).toHaveAttribute("data-camera-angles", "0.0 45.0");
    // With the forests off (the suite's default) nothing else holds the
    // orbit: it must still wait for the first city build, or its frames
    // time the boot's load instead of the drawing.
    const states = await orbitStates(page);
    expect(states.map((state) => state.orbit)).toEqual([
      "waiting",
      "running",
      "done",
    ]);
    expect(states[1].status).toMatch(/\d+ cells/);
    const query = new URL(page.url()).searchParams;
    expect(query.get("cyaw")).toBe("0");
    expect(query.get("cpitch")).toBe("45");
    expect(query.get("orbit")).toBe("5");

    const downloadPromise = page.waitForEvent("download");
    await page.getByTestId("perf-log-export").click();
    const download = await downloadPromise;
    const filePath = await download.path();
    if (filePath === null) throw new Error("download has no local path");
    const report = (await readFile(filePath, "utf8")).replace(/\r\n/g, "\n");
    expect(report).toContain("orbit=5");
    expect(report).not.toContain("cyaw");
    expect(report).not.toContain("cpitch");
    const json = JSON.parse(
      report.split("\n== JSON ==\n")[1]?.split("\n")[0] ?? "",
    );
    // Not a count: the suite's software renderer draws a frame in close to a
    // second, so five seconds hold a handful; any is what the page lacked.
    expect(json.timeline.intervals.length).toBeGreaterThan(0);
  });

  // WHY THIS TEST MATTERS: a phone check must time the first switch to the
  // painted ground (its shader compile) without a touch, and a touch stops
  // the orbit; `groundswitch=3` switches it three seconds into the turn, so
  // the switch must reach the material while the orbit runs, and the perf
  // log must name the knob, the turn's window and the switch inside it.
  test("groundswitch=3 switches the ground to painted while the orbit runs, and the log marks it", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      delete window.showSaveFilePicker;
      const seen = [];
      window.__groundPrograms = seen;
      new MutationObserver((records) => {
        for (const record of records) {
          const el = record.target;
          const program = el.dataset.groundProgram;
          if (program === undefined || seen.at(-1)?.program === program) {
            continue;
          }
          seen.push({ program, orbit: el.dataset.orbit });
        }
      }).observe(document, {
        subtree: true,
        attributes: true,
        attributeFilter: ["data-ground-program"],
      });
    });
    await stubNetwork(page);
    await page.goto(
      `/?lat=${50.9231}&lng=${6.9445}&perf=1&ground=cpu-slope&orbit=10&groundswitch=3`,
    );
    await waitForRefresh(page);
    const scene = page.locator("#scene");
    await expect(scene).toHaveAttribute("data-orbit", "done", {
      timeout: 60_000,
    });
    const programs = await page.evaluate(() => window.__groundPrograms);
    const painted = programs.filter((p) => p.program.startsWith("painted"));
    expect(painted).toHaveLength(1);
    expect(painted[0].orbit).toBe("running");
    // The boot's mode was drawn before the switch, not skipped.
    expect(programs.some((p) => p.program.startsWith("slope"))).toBe(true);
    // Read-only: the link keeps the knob and the boot mode.
    const query = new URL(page.url()).searchParams;
    expect(query.get("groundswitch")).toBe("3");
    expect(query.get("ground")).toBe("cpu-slope");

    const downloadPromise = page.waitForEvent("download");
    await page.getByTestId("perf-log-export").click();
    const download = await downloadPromise;
    const filePath = await download.path();
    if (filePath === null) throw new Error("download has no local path");
    const report = (await readFile(filePath, "utf8")).replace(/\r\n/g, "\n");
    expect(report).toContain("groundswitch=3");
    const json = JSON.parse(
      report.split("\n== JSON ==\n")[1]?.split("\n")[0] ?? "",
    );
    const orbit = json.sections.orbit;
    expect(orbit.seconds).toBe(10);
    expect(orbit.end).toBe("done");
    expect(orbit.cueAtMs).toBeGreaterThanOrEqual(orbit.startedAtMs + 3_000);
    expect(orbit.cueAtMs).toBeLessThan(orbit.endedAtMs);
    // The ground section lists the switch inside the turn's window.
    const changes = json.sections.ground.changes;
    expect(changes).toHaveLength(1);
    expect(changes[0].appearance).toBe("painted");
    expect(changes[0].atMs).toBeGreaterThanOrEqual(orbit.startedAtMs);
    expect(changes[0].atMs).toBeLessThan(orbit.endedAtMs);
  });

  // WHY THIS TEST MATTERS: with the forests on, the orbit must start only
  // once the city is built and forest tiles are drawn, or a phone sample
  // times the tiles arriving rather than the drawing; the forest layer's
  // state changes are what release it, so a page that stopped passing them
  // on would leave the orbit waiting for good. And a drag must stop the
  // orbit at once: a turn that kept going under the user's finger would
  // fight them.
  test("orbit waits for the city and drawn forests, and a drag stops it", async ({
    page,
  }) => {
    await stubNetwork(page);
    await recordOrbitStates(page);
    await page.goto(`${AT_FIXTURE}&perf=1&forests=on&orbit=60`);
    const scene = page.locator("#scene");
    await expect(scene).toHaveAttribute("data-orbit", "running", {
      timeout: 60_000,
    });
    const [waiting, running] = await orbitStates(page);
    expect(waiting.orbit).toBe("waiting");
    expect(running.orbit).toBe("running");
    expect(running.status).toMatch(/\d+ cells/);
    expect(running.forests).toBe("ready");
    expect(running.tiles).toBeGreaterThan(0);

    const box = await page.locator("#scene canvas").boundingBox();
    if (box === null) throw new Error("no canvas box");
    await expectNoPanelOpen(page);
    const x = box.x + box.width * 0.25;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + box.width * 0.2, y, { steps: 2 });
    await page.mouse.up();
    await expect(scene).toHaveAttribute("data-orbit", "stopped");
  });
});
