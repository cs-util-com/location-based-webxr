/**
 * The ground mode: five states, "drawn or not" times "how it is coloured".
 *
 * Why these tests matter:
 * The mode comes from a picker, from the store (a plain string) and from a
 * link, and it can go wrong silently in two ways. An unknown value must not
 * leave the scene with no ground and no explanation. And a link made while
 * the ground could also be displaced on the GPU names a mode that is gone: it
 * must keep the appearance it asked for and not fall back to the default.
 *
 * @see ground-mode.ts.md
 */

import { describe, expect, it } from "vitest";

import {
  DEFAULT_GROUND_MODE,
  GROUND_MODES,
  groundAppearance,
  groundModeLabel,
  groundModeNamed,
  groundShowsRamp,
  groundStrategy,
  parseGroundMode,
} from "./ground-mode.js";

/** The retired names and the modes that draw the same picture. */
const RETIRED = [
  ["gpu", "cpu"],
  ["gpu-slope", "cpu-slope"],
  ["gpu-ramp", "cpu-ramp"],
  ["gpu-painted", "cpu-painted"],
] as const;

describe("parseGroundMode", () => {
  it("accepts every mode the picker offers", () => {
    // Exhaustive over the list rather than over literals, so a new mode
    // cannot arrive without being parseable.
    for (const mode of GROUND_MODES) {
      expect(parseGroundMode(mode)).toBe(mode);
    }
  });

  it("falls back to the default for anything else", () => {
    // The store holds this as a plain string and a link can name it, so the
    // input is untrusted. `terrainDebug` was once a layer, never a mode; the
    // `toString` case is a name every object inherits.
    for (const value of [
      "wireframe",
      "",
      undefined,
      "terrainDebug",
      "gpu-none",
      "toString",
    ]) {
      expect(parseGroundMode(value)).toBe(DEFAULT_GROUND_MODE);
    }
  });

  it.each(RETIRED)("reads the retired %s as %s", (retired, mode) => {
    // Why this test matters: links with these names were handed out. Each
    // must open with the colouring it asked for, which is the same picture.
    expect(parseGroundMode(retired)).toBe(mode);
    expect(groundModeNamed(retired)).toBe(mode);
  });

  it("defaults to the painted ground", () => {
    // Why this test matters: the default is what every visitor without a
    // `?ground=` link sees, and the painted scheme's bright light is tuned for
    // the painted ground.
    expect(DEFAULT_GROUND_MODE).toBe("cpu-painted");
  });
});

describe("groundModeNamed", () => {
  it("names no mode for an unknown value, so a caller can report it", () => {
    // Why this test matters: the link reader warns about a mistyped name; a
    // silent default here would take that away.
    for (const value of ["wireframe", "", "toString"]) {
      expect(groundModeNamed(value)).toBeUndefined();
    }
  });
});

describe("the modes", () => {
  // Why this test matters: links say `ground=natural`; an unknown name would
  // open the default ground without a word.
  it("knows the natural ground by its short name", () => {
    expect(groundModeNamed("natural")).toBe("cpu-natural");
  });

  it("offers every appearance of the ground, then no ground", () => {
    expect([...GROUND_MODES]).toEqual([
      "cpu",
      "cpu-slope",
      "cpu-ramp",
      "cpu-painted",
      "cpu-natural",
      "none",
    ]);
  });

  it("maps each mode to whether the ground is drawn and how it is coloured", () => {
    // Why this test matters: `none` must be the only entry without a ground,
    // and it must claim no appearance: a "no ground + slope" entry would draw
    // nothing while saying that it does something.
    expect(
      GROUND_MODES.map((mode) => [
        groundStrategy(mode),
        groundAppearance(mode),
      ]),
    ).toEqual([
      ["cpu", "plain"],
      ["cpu", "slope"],
      ["cpu", "ramp"],
      ["cpu", "painted"],
      ["cpu", "natural"],
      ["none", "plain"],
    ]);
  });

  it("uses the ramp material for the ramp only", () => {
    // Why this test matters: the ramp material is unlit and carries no paint,
    // so the painted look drawn on it would be a different picture.
    expect(GROUND_MODES.filter(groundShowsRamp)).toEqual(["cpu-ramp"]);
  });
});

describe("groundModeLabel", () => {
  it("names the analysis modes as height analysis and the painted mode as a look", () => {
    // Why this test matters: with a painted ground beside them, the slope and
    // ramp entries must say what they are for (reading heights), or a user
    // cannot tell which entry is the analysis ground and which is the look.
    expect(GROUND_MODES.map(groundModeLabel)).toEqual([
      "plain ground",
      "height analysis (slope)",
      "height analysis (ramp)",
      "painted ground",
      "natural ground",
      "no ground",
    ]);
  });
});
