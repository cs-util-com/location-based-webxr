/**
 * The ground mode - SEVEN states enumerating strategy x appearance.
 *
 * Why these tests matter:
 * This control used to be three states plus a `terrainDebug` layer switch, and
 * folding the ramp into it can go wrong in two silent ways. An unknown value
 * from a URL parameter must not leave the scene with no ground and no
 * explanation — "the ground vanished because of a typo in a query string" is the
 * worst available outcome. And the two AXES must stay independently reachable:
 * a four-way list (CPU / GPU / ramp / none) would make choosing the ramp
 * silently choose a strategy, and the CPU-vs-GPU A/B is the entire reason this
 * picker exists (DEC-R3-3).
 *
 * The retired `terrainDebug` string gets its own test, because the removal is
 * covered by `parseGroundMode`'s existing fallback contract rather than by new
 * migration code — see the plan's W6 for why no migration exists to write.
 *
 * @see ground-mode.ts.md
 */

import { describe, expect, it } from "vitest";

import {
  DEFAULT_GROUND_MODE,
  GROUND_MODES,
  groundAppearance,
  groundIsOrderable,
  groundModeHidden,
  groundModeLabel,
  groundShowsRamp,
  groundStrategy,
  parseGroundMode,
} from "./ground-mode.js";

describe("parseGroundMode", () => {
  it("accepts every mode the picker offers", () => {
    // Exhaustive over the list rather than over literals, so a sixth mode cannot
    // arrive without being parseable.
    for (const mode of GROUND_MODES) {
      expect(parseGroundMode(mode)).toBe(mode);
    }
  });

  it("falls back to the default for anything else", () => {
    // The store holds this as a plain string (the framework may not name a demo
    // type) and it is a candidate for a URL parameter, so the input is genuinely
    // untrusted.
    expect(parseGroundMode("wireframe")).toBe(DEFAULT_GROUND_MODE);
    expect(parseGroundMode("")).toBe(DEFAULT_GROUND_MODE);
    expect(parseGroundMode(undefined)).toBe(DEFAULT_GROUND_MODE);
  });

  it("falls back for the retired `terrainDebug` value too", () => {
    // The ramp used to be a LAYER. Nothing persists layer state and nothing
    // serialises it into a URL today, so no stored `terrainDebug` can exist —
    // which is exactly why the removal needs no migration, only the fallback
    // that was already there. This test is what says that out loud.
    expect(parseGroundMode("terrainDebug")).toBe(DEFAULT_GROUND_MODE);
  });

  it("defaults to the CPU path WITH the slope treatment (DEC-R6-5)", () => {
    // Reverses the earlier height-ramp default, and there is a measurement
    // behind the reversal rather than a preference: the heat-ramp loudness
    // gate found that with the ramp on, the ground OUT-SATURATES the
    // affordance grid that constraint exists to protect. The ramp is a
    // deliberately loud blue-to-white scale with magenta for missing DEM, and
    // it was breaching the rule it was supposed to sit beneath.
    //
    // Slope answers R5-2 ("the terrain reads as flat") where the ramp does not:
    // a ramp recolours flat-looking ground, contour lines make the shape
    // legible. CPU because that is still the strategy that shipped.
    expect(DEFAULT_GROUND_MODE).toBe("cpu-slope");
  });
});

