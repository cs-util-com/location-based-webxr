// @ts-check
/**
 * The colour-looks shader programs in a real WebGL 2 context: they compile
 * and link, and at a weight of 1 for one look they draw what that look's
 * fixed program draws. The unit tests in `osm-h3` check the
 * shader text only; nothing else compiles it before a phone does.
 *
 * Draws on an empty page (`looks-programs.html`) through
 * `looks-programs-harness.js`, so no demo boot and no network are involved.
 */

import { test, expect } from "./e2e-test.js";

/** The harness module's URL on the dev server. */
const HARNESS = "/playwright-tests/looks-programs-harness.js";

test.describe("the colour-looks programs in WebGL 2", () => {
  test("the land-use tint's looks program compiles, filters its class edges, and matches the fixed tint at a weight of 1", async ({
    page,
  }) => {
    // WHY THIS TEST MATTERS. The looks ground filters four class texels by
    // hand (a nearest class fetch drew 2 m blocks up close), and only a
    // driver says whether that GLSL compiles. At a weight of 1 it must draw
    // what the fixed tint draws ACROSS a magnified class edge, where the
    // fixed texture's linear filter makes a ramp: a nearest lookup would
    // show a step there (two shades in the row instead of many).
    //
    // TOLERANCE 3 of 255 per channel: the fixed texture is decoded from sRGB
    // and filtered by the GPU at its precision, the looks palette is decoded
    // by three.js on the CPU into floats; their rounding differs by a step or
    // two, and a real mismatch (a wrong row, an unfiltered edge, a colour
    // space decoded twice) is tens of steps.
    await page.goto("/playwright-tests/looks-programs.html");
    const result = await page.evaluate(async (url) => {
      /** @type {{ groundLooksCheck: () => { errors: string[], atWeightOne: number[], fixedShades: number, looksShades: number, mixDrawn: boolean } }} */
      const harness = await import(url);
      return harness.groundLooksCheck();
    }, HARNESS);
    expect(result.errors).toEqual([]);
    expect(result.atWeightOne).toHaveLength(2);
    for (const difference of result.atWeightOne) {
      expect(difference).toBeLessThanOrEqual(3);
    }
    // The fixed tint ramps across the edge, and so does the looks tint.
    expect(result.fixedShades).toBeGreaterThan(8);
    expect(result.looksShades).toBeGreaterThan(8);
    expect(result.mixDrawn).toBe(true);
  });

  test("the building and road looks programs compile and draw what the fixed build draws, at a weight of 1 and at a mix", async ({
    page,
  }) => {
    // WHY THIS TEST MATTERS. A time-of-day build draws its buildings and
    // roads from byte codes decoded in the shader (a 256 x 2 table, one row
    // per layer) and mixed by the trim weights. At a weight of 1 on one look
    // the frame must be the fixed build's of that look, or switching the
    // blend on changes the city; at a mix, the mean of the decoded colours.
    // A wrong decode row (linear against raw) is tens of steps off.
    //
    // TOLERANCE 1 of 255 per channel: both frames interpolate the same
    // decoded floats, one from the vertex buffer and one from the table.
    await page.goto("/playwright-tests/looks-programs.html");
    const result = await page.evaluate(async (url) => {
      /** @type {{ meshLooksCheck: () => { errors: string[], buildings: { atWeightOne: number[], atHalf: number, drawn: boolean }, roads: { atWeightOne: number[], atHalf: number, drawn: boolean } } }} */
      const harness = await import(url);
      return harness.meshLooksCheck();
    }, HARNESS);
    expect(result.errors).toEqual([]);
    for (const layer of [result.buildings, result.roads]) {
      expect(layer.atWeightOne).toHaveLength(2);
      for (const difference of layer.atWeightOne) {
        expect(difference).toBeLessThanOrEqual(1);
      }
      expect(layer.atHalf).toBeLessThanOrEqual(1);
      expect(layer.drawn).toBe(true);
    }
  });

  test("the painted-ground patch compiles on a lit ground and draws what its CPU mirror computes, across the period's wrap", async ({
    page,
  }) => {
    // WHY THIS TEST MATTERS. The paint is GLSL that only a driver compiles,
    // and its CPU mirror is what the unit and property tests pin (the
    // amplitude bound, the per-octave fade, no seam at the wrap). This ties
    // the two: per pixel, the painted colour over the unpainted one must be
    // the mirror's factor, over a window that crosses the noise period's
    // wrap, at three octaves and at two (the octave count is a uniform the
    // shader loops on, and two octaves renormalise the weights). With the
    // paint switched off the ground must draw exactly as the plain
    // material. Then the sun term: a slope facing the sun is brightened by
    // the mirror's amount, and flat ground is left as it is.
    //
    // TOLERANCES: 0.02 in the factor (two 8-bit reads near 150 of 255 round
    // by up to 0.5 each, at most 0.01 together). A wrong weight or offset is
    // far above it at amplitude 0.4. The smallest error it must still catch,
    // a missing fade of the 0.5 m octave at the 1 m footprint, is at most
    // 0.4 * 0.2 * (1 - 0.606), about 0.032, and passes the tolerance only
    // where that octave's noise is below about 0.63 in size; some pixel of
    // the window exceeds it. 0 for the paint switched off (the shader takes
    // the unpainted branch, so not one channel may move); 0.01 for flat
    // ground.
    await page.goto("/playwright-tests/looks-programs.html");
    const result = await page.evaluate(async (url) => {
      /** @type {{ groundPaintCheck: () => { errors: string[], baseMin: number, baseMax: number, worstMottle: number, mirrorSpread: number, twoOctaves: { worstMottle: number, mirrorSpread: number }, offDifference: number, tilted: { got: number, want: number }, flat: number } }} */
      const harness = await import(url);
      return harness.groundPaintCheck();
    }, HARNESS);
    expect(result.errors).toEqual([]);
    // The unpainted ground is even and leaves room for the factor's range.
    expect(result.baseMin).toBeGreaterThanOrEqual(120);
    expect(result.baseMax).toBeLessThanOrEqual(170);
    // Not a flat mirror matching a flat frame: the factor varies widely.
    expect(result.mirrorSpread).toBeGreaterThan(0.3);
    expect(result.worstMottle).toBeLessThanOrEqual(0.02);
    expect(result.twoOctaves.mirrorSpread).toBeGreaterThan(0.3);
    expect(result.twoOctaves.worstMottle).toBeLessThanOrEqual(0.02);
    expect(result.offDifference).toBe(0);
    expect(result.tilted.want).toBeGreaterThan(1.3);
    expect(
      Math.abs(result.tilted.got - result.tilted.want),
    ).toBeLessThanOrEqual(0.02);
    expect(Math.abs(result.flat - 1)).toBeLessThanOrEqual(0.01);
  });

  test("the forests' stand-in trees compile with the distance haze and fade into its colour, with and without the far shadow, and into the plain fog in AR's mode", async ({
    page,
  }) => {
    // WHY THIS TEST MATTERS. The stand-ins bring a shader of their own and
    // the haze is spliced into it, so only a driver says whether the two
    // compile together, in the program with the far shadow lookup and in the
    // one without. A failed program draws nothing and three only logs it.
    // Past the distance where the haze completes a tree must show the haze's
    // colour alone; a stand-in the haze passed over shows the plain fog
    // instead, which on faded ground is a dark speckle. And AR switches
    // every material to the plain fog through one uniform, so the same
    // program must then draw that.
    //
    // TOLERANCE 1 of 255 per channel: 8-bit rounding. The two colours lie
    // 178 steps apart in red.
    await page.goto("/playwright-tests/looks-programs.html");
    const result = await page.evaluate(async (url) => {
      /** @type {{ forestHazeCheck: () => { errors: string[], draws: { standInShadows: boolean, mode: string, treePixels: number, worst: number }[] } }} */
      const harness = await import(url);
      return harness.forestHazeCheck();
    }, HARNESS);
    expect(result.errors).toEqual([]);
    expect(result.draws).toHaveLength(4);
    for (const drawn of result.draws) {
      const which = JSON.stringify(drawn);
      // Not an empty frame matching anything: the wood fills part of it.
      expect(drawn.treePixels, which).toBeGreaterThan(100);
      expect(drawn.worst, which).toBeLessThanOrEqual(1);
    }
  });

  /** Runs the harness's two-map check on a fresh page. */
  const twoMap = async (page, options) => {
    await page.goto("/playwright-tests/looks-programs.html");
    return page.evaluate(
      async ([url, opts]) => {
        /** @type {{ twoMapShadowCheck: (o: object) => { errors: string[], looks: { nearBoth: number[], nearOnly: number[], nearOff: number[], farBoth: number[], farNearOnly: number[], farOff: number[] }[] } }} */
        const harness = await import(url);
        return harness.twoMapShadowCheck(opts);
      },
      [HARNESS, options],
    );
  };
  /** The largest channel difference between two pixels. */
  const apart = (a, b) =>
    Math.max(...a.map((v, i) => Math.abs(v - (b[i] ?? 0))));
  /** How much darker pixel `a` is than `b`, by its most darkened channel. */
  const darkerBy = (a, b) => Math.max(...b.map((v, i) => v - (a[i] ?? 0)));

  test("the two-map building shadow compiles with the looks programs, darkens each lee, and hands over from the near map to the far one", async ({
    page,
  }) => {
    // WHY THIS TEST MATTERS. The two-map rewrite replaces three's light
    // loop chunk, so only a driver says whether it compiles and links with
    // the looks programs' uniforms. Then the hand-over: inside the near
    // map's square the picture must be the near map's alone (the far map
    // must not leak in), and outside it the far map must still darken the
    // ground, or the city's distant shadows vanish.
    //
    // TOLERANCES: 2 of 255 for "the same" (the rewrite's extra branch must
    // not change a lit or shadowed pixel by more than rounding); 20 of 255
    // for "darker" (the shadow removes the sun's direct light: 57 to 70 steps
    // measured 2026-11-29 in both lees at both looks; with the far light
    // first, no lee darkens at all and the near lee differs by 57 or more).
    const result = await twoMap(page, {});
    expect(result.errors).toEqual([]);
    expect(result.looks).toHaveLength(2);
    for (const look of result.looks) {
      // Each lee is darker than the same pixel with shadows off.
      expect(darkerBy(look.nearBoth, look.nearOff)).toBeGreaterThan(20);
      expect(darkerBy(look.farBoth, look.farOff)).toBeGreaterThan(20);
      // Inside the near square: the near map alone.
      expect(apart(look.nearBoth, look.nearOnly)).toBeLessThanOrEqual(2);
      // Outside it: the far map, which the near map alone does not draw.
      expect(apart(look.farNearOnly, look.farOff)).toBeLessThanOrEqual(2);
    }
  });

  test("the hand-over fails when the far light comes before the sun", async ({
    page,
  }) => {
    // WHY THIS TEST MATTERS. three orders casting lights by the scene's
    // traversal, and the rewrite reads shadow 0 as the near map. This is
    // the mutation the check above must catch: with the far light first,
    // the far map stands in as shadow 0 and the far box's lee loses its
    // shadow, or the near one changes. Kept as a test, so the check above
    // can never become one that passes either way.
    const result = await twoMap(page, { farFirst: true });
    expect(result.errors).toEqual([]);
    const caught = result.looks.some(
      (look) =>
        darkerBy(look.farBoth, look.farOff) <= 20 ||
        apart(look.nearBoth, look.nearOnly) > 2,
    );
    expect(caught).toBe(true);
  });
});
