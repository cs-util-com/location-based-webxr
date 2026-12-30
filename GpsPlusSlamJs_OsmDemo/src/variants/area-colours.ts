/**
 * The colours of the game areas in the 3D view, for the looks of `areas=`.
 *
 * NOT THE FLAT MAP'S RAMP. That one runs through blue and turquoise, which
 * beside real water is taken for water, and through green, which is lost on
 * grass. Here a score goes from violet over pink and orange to pale yellow,
 * brighter with every step.
 *
 * @see area-colours.ts.md
 */

import { heatColour, type HeatScale, type Rgb } from "../heat-colours.js";

/** Low score to high, in equal steps. */
const AREA_RAMP: readonly Rgb[] = [
  { r: 164, g: 60, b: 214 },
  { r: 232, g: 62, b: 158 },
  { r: 255, g: 104, b: 74 },
  { r: 255, g: 168, b: 40 },
  { r: 255, g: 236, b: 130 },
];

/** The colour of a score as `0xrrggbb`. Never throws. */
export function areaColour(score: number, scale: HeatScale): number {
  const { r, g, b } = heatColour(score, scale, AREA_RAMP);
  return (r << 16) | (g << 8) | b;
}