describe("the two axes stay independent", () => {
  it("offers every combination of strategy and appearance", () => {
    // The SEVEN-way form is the decision (DEC-R6-16). Enumerating rather than
    // splitting into two pickers is what makes DEC-R3-17 true by construction:
    // there is no "none-slope" entry to choose, so no control can be offered
    // that does nothing.
    expect([...GROUND_MODES]).toEqual([
      "cpu",
      "cpu-slope",
      "cpu-ramp",
      "cpu-painted",
      "gpu",
      "gpu-slope",
      "gpu-ramp",
      "gpu-painted",
      "none",
    ]);
  });

  it("maps each mode to the displacement path it drives", () => {
    // `building-view` cares about the STRATEGY only: the ramp is a material swap
    // on the same plane. Conflating them would recompile a shader on an
    // appearance change.
    expect(groundStrategy("cpu")).toBe("cpu");
    expect(groundStrategy("cpu-ramp")).toBe("cpu");
    expect(groundStrategy("gpu")).toBe("gpu");
    expect(groundStrategy("gpu-ramp")).toBe("gpu");
    expect(groundStrategy("none")).toBe("none");
  });

  it("maps each mode to whether the ramp material is used", () => {
    expect(groundShowsRamp("cpu")).toBe(false);
    expect(groundShowsRamp("cpu-ramp")).toBe(true);
    expect(groundShowsRamp("gpu")).toBe(false);
    expect(groundShowsRamp("gpu-ramp")).toBe(true);
    expect(groundShowsRamp("none")).toBe(false);
  });

  it("never shows the ramp where there is no ground to colour", () => {
    // DEC-R3-17 used to be enforced by disabling a switch. With the ramp folded
    // into the mode it is satisfied BY CONSTRUCTION — there is no `none-ramp`
    // entry to choose — and this is the assertion that keeps it that way.
    // Filtered rather than branched: an `expect` inside an `if` is green when the
    // condition never holds, which for an exhaustive claim like this is exactly
    // the way it would rot.
    const rampWithNoGround = GROUND_MODES.filter(
      (mode) => groundStrategy(mode) === "none" && groundShowsRamp(mode),
    );
    expect(rampWithNoGround).toEqual([]);
  });

  it("covers all FOUR appearances for both displacement strategies", () => {
    // The guard against someone "simplifying" the list back down. Each
    // displacement path must reach plain, slope AND ramp, or the CPU/GPU
    // comparison stops being available under some appearance — the exact trap
    // DEC-R5-4's five-way form was built to avoid, and which a third appearance
    // makes easier to fall into.
    for (const strategy of ["cpu", "gpu"] as const) {
      const forStrategy = GROUND_MODES.filter(
        (mode) => groundStrategy(mode) === strategy,
      );
      expect(forStrategy.map(groundAppearance).sort()).toEqual([
        "painted",
        "plain",
        "ramp",
        "slope",
      ]);
    }
  });

  it("gives the slope treatment to both strategies, not only the CPU one", () => {
    // The shader patch is on the lit material, which both paths share — so a
    // slope entry missing for GPU would mean the treatment silently vanished
    // when someone switched path to measure the A/B.
    expect(groundAppearance("cpu-slope")).toBe("slope");
    expect(groundAppearance("gpu-slope")).toBe("slope");
  });

  it("gives the painted appearance to both strategies, on the lit material", () => {
    // Why this test matters: the painted look is a patch on the lit material
    // both paths share, so a missing GPU entry would hide the look exactly when
    // someone switches path to compare the two. And it is not the ramp: the
    // ramp material carries no paint.
    expect(groundAppearance("cpu-painted")).toBe("painted");
    expect(groundAppearance("gpu-painted")).toBe("painted");
    expect(groundStrategy("cpu-painted")).toBe("cpu");
    expect(groundStrategy("gpu-painted")).toBe("gpu");
    expect(groundShowsRamp("cpu-painted")).toBe(false);
    expect(groundShowsRamp("gpu-painted")).toBe(false);
  });

  it("leaves `none` with no appearance to offer", () => {
    // DEC-R3-17 by construction, restated for the third appearance: "No ground
    // + slope" would be a mode that draws nothing while claiming to do
    // something.
    expect(
      GROUND_MODES.filter((mode) => groundStrategy(mode) === "none"),
    ).toEqual(["none"]);
    expect(groundAppearance("none")).toBe("plain");
  });
});

