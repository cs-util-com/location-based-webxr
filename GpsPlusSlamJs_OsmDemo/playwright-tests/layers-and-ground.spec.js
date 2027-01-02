// @ts-check
/**
 * The layer switches and the ground modes — what each one adds to or removes
 * from the two views.
 *
 * Split out of the single 4 486-line `osm-demo.spec.js` so the suite's shape
 * and its growth are visible; `fixtures.js` carries the shared setup and the
 * reasoning for why the whole suite is offline.
 */

import { test, expect } from "./e2e-test.js";

import {
  AT_FIXTURE,
  APP_LOOK_TOKEN,
  SUITE_GROUND,
  SUITE_SCHEME,
  SUITE_WITHOUT,
  SUN_PIN_DATE,
  appSearch,
  countNonSkyPixels,
  enableCellLayer,
  recordProgramLinks,
  stubNetwork,
  waitForRefresh,
  waitForRing,
  walkByMapClick,
  withPinnedSunDate,
  REPAINT,
  expectNoPanelOpen,
  setting,
} from "./fixtures.js";

/**
 * Mean CIE L* and C* of the 3D view's near ground: the canvas rows from 55 %
 * to 95 % of its height, the band the painted look was measured in.
 *
 * @param {import("@playwright/test").Page} page
 */
const nearBand = (page) =>
  page.evaluate(() => {
    const el = document.querySelector("#scene canvas");
    if (!(el instanceof HTMLCanvasElement)) throw new Error("no 3D canvas");
    const probe = document.createElement("canvas");
    probe.width = el.width;
    probe.height = el.height;
    const ctx = probe.getContext("2d");
    if (ctx === null) throw new Error("no 2D context");
    ctx.drawImage(el, 0, 0);
    const top = Math.floor(0.55 * el.height);
    const rows = Math.floor(0.95 * el.height) - top;
    const { data } = ctx.getImageData(0, top, el.width, rows);
    const linear = (/** @type {number} */ c) =>
      c <= 0.04045 * 255 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4;
    const f = (/** @type {number} */ v) =>
      v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116;
    let l = 0;
    let c = 0;
    for (let i = 0; i < data.length; i += 4) {
      const r = linear(data[i] ?? 0);
      const g = linear(data[i + 1] ?? 0);
      const b = linear(data[i + 2] ?? 0);
      const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
      const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
      const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
      l += 116 * y - 16;
      c += Math.hypot(500 * (x - y), 200 * (y - z));
    }
    const n = data.length / 4;
    return { l: l / n, c: c / n };
  });

