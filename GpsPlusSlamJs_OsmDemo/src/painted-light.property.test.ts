/**
 * The painted scheme's light over every weight: the sun passes all of them,
 * not only the ones the example tests name.
 */

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  lightDefaultsFor,
  LIGHT_SETTING_RANGES,
  type LightSettings,
} from "./light-settings.js";
import { paintedLight } from "./painted-light.js";

const PAINTED = lightDefaultsFor("painted");
const at = (weight: number) =>
  paintedLight(PAINTED, PAINTED, new Set<keyof LightSettings>(), weight);

describe("paintedLight (properties)", () => {
  // WHY: the dialog shows these settings on its sliders, and a light that
  // dimmed while the sun rose would show as a flicker.
  it("stays inside the sliders' ranges and rises in brightness with the weight", () => {
    const weight = fc.double({ min: 0, max: 1, noNaN: true });
    fc.assert(
      fc.property(weight, weight, (a, b) => {
        const [low, high] = [at(Math.min(a, b)), at(Math.max(a, b))];
        for (const { settings } of [low, high]) {
          for (const field of Object.keys(
            settings,
          ) as (keyof LightSettings)[]) {
            const { min, max } = LIGHT_SETTING_RANGES[field];
            expect(settings[field]).toBeGreaterThanOrEqual(min);
            expect(settings[field]).toBeLessThanOrEqual(max);
          }
        }
        expect(high.light.exposure.ev).toBeGreaterThanOrEqual(
          low.light.exposure.ev,
        );
      }),
      { seed: 1, numRuns: 100 },
    );
  });
});