describe("groundModeLabel", () => {
  it("names every mode distinctly", () => {
    const labels = GROUND_MODES.map(groundModeLabel);
    expect(new Set(labels).size).toBe(GROUND_MODES.length);
  });

  it("names the ramp in the label, since it is no longer a separate switch", () => {
    // The ramp lost its own labelled control. If the picker does not say the
    // word, the feature becomes undiscoverable — which is half of what R5-3 was
    // complaining about in the first place.
    expect(groundModeLabel("cpu-ramp")).toMatch(/ramp/i);
    expect(groundModeLabel("gpu-ramp")).toMatch(/ramp/i);
  });

  it("names the analysis modes as height analysis and the painted mode as a look", () => {
    // Why this test matters: with a painted ground beside them, the slope and
    // ramp entries must say what they are for (reading heights), or a user
    // cannot tell which entry is the analysis ground and which is the look.
    // The GPU variants say "GPU" in front, so the A/B pairs stay readable.
    expect(groundModeLabel("cpu-painted")).toBe("painted ground");
    expect(groundModeLabel("cpu-slope")).toBe("height analysis (slope)");
    expect(groundModeLabel("cpu-ramp")).toBe("height analysis (ramp)");
    expect(groundModeLabel("cpu")).toBe("plain ground");
    expect(groundModeLabel("gpu-painted")).toBe("GPU painted ground");
    expect(groundModeLabel("gpu-slope")).toBe("GPU height analysis (slope)");
    expect(groundModeLabel("gpu-ramp")).toBe("GPU height analysis (ramp)");
    expect(groundModeLabel("gpu")).toBe("GPU plain ground");
    expect(groundModeLabel("none")).toBe("no ground");
  });
});

describe("groundModeHidden", () => {
  it("hides exactly the painted modes, and never the default", () => {
    // Why this test matters: the painted ground is reachable by link and by
    // value only until it becomes the default together with the field
    // parcels, so it must stay out of the open list. Hiding the default would
    // leave the picker without its selected entry in the list; hiding anything
    // else would take a working mode away from users.
    expect(GROUND_MODES.filter(groundModeHidden)).toEqual([
      "cpu-painted",
      "gpu-painted",
    ]);
    expect(groundModeHidden(DEFAULT_GROUND_MODE)).toBe(false);
  });
});

/**
 * WHY THESE TESTS MATTER (raised in review on #274). Stage 4 made a click on the
 * ground ORDER THE AGENT, and guarded the raycast on `ground.visible` — which
 * covers the `none` mode and misses the three `gpu*` ones entirely.
 *
 * The miss is silent and the error is HORIZONTAL, which is the bad combination.
 * `BuildingView.setTerrain` displaces the position buffer only on the CPU path
 * (that is the whole point of the W23 A/B), and the raycaster reads nothing
 * else — so under `gpu` the ray meets a FLAT plane while the user is looking at
 * a shader-displaced one. `main.ts` names a lat/lng from the hit's `x` and `z`,
 * so an oblique click on a hillside lands roughly `relief / tan(elevation)`
 * from where it was aimed, and the agent walks confidently to the wrong place.
 */
describe("groundIsOrderable", () => {
  it("allows ordering ONLY on the CPU path", () => {
    expect(groundIsOrderable("cpu")).toBe(true);
    expect(groundIsOrderable("gpu")).toBe(false);
    expect(groundIsOrderable("none")).toBe(false);
  });

  it("covers every mode, and the DEFAULT is orderable", () => {
    // Derived from the modes rather than restated, so a seventh mode cannot be
    // added with no answer here. And the default must work: a feature that is
    // off until the user finds a picker is a feature nobody finds.
    for (const mode of GROUND_MODES) {
      expect(typeof groundIsOrderable(groundStrategy(mode))).toBe("boolean");
    }
    expect(groundIsOrderable(groundStrategy(DEFAULT_GROUND_MODE))).toBe(true);
  });

  it("refuses exactly the modes whose plane is not the one on screen", () => {
    // Stated as the SET rather than as three examples, so a mode that changed
    // strategy would show up here. The `gpu*` four are refused because their
    // geometry is flat where the picture is not; `none` because there is no
    // ground on screen at all.
    const refused = GROUND_MODES.filter(
      (mode) => !groundIsOrderable(groundStrategy(mode)),
    );
    expect([...refused].sort()).toEqual([
      "gpu",
      "gpu-painted",
      "gpu-ramp",
      "gpu-slope",
      "none",
    ]);
  });
});