test.describe("the layer toggles", () => {
  // ONE BOOT for the switches, the underground layer, the ground picker and the
  // scene frame. The walks come late because a move cannot be undone, and the
  // picker's default is read before anything changes the mode.
  test("switch geometry, draw plates, clear the grid, show the underground, hold one frame across a walk, and 'No ground' stays empty sky", async ({
    page,
  }) => {
    const counts = await stubNetwork(page);
    const programLinks = await recordProgramLinks(page);
    await page.goto(AT_FIXTURE);
    await waitForRefresh(page);

    await test.step("switch geometry off and on without refetching", async () => {
      // WHY THIS TEST MATTERS (W10, DEC-R2-10/12). The registry's whole purpose is
      // that a later AR mode can ask for buildings + POI markers and skip ground
      // plates. That is only true if a switch actually changes what is BUILT — and
      // the cheap mistake is to gate the drawing while still doing all the work, or
      // to trigger a refetch for a presentation-only change.
      //
      // Asserted through the status line's own counters rather than pixels: they are
      // reported from what was drawn, so they cannot agree with a wrong picture.
      //
      // Generated from ALL_LAYERS, so a new builder cannot arrive without a switch.
      //
      // The number is DUPLICATED here rather than derived, because this file is
      // plain JS running in node and `layers.ts` is TypeScript served by vite —
      // there is no import that reaches it. The duplication is tolerable precisely
      // because it fails loudly and immediately: adding `terrainDebug` turned this
      // red on the very next gate run, and REMOVING it (W6, DEC-R5-4) turned it red
      // again — which is the whole value of asserting a count. `layers.test.ts`
      // pins the actual list.
      // `[data-layer]` RATHER THAN EVERY CHECKBOX IN THE CONTAINER. W15 grouped
      // the switches and put the perf toggle inside the diagnostics group, and it
      // is deliberately NOT a layer — so the loose selector started counting 9 and
      // this assertion failed for a reason that had nothing to do with the layers.
      // The attribute is what "is a layer switch" actually means.
      // The whole page, not `#layers`: the cells switch lives in the command
      // bar, beside the category it colours by.
      await expect(
        page.locator("input[type=checkbox][data-layer]"),
      ).toHaveCount(10);

      // SEVEN OF TEN START ON (the land-use `tint`, on,
      // with the colour schemes; `furniture`, on, with the street furniture;
      // the old `woods` layer left when the forests got their own switch).
      // Every layer was on once; plates and cells went back off after a session saw the
      // demo with the terrain relief carrying the ground; the underground
      // diagnostic joined them off by default. Both halves are asserted, because
      // an accidental flip in either direction matters and "at least one is on"
      // would catch neither.
      //
      // The height ramp is not here at all: it is an appearance of the ground
      // mode rather than a layer (DEC-R5-4).
      await expect(page.locator("#layer-terrainDebug")).toHaveCount(0);
      await expect(page.locator("#layer-cells")).not.toBeChecked();
      await expect(page.locator("#layer-plates")).not.toBeChecked();
      await expect(page.locator("#layer-underground")).not.toBeChecked();
      await expect(page.locator("#layer-buildings")).toBeChecked();
      await expect(page.locator("#layer-trees")).toBeChecked();
      // The forests are a switch of their own, not a layer: the suite boots
      // them off (`forests=off`, the fixture's default), and the read-only
      // override must reach the switch. Its default, on, is held by "the
      // forests switch" below.
      await expect(page.locator("#forests")).not.toBeChecked();
      await expect(page.locator("#layer-furniture")).toBeChecked();
      await expect(page.locator("#layer-tint")).toBeChecked();
      await expect(page.locator("#layer-areas")).toBeChecked();
      await expect(page.locator("#layer-poi")).toBeChecked();
      // W9 turned every layer on by default, so a test about switching a layer ON
      // has to switch it OFF first. Asserting the "off" state is still worth doing
      // — it is what proves the toggle works in both directions rather than only
      // in the one the test happens to exercise.
      await expect(page.locator("#layer-roads")).toBeChecked();
      await setting(page, "#layer-roads", (c) => c.uncheck());
      await expect(page.locator("#layer-roads")).not.toBeChecked();

      const status = page.locator("#status");
      await expect(status).toContainText(/\d+ volumes/);
      const before = counts.overpassQuery;

      await setting(page, "#layer-buildings", (c) => c.uncheck());

      // The counters must drop to zero volumes: the layer is genuinely not built,
      // not merely hidden.
      await expect(status).not.toContainText(/[1-9]\d* volumes/);
      // NO NETWORK REFETCH. Layers are presentation, so no Overpass query is
      // issued -- and that stays true even for `cells`, which since round 10
      // stage B DOES trigger a refresh when switched on. That refresh re-scores
      // from tiles the worker already holds, so the query count is untouched.
      //
      // The distinction is worth the words: "layers never refetch" was true when
      // this was written and is now true only of the NETWORK. Raised by this
      // comment surviving a change that falsified half of it.
      expect(counts.overpassQuery).toBe(before);

      // And the cells are independent — switching buildings off must not disturb
      // them. Cells start OFF since DEC-R7b-6, so this switches them on first:
      // the claim is that the two layers do not interfere, which needs both to
      // be observable rather than both to start in any particular state.
      await page.locator("#layer-cells").check();
      // THE REFRESH THE SWITCH STARTED FINISHES FIRST: switching the cells on
      // re-scores, and the grid is drawn once that pass has widened to its last
      // ring and the switch is usable again. Asserting before then raced it.
      await waitForRefresh(page);
      await expect(page.locator("#layer-cells")).toBeEnabled();
      await expect(
        page.locator("#map path.affordance-cell").first(),
      ).toBeVisible();
      await page.locator("#layer-cells").uncheck();

      await setting(page, "#layer-buildings", (c) => c.check());
      await expect(status).toContainText(/[1-9]\d* volumes/);
      expect(counts.overpassQuery).toBe(before);

      // Roads back on, so the next step starts from the boot state this one did.
      await setting(page, "#layer-roads", (c) => c.check());
      await expect(page.locator("#layer-roads")).toBeChecked();
    });

    await test.step("draws the street furniture by default and removes it when switched off", async () => {
      // WHY THIS TEST MATTERS: the street furniture is on by default, behind a
      // switch. The park fixture
      // maps two street lamps, so the default build places them and the
      // status line counts them; the switch filters at draw time, so off
      // drops the count without a refetch, and on brings it back.
      const status = page.locator("#status");
      await expect(status).toContainText(/[1-9]\d* furniture/);
      const before = counts.overpassQuery;
      await setting(page, "#layer-furniture", (c) => c.uncheck());
      await expect(status).not.toContainText(/\d+ furniture/);
      await expect(status).toContainText(/[1-9]\d* volumes/);
      await setting(page, "#layer-furniture", (c) => c.check());
      await expect(status).toContainText(/[1-9]\d* furniture/);
      expect(counts.overpassQuery).toBe(before);
    });

    await test.step("draws ground plates when the layer is switched on", async () => {
      // WHY THIS TEST MATTERS (W11). The feedback asked for ground areas as real
      // geometry — "flache Platten quasi im 3D-Raum" — and the registry only earns
      // its keep if a NEW builder is reachable through it without touching the ones
      // already there. So this asserts the default is OFF (the shipped picture must
      // stay reproducible) and that switching it on changes what is DRAWN.
      //
      // This test previously asserted only that plates were BUILT and counted, with a
      // long note recording that the pixels never changed and I could not find why.
      // The cause was the shader outage: plates are `MeshStandardMaterial`, so they
      // were compiled-out along with the buildings, the trees and the ground plane.
      // Every experiment I ran — lifting them 100 m, colouring them bright red — was
      // testing geometry that the renderer was silently refusing to draw.
      //
      // PLATES START OFF since DEC-R7b-6, which is what this step wanted all
      // along: it used to have to switch them off first because W9 turned every
      // layer on, and the round-8 default now provides that starting state
      // directly. The "off" assertion is kept — it is what proves the toggle
      // works in both directions rather than only in the one exercised below.
      await expect(page.locator("#layer-plates")).not.toBeChecked();
      await expect(page.locator("#status")).not.toContainText(/ground areas/);

      const shot = () =>
        page.evaluate(() => {
          const el = document.querySelector("#scene canvas");
          return el instanceof HTMLCanvasElement ? el.toDataURL() : "";
        });

      // Wait for the scene to settle, or the startup terrain frame is what gets
      // compared rather than the layer change (the same trap as R2-3's test).
      let previous = await shot();
      await expect
        .poll(async () => {
          const current = await shot();
          const stable = current === previous;
          previous = current;
          return stable;
        }, REPAINT)
        .toBe(true);
      const before = previous;

      await setting(page, "#layer-plates", (c) => c.check());
      await expect(page.locator("#layer-plates")).toBeChecked();

      // The fixture is Cologne Volksgarten: 3 `amenity=parking` areas, landuse, a
      // park, a garden and playgrounds. Both halves are asserted — that the geometry
      // was built, and that it reached the screen.
      // `\d`, not a bare `d`: the missing backslash made this match a literal "d",
      // so it could not match a two-digit count — and this fixture builds 11 plates.
      await expect(page.locator("#status")).toContainText(
        /[1-9]\d* ground areas/,
      );
      await expect.poll(shot, REPAINT).not.toBe(before);
    });

    await test.step("switching the cells layer off clears the grid in BOTH views", async () => {
      // The registry has to reach every view, or one of them keeps drawing a layer
      // the store says is off — the cross-view disagreement the store exists to
      // prevent, reintroduced by the mechanism meant to prevent it.
      // ON FIRST, since DEC-R7b-6 starts them off. The claim is that switching
      // the layer off clears BOTH views, which needs a visible "before".
      await page.locator("#layer-cells").check();
      await expect(
        page.locator("#map path.affordance-cell").first(),
      ).toBeVisible();

      await page.locator("#layer-cells").uncheck();

      await expect(page.locator("#map path.affordance-cell")).toHaveCount(0);
      // The 3D grid is inside a canvas, so it is asserted through the click it would
      // otherwise answer: with no grid there is nothing to pick.
      //
      // AREAS OFF TOO, since round 8 (DEC-R7b-3a). Region slabs became clickable,
      // and a slab lies directly under the grid — so with only the cells hidden
      // this click now selects the REGION and the panel legitimately opens. That
      // is the feature working, not the grid failing to clear, and leaving the
      // assertion as it stood would have made a working feature look like a
      // regression in an unrelated test.
      await setting(page, "#layer-areas", (c) => c.uncheck());
      await expectNoPanelOpen(page);
      const canvas = page.locator("#scene canvas");
      const box = await canvas.boundingBox();
      if (box === null) throw new Error("no canvas box");
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await expect(page.locator("#details")).toBeHidden();

      // Back to the boot state, so the steps below start from what a user has.
      await setting(page, "#layer-areas", (c) => c.check());
      await setting(page, "#layer-plates", (c) => c.uncheck());
    });

    await test.step("the underground layer draws the excluded features in both views, and nothing when off", async () => {
      // The layer exists so a human can judge WHICH features `isBelowSurface`
      // removes: 13.3 % of corpus features leave the scores and the mesh with
      // nothing said, the corpus test bounds the share, and only an eye on real
      // ground catches the mirror bug, where too eager a predicate deletes real
      // walkable ground and nothing looks broken because there is simply less map.
      //
      // BOTH VIEWS, because they answer different questions: the map says WHERE
      // the excluded ground is, the 3D view says what SHAPE it was. The cells
      // layer has already taught, twice, that a layer can be registered, wired
      // and still draw nothing.
      const drawn = page.locator("#map path.underground-feature");

      // OFF FIRST, and this is the direction that actually broke before: a layer
      // whose data arrives regardless draws itself before anyone asks.
      await expect(page.locator("#layer-underground")).not.toBeChecked();
      await expect(drawn).toHaveCount(0);

      // The count is reported even with the layer off — that is the point of it.
      await expect(page.locator("#status")).toContainText(/\d+ underground/);

      // THE FULL DATA URL, not its length. A base64 PNG length is a coarse hash
      // — a scene that gained a few thin lines can encode to the same byte count
      // — so comparing lengths is the one assertion here that could stop biting
      // without failing. Every other canvas comparison in this file (584, 1410,
      // 2214, 2907, 3028, 3293, 3353) compares the whole string.
      const sceneBefore = await page.evaluate(() => {
        const el = document.querySelector("#scene canvas");
        return el instanceof HTMLCanvasElement ? el.toDataURL() : "";
      });

      await setting(page, "#layer-underground", (c) => c.check());

      // 2D: the outlines appear. Present rather than visible, because an excluded
      // feature can sit outside the viewport exactly as a geo-event can.
      await expect(drawn).not.toHaveCount(0, { timeout: 30000 });

      // 3D: the picture changes. Asserted as a CHANGE rather than a colour,
      // because what matters is that the scene incorporated the layer at all —
      // and the fixture's ground decides where the lines land.
      await expect
        .poll(
          () =>
            page.evaluate(() => {
              const el = document.querySelector("#scene canvas");
              return el instanceof HTMLCanvasElement ? el.toDataURL() : "";
            }),
          { timeout: 30000 },
        )
        .not.toBe(sceneBefore);

      // AND BACK OFF, which is the half a redraw-only implementation passes and a
      // draw-once one fails.
      await setting(page, "#layer-underground", (c) => c.uncheck());
      await expect(drawn).toHaveCount(0, { timeout: 30000 });
    });

    await test.step("keeps ONE frame across a walk while the ground follows the user", async () => {
      // WHY THIS TEST MATTERS, AND WHY IT IS NOT A SCREENSHOT DIFF. "The scene
      // does not jump" needs a machine-readable definition. A canvas comparison
      // cannot supply one here: the user has moved, so the picture MUST change,
      // and an identical-pixels assertion would only pass for a scene that had
      // stopped drawing. What must not change is the FRAME those pixels are
      // expressed in — every published vertex is relative to it, so if it holds
      // across a step then nothing moved underneath the user.
      //
      // The counterweight is in the same assertion: the sampled ground window has
      // to FOLLOW the user, or the frame standing still is bought by the terrain
      // ceasing to cover where they are standing — at which point
      // `surfaceHeight`'s per-axis clamp extrudes the edge profile outward as
      // stripes that look like terrain and are not (finding R2-9).
      //
      // This is the regression the whole of round 5 exists for, and the one the
      // unit tests can only assert a piece of each: the frame is decided in
      // `scene-anchor.ts`, sampled in `terrain-window.ts`, threaded through
      // `heightfield.ts` and drawn by `building-view.ts`. Only the running app
      // proves the four agree.
      const scene = page.locator("#scene");
      const frameOrigin = () => scene.getAttribute("data-frame-origin");
      const groundCentre = () => scene.getAttribute("data-ground-centre");

      await expect.poll(groundCentre, REPAINT).not.toBe(null);
      const originAtStart = await frameOrigin();
      const centreAtStart = await groundCentre();
      expect(originAtStart).not.toBeNull();
      // The scene opens anchored where the user is, so the window starts on top
      // of the frame origin. Without this the "it moved" assertion below could be
      // satisfied by a window that was never there in the first place.
      expect(centreAtStart).toBe("0,0");

      // A MAP CLICK, which is how this demo simulates a walk — well inside the
      // 5 km re-anchor threshold, so it is travel rather than a discontinuity.
      // Near the corner of the map so the move is a few hundred metres, which is
      // far more than a rounding difference and far less than the threshold.
      //
      // THROUGH THE HELPER, because a bare click here is not reliably a walk:
      // region polygons stop propagation, and which geography sits under a fixed
      // pixel moves with the map's size. The helper picks a spot that is provably
      // outside every region at run time. See `walkByMapClick`.
      await walkByMapClick(page);
      await waitForRefresh(page);
      await expect.poll(groundCentre, REPAINT).not.toBe(centreAtStart);

      // THE FRAME IS UNCHANGED. Not "close to": the anchor is a held value, so any
      // difference at all means something re-derived it from the position.
      expect(await frameOrigin()).toBe(originAtStart);

      // AND THE GROUND MOVED WITH THE USER. Parsed rather than merely compared,
      // so a window that jumped to some unrelated place would not pass for one
      // that followed a click a few hundred metres away.
      const moved = (await groundCentre()) ?? "";
      const [dx, dy] = moved.split(",").map(Number);
      expect(Number.isFinite(dx) && Number.isFinite(dy)).toBe(true);
      expect(Math.hypot(dx ?? 0, dy ?? 0)).toBeGreaterThan(20);
      expect(Math.hypot(dx ?? 0, dy ?? 0)).toBeLessThan(5000);
    });

    /** The canvas as a string; a full data URL, never its length. */
    const shot = () =>
      page.evaluate(() => {
        const el = document.querySelector("#scene canvas");
        return el instanceof HTMLCanvasElement ? el.toDataURL() : "";
      });

    await test.step("the painted mode can be chosen and left again", async () => {
      // WHY THIS STEP MATTERS. The switch must reach the material
      // (`data-ground-program`), the picture must change, no shader may
      // compile with an error, and the way back must restore the faceted
      // analysis look.
      /** @type {string[]} */
      const errors = [];
      /** @param {import("@playwright/test").ConsoleMessage} message */
      const onConsole = (message) => {
        if (message.type() === "error") errors.push(message.text());
      };
      page.on("console", onConsole);
      const scene = page.locator("#scene");
      await expect(scene).toHaveAttribute(
        "data-ground-program",
        "slope flat=true",
      );
      const sloped = await shot();
      await setting(page, "#ground-mode", (c) => c.selectOption("cpu-painted"));
      await expect(page.locator("#ground-mode")).toHaveValue("cpu-painted");
      await expect(scene).toHaveAttribute(
        "data-ground-program",
        "painted flat=false",
      );
      await expect.poll(shot, REPAINT).not.toBe(sloped);
      await setting(page, "#ground-mode", (c) => c.selectOption("cpu-slope"));
      await expect(page.locator("#ground-mode")).toHaveValue("cpu-slope");
      await expect(scene).toHaveAttribute(
        "data-ground-program",
        "slope flat=true",
      );
      page.off("console", onConsole);
      expect(errors).toEqual([]);
    });

    await test.step("'No ground' changes the picture and leaves the buildings", async () => {
      // WHY THIS STEP MATTERS. `No ground` is a way to look at the OSM ground
      // areas without the terrain over them, and it fails silently: a mode
      // switch that cleared the whole scene would look like a blanking bug, and
      // a mode that did nothing would look like a decorative picker.
      const picker = page.locator("#ground-mode");
      await expect(picker).toHaveValue("cpu-slope");
      const withGround = await shot();
      await setting(page, "#ground-mode", (c) => c.selectOption("none"));
      await expect.poll(shot, REPAINT).not.toBe(withGround);
      await expect(page.locator("#status")).toContainText(/ground none/);
      await expect(page.locator("#status")).toContainText(/\d+ volumes/);
    });

    // "No ground" must MEAN no ground, including after the user moves. Reported
    // with the camera under the scene as "there was still some additional ground
    // layer rendered"; measured from below with every layer off, only the sky
    // remains, and what is visible underneath is the DoubleSide affordance grid.
    // These steps pin the half that could regress silently.
    // THE SKY STEP RUNS FIRST, and the order is the fusion's own rule rather
    // than taste: it is fully reversible (every switch it turns off comes back
    // on, and it touches no other), while the step below MOVES THE USER, which
    // reloads the terrain and cannot be undone. An irreversible step goes last
    // or it hands every later step a world it did not ask for.
    const LAYERS = [
      "cells",
      "areas",
      "buildings",
      "trees",
      // The street furniture, on by default.
      "furniture",
      "plates",
      "roads",
      "poi",
    ];

    await test.step("leaves nothing but sky when every layer is off too", async () => {
      // The claim the report was really about: "no ground" plus "no layers" is an
      // empty scene. Asserted as an absence of NEUTRAL pixels — the sky gradient is
      // strongly blue-dominant, while the ground plane (0x3a4356), the buildings
      // (0xc8ccd8) and the plates (0x4a5468) are all near-neutral greys. A grey
      // pixel here is a surface that should not be drawn.
      // Only the switches that are on go off, and only those come back on
      // below: the cells and the plates are off by now, and switching them on
      // would cost a re-scoring refresh no later step asks for.
      /** @type {string[]} */
      const wereOn = [];
      for (const layer of LAYERS) {
        const box = page.locator(`#layer-${layer}`);
        if (await box.isChecked()) {
          wereOn.push(layer);
          await setting(page, `#layer-${layer}`, (c) => c.uncheck());
        }
      }

      // NO GEOMETRY LEFT, measured as hard edges rather than as colours - see
      // `countNonSkyPixels`, which avoids matching fixed colours because the
      // sky is no longer two hard-coded colours. A colour heuristic ("is it
      // blue-dominant?") reads as sufficient here and is not: it also
      // classifies the building material as sky, so it would pass over a
      // scene full of geometry. An edge count never asks what colour anything
      // is.
      //
      // The bound is small but not zero: a scattering sky carries a sun disc and
      // a tone-mapped gradient can step by a level here and there. A city fills
      // this frame with tens of thousands of edge pixels, so the separation is
      // three orders of magnitude rather than a tuned margin.
      const { count } = await countNonSkyPixels(page);

      expect(count).toBeLessThan(2000);

      for (const layer of wereOn) {
        await setting(page, `#layer-${layer}`, (c) => c.check());
      }
    });

    await test.step("survives a position change, which reloads the terrain", async () => {
      // THE LIFECYCLE RISK. `setTerrain` runs on every position change and
      // re-applies the field to the plane; if it ever restored visibility — or if
      // a future caller rebuilt the plane — the ground would come back on the next
      // click with the picker still saying "No ground". A control that silently
      // stops applying is the shape of half of this round's findings.
      await expect.poll(shot, REPAINT).not.toBe("");
      const withoutGround = await shot();

      // Move the user, which loads terrain for the new position and re-applies it.
      const map = page.locator("#map");
      const box = await map.boundingBox();
      if (box === null) throw new Error("no map box");
      await expectNoPanelOpen(page);
      await page.mouse.click(
        box.x + box.width / 2 + 30,
        box.y + box.height / 2,
      );
      await waitForRefresh(page);

      // The picker still says none, and the status line agrees — it reports the
      // mode it is actually drawing with.
      await expect(page.locator("#ground-mode")).toHaveValue("none");
      await expect(page.locator("#status")).toContainText(/ground none/);
      // And the ground did not come back: the frame is a scene without it. (The
      // move reloads the terrain and redraws the layers still on around the new
      // position, while the cells and the plates are off by now, so the frame is
      // not the one before and this is not a pixel comparison - the status
      // line's own mode readout is the honest assertion here.)
      expect(withoutGround).not.toBe("");

      // And it comes back: the picker is not a one-way door.
      await setting(page, "#ground-mode", (c) => c.selectOption("cpu"));
      await expect(page.locator("#status")).toContainText(/ground cpu \d/);
    });

    await test.step("no redraw of the city linked a shader program again", async () => {
      // WHY THIS STEP MATTERS. A redraw removes materials and makes new ones,
      // and three deletes a program with its last material: the next frame
      // then links the same text again, which blocks the page (for many
      // seconds on a loaded machine) while the picture stays right. By now
      // every layer was switched, the cells arrived and the user moved twice,
      // and only the running page shows which materials share a program.
      //
      // The first bound keeps the second from passing on an empty record.
      const { texts, repeated } = await programLinks();
      expect(texts).toBeGreaterThan(10);
      expect(repeated).toEqual([]);
    });
  });

  test("the app's own default look is the painted ground and scheme, both offered in their lists, in the bright light", async ({
    page,
  }, testInfo) => {
    // WHY THIS TEST MATTERS. This is the picture a visitor without a look in
    // the link gets, and no other spec draws it: the suite pins its look.
    // Both selects must show a name that is on screen and stands in their
    // open lists. Playwright cannot inspect a native select's popup, so the
    // `hidden` property stands for it.
    await stubNetwork(page);
    // The camera and the sun (about 20 degrees up) are pinned for the
    // brightness reading at the end, which is the city's own light: the
    // globe around it is left out.
    await page.goto(
      `${AT_FIXTURE}&clat=50.9231&clng=6.9445&cdist=1430&cyaw=19&cpitch=20` +
        `&time=16:10&world=off&${APP_LOOK_TOKEN}`,
    );
    await waitForRefresh(page);
    const ground = page.locator("#ground-mode");
    const scheme = page.locator("#colour-scheme");
    await expect(ground).toHaveValue("cpu-painted");
    await expect(scheme).toHaveValue("painted");
    await expect(page.locator("#scene")).toHaveAttribute(
      "data-ground-program",
      "painted flat=false",
    );
    /**
     * @param {import("@playwright/test").Locator} select
     * @param {string} value
     */
    const hidden = (select, value) =>
      select
        .locator(`option[value="${value}"]`)
        .evaluate((el) => el instanceof HTMLOptionElement && el.hidden);
    expect(await hidden(ground, "cpu-painted")).toBe(false);
    expect(await hidden(scheme, "painted")).toBe(false);

    await test.step("the near ground is lit bright by day, its brightness on record", async () => {
      // WHY THIS STEP MATTERS. The painted light is numbers on their way
      // through six modules; a part that stops arriving (the exposure
      // offset, the fill) leaves a picture that still draws, only dark. The
      // reading goes into the run's record, so a drift shows before it
      // reaches the bound.
      // The marker labels off: their colour is not the ground's. The heat
      // grid, the other layer over the ground, is off at boot.
      await setting(page, "#layer-poi", (c) => c.uncheck());
      await expect(page.locator("#layer-cells")).not.toBeChecked();
      let previous = -1;
      await expect
        .poll(async () => {
          const { l } = await nearBand(page);
          const moved = Math.abs(l - previous);
          previous = l;
          return moved;
        }, REPAINT)
        .toBeLessThan(0.05);
      const { l, c } = await nearBand(page);
      testInfo.annotations.push({
        type: "painted-near-band",
        description: `L* ${l.toFixed(1)}, C* ${c.toFixed(1)} (recorded at this view: L* 48.8, C* 38.0)`,
      });
      // Wide on purpose: the bound is for a lost part of the light, the
      // record for a drift. Without the fill light alone this view reads
      // L* 43.2, so the lower bound stands half way to it.
      expect(l).toBeGreaterThan(46);
      expect(l).toBeLessThan(57);
    });

    await test.step("the heat grid's margin over the painted ground is on record", async () => {
      // WHY THIS STEP MATTERS. The heat grid must read over the ground a
      // visitor sees, and the bound in `scene-3d.spec.js` is held on the
      // slope and the plain ground only. A number without a bound: it shows
      // a drift, it judges nothing.
      await enableCellLayer(page);
      await setting(page, "#light-open", (c) => c.click());
      const readout = page.locator("#light-readout");
      // A check that lands while the grid is still building reports without
      // it, so the click is repeated until the margin line appears.
      await expect(async () => {
        await page.locator("#light-check").click();
        await expect(readout).toContainText("Heat grid adds", {
          timeout: 2000,
        });
      }).toPass(REPAINT);
      const margin = /adds ([\d.-]+)/.exec((await readout.textContent()) ?? "");
      testInfo.annotations.push({
        type: "painted-heat-grid-margin",
        description: `heat grid adds ${margin?.[1] ?? "nothing readable"}`,
      });
      expect(Number(margin?.[1])).not.toBeNaN();
    });

    await test.step("the draw readout and the light dialog follow the sun as it takes the painted light away", async () => {
      // WHY THIS STEP MATTERS. The painted light starts its haze nearer than
      // the evening's does. The sun moves that start with no hand on the
      // dial or the dialog, and a readout painted only by those kept naming
      // the day's distance. The dialog's sliders named the day's exposure
      // too, so their first touch in the evening jumped the picture; what
      // the link would carry stays untouched.
      const readout = page.locator("#render-distance-value");
      const ev = page.locator("#light-exposureEv");
      await expect(readout).toHaveText("draw 4800 m · haze 2640 m");
      await expect(ev).toHaveValue("-1");
      // The slider's end is civil dusk: none of the painted light is left.
      await setting(page, "#sun-time", (s) => s.fill("1000"));
      await expect(readout).toHaveText("draw 4800 m · haze 3168 m");
      await expect(ev).toHaveValue("-3.15");
      expect(new URL(page.url()).searchParams.has("light")).toBe(false);
    });
  });

  test("look=app boots the app's own default look: the painted ground, the painted colours and the globe @pr", async ({
    page,
  }) => {
    // WHY THIS TEST MATTERS. Every other spec pins its look in the URL, so a
    // change of the app's default look would pass the whole suite unseen.
    // This one boots without the look pins and reads what the app chose. The
    // test above draws the same look and measures it; this one is short
    // enough to run on every pull request.
    await stubNetwork(page);
    await page.goto(`${AT_FIXTURE}&${APP_LOOK_TOKEN}`);
    await waitForRefresh(page);
    const params = new URL(page.url()).searchParams;
    expect(params.has("look")).toBe(false);
    expect(params.has("ground")).toBe(false);
    await expect(page.locator("#ground-mode")).toHaveValue("cpu-painted");
    await expect(page.locator("#colour-scheme")).toHaveValue("painted");
    // The suite's browser has a mouse, so it is a computer: with shadows.
    await expect(page.locator("#scene")).toHaveAttribute(
      "data-city-shadows",
      "high",
    );
    expect(params.has("world")).toBe(false);
    // Not the city alone: that is the limited view. The globe's own spec
    // (`scene-frame.spec.js`) waits until it is there.
    await expect(page.locator("#scene")).toHaveAttribute(
      "data-world",
      /^(loading|globe)$/,
    );
  });

  test("a link keeps the look it names, and the address states every scheme but the default", async ({
    page,
  }) => {
    // WHY THIS TEST MATTERS. The address bar is what people share. A link
    // that names its ground and its scheme must keep its picture whatever the
    // app opens in (a key it leaves out takes the default), and the address
    // must say so when the colours are not the default. A light link made
    // while another scheme was the default names none: its stated values
    // hold, the rest is the default scheme's light.
    // The link's reading and writing happen in `main.ts`, so a page shows it.
    await stubNetwork(page);
    const ground = page.locator("#ground-mode");
    const scheme = page.locator("#colour-scheme");
    /** @param {string} key */
    const param = (key) => new URL(page.url()).searchParams.get(key);
    /** @param {string} query */
    const boot = async (query) => {
      // Four boots about the look alone, so without the globe.
      await page.goto(`${AT_FIXTURE}${query}&world=off&${APP_LOOK_TOKEN}`);
      await waitForRefresh(page);
    };

    await boot("");
    expect(param("scheme")).toBeNull();
    await setting(page, "#colour-scheme", (c) => c.selectOption("today"));
    await expect.poll(() => param("scheme")).toBe("today");

    await boot("&scheme=today&ground=cpu-slope");
    await expect(scheme).toHaveValue("today");
    await expect(ground).toHaveValue("cpu-slope");
    expect([param("scheme"), param("ground")]).toEqual(["today", "cpu-slope"]);

    await boot("&scheme=painted");
    await expect(scheme).toHaveValue("painted");
    expect(param("scheme")).toBeNull();

    await boot("&light=v1:ev=-2");
    await expect(scheme).toHaveValue("painted");
    await expect(page.locator("#light-exposureEv")).toHaveValue("-2");
    // The painted veil: the Today colours have none (0).
    await expect(page.locator("#light-hazeVeilLightness")).not.toHaveValue("0");
    expect(param("light")).toBe("v1:ev=-2");
  });

  test("the suite's boot pins: added once, all six for the early return, and look=app for the default look @pr", () => {
    // WHY THIS TEST MATTERS. Every spec boots through these pins, so the
    // look each spec's bounds were measured with (slope ground, today's
    // colours, no globe) holds whatever the app opens in. A pin added twice,
    // or one dropped by the early return, would move every bound at once.
    const pinned = new URLSearchParams(
      withPinnedSunDate("/?lat=1&lng=2").split("?")[1],
    );
    expect(pinned.getAll("date")).toEqual([SUN_PIN_DATE]);
    expect(pinned.getAll("forests")).toEqual(["off"]);
    expect(pinned.getAll("without")).toEqual([SUITE_WITHOUT]);
    expect(pinned.getAll("ground")).toEqual([SUITE_GROUND]);
    expect(pinned.getAll("world")).toEqual(["off"]);
    expect(pinned.getAll("scheme")).toEqual([SUITE_SCHEME]);
    expect(pinned.getAll("cityShadows")).toEqual(["off"]);
    const again = withPinnedSunDate(`/?${pinned.toString()}`);
    expect(again).toBe(`/?${pinned.toString()}`);
    // The early return needs all seven: what is missing is added.
    expect(
      withPinnedSunDate("/?date=x&forests=on&ground=cpu").split("?")[1],
    ).toBe(
      `date=x&forests=on&ground=cpu&without=birds%2Ccars&world=off&cityShadows=off&scheme=${SUITE_SCHEME}`,
    );
    // The shadows alone missing is enough to leave the early return.
    expect(
      withPinnedSunDate(
        "/?date=x&forests=on&without=cars&ground=cpu&world=on&scheme=night",
      ).split("?")[1],
    ).toBe(
      "date=x&forests=on&without=cars&ground=cpu&world=on&scheme=night&cityShadows=off",
    );
    // A spec's own keys win.
    const own = new URLSearchParams(
      withPinnedSunDate("/?ground=none&scheme=night&world=on").split("?")[1],
    );
    expect(own.get("ground")).toBe("none");
    expect(own.get("scheme")).toBe("night");
    expect(own.getAll("world")).toEqual(["on"]);
    // look=app removes itself and adds no look pin, nor the globe's.
    const app = new URLSearchParams(
      withPinnedSunDate("/?lat=1&look=app").split("?")[1],
    );
    expect(app.has("look")).toBe(false);
    expect(app.has("ground")).toBe(false);
    expect(app.has("scheme")).toBe(false);
    expect(app.has("world")).toBe(false);
    expect(app.has("cityShadows")).toBe(false);
    expect(app.get("date")).toBe(SUN_PIN_DATE);
    expect(app.get("forests")).toBe("off");
    expect(app.get("without")).toBe(SUITE_WITHOUT);
    // appSearch: `ground` and `world` always go; `scheme=today` only when the fixture
    // added it, never under look=app.
    expect(appSearch("http://h/?lat=1&ground=cpu&world=off&scheme=today")).toBe(
      "?lat=1&scheme=today",
    );
    withPinnedSunDate("/?lat=1");
    expect(appSearch("http://h/?lat=1&ground=cpu-slope&scheme=today")).toBe(
      "?lat=1",
    );
    expect(appSearch("http://h/?lat=1&scheme=night")).toBe(
      "?lat=1&scheme=night",
    );
    withPinnedSunDate("/?lat=1&scheme=today");
    expect(appSearch("http://h/?lat=1&scheme=today")).toBe(
      "?lat=1&scheme=today",
    );
    // With all of them already named, look=app still goes and nothing else
    // changes: the early return must not keep the token.
    expect(
      withPinnedSunDate(
        "/?date=x&forests=on&without=cars&ground=cpu&world=on&scheme=night&cityShadows=low&look=app#here",
      ),
    ).toBe(
      "/?date=x&forests=on&without=cars&ground=cpu&world=on&scheme=night&cityShadows=low#here",
    );
    // Another look value is the spec's own key: it stays, beside look=app's
    // removal, and alone it adds the look pins as usual.
    const other = new URLSearchParams(
      withPinnedSunDate("/?look=night&lat=1&look=app").split("?")[1],
    );
    expect(other.getAll("look")).toEqual(["night"]);
    expect(other.has("ground")).toBe(false);
    const alone = new URLSearchParams(
      withPinnedSunDate("/?look=night").split("?")[1],
    );
    expect(alone.getAll("look")).toEqual(["night"]);
    expect(alone.get("ground")).toBe(SUITE_GROUND);
    expect(alone.get("scheme")).toBe(SUITE_SCHEME);
  });

  test("the forests switch: on by default, off frees the trees and asks nothing, on brings the same trees back", async ({
    page,
  }) => {
    // WHY THIS TEST MATTERS. The forests are a switch, not a rebuild: off must
    // free the drawn trees (not merely hide them) and stop asking the worker
    // for tiles, and on must bring back exactly the forest it removed, from
    // the same camera, without a refetch of the map data. The park fixture
    // maps a wood, so the forests there are not empty. Read from the perf
    // readout's tree count, which counts what the renderer draws.
    //
    // The neighbour cells are held until the first refresh is through, so the
    // scene always settles twice: what is compared below must be read after
    // the second time, and a wait that stops at the first one fails every run
    // instead of some.
    const counts = await stubNetwork(page, { holdOtherTiles: true });
    // `forests=on` is the default (anything but `off`); it only keeps the
    // suite's `forests=off` default away. `damping=off`: a damped drag runs
    // on for some 50 frames, over a minute on a software renderer, and it
    // would still be moving the camera when the requests are read.
    await page.goto(`${AT_FIXTURE}&perf=1&forests=on&damping=off`);
    await waitForRefresh(page);
    counts.releaseOverpass();
    await waitForRing(page);
    const scene = page.locator("#scene");
    const readout = page.getByTestId("perf-readout");
    /** The readout's forest tree count, or -1 before it shows one. */
    const trees = async () => {
      const match = /([\d,]+) invented trees/.exec(
        (await readout.textContent()) ?? "",
      );
      return match === null ? -1 : Number(match[1].replaceAll(",", ""));
    };
    const requests = async () =>
      Number(await scene.getAttribute("data-forest-requests"));

    await expect(page.locator("#forests")).toBeChecked();
    await expect(scene).toHaveAttribute("data-forests", "ready");
    await expect.poll(trees, REPAINT).toBeGreaterThan(0);
    const drawn = await trees();
    const overpass = counts.overpassQuery;

    await setting(page, "#forests", (c) => c.uncheck());
    await waitForRefresh(page);
    await expect(scene).toHaveAttribute("data-forests", "off");
    await expect.poll(trees, REPAINT).toBe(0);
    const asked = await requests();
    // A camera move while off must ask nothing either: drag the view well
    // past the layer's 100 m re-ask distance, then read again.
    const box = await page.locator("#scene canvas").boundingBox();
    if (box === null) throw new Error("no canvas box");
    await expectNoPanelOpen(page);
    const dragX = box.x + box.width * 0.25;
    const dragY = box.y + box.height / 2;
    await page.mouse.move(dragX, dragY);
    await page.mouse.down();
    await page.mouse.move(dragX + box.width * 0.4, dragY + box.height * 0.3, {
      steps: 4,
    });
    await page.mouse.up();
    await waitForRefresh(page);
    await expect(scene).toHaveAttribute("data-forests", "off");
    expect(await requests()).toBe(asked);

    await setting(page, "#forests", (c) => c.check());
    await waitForRefresh(page);
    await expect(scene).toHaveAttribute("data-forests", "ready");
    await expect.poll(trees, REPAINT).toBe(drawn);
    expect(counts.overpassQuery).toBe(overpass);
  });
});
