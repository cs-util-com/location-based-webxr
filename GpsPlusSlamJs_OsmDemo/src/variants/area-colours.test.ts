import { Color, SRGBColorSpace } from "three";
import { describe, expect, it } from "vitest";

import { HEAT_CAP } from "../heat-colours.js";
import { areaColour } from "./area-colours.js";

const SCALE = { threshold: 1, max: HEAT_CAP };
/** Scores in equal steps of the scale, low to high. */
const SCORES = Array.from({ length: 41 }, (_, i) => HEAT_CAP ** (i / 40));

const colours = SCORES.map((score) => new Color(areaColour(score, SCALE)));

describe("the colours of the areas in the 3D view", () => {
  // WHY THIS TEST MATTERS: an area in blue, cyan or turquoise is taken for
  // water, and one in green is lost on grass. Hue 60 is yellow, 285 violet.
  it("holds no green, cyan or blue", () => {
    for (const colour of colours) {
      const degrees =
        colour.getHSL({ h: 0, s: 0, l: 0 }, SRGBColorSpace).h * 360;
      expect(degrees <= 60 || degrees >= 280).toBe(true);
    }
  });

  // WHY THIS TEST MATTERS: only the brightness carries the order for everyone,
  // colour blind people included.
  it("gets brighter with every step of the score", () => {
    const light = colours.map(
      ({ r, g, b }) => 0.2126 * r + 0.7152 * g + 0.0722 * b,
    );
    light.slice(1).forEach((value, i) => {
      expect(value).toBeGreaterThan(light[i]!);
    });
  });

  // WHY THIS TEST MATTERS: a score off the scale still has to be drawn, in
  // the colour of the end it is beyond.
  it("holds its ends", () => {
    expect(areaColour(1e9, SCALE)).toBe(areaColour(HEAT_CAP, SCALE));
    expect(areaColour(Number.NaN, SCALE)).toBe(areaColour(1, SCALE));
  });
});
