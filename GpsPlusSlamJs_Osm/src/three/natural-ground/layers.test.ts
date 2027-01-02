import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { enuFrameAt } from "../../mesh/enu.js";
import { groundLayersAt, NOISE_LAYERS } from "./layers.js";

/** The distance of two places on the closed picture, 0 to 0.5 per axis. */
const apart = (a: number, b: number): number => {
  const d = Math.abs(a - b) % 1;
  return Math.min(d, 1 - d);
};

describe("groundLayersAt", () => {
  // Why this test matters: the pattern belongs to the ground. After the scene
  // moved its origin, or from another link, the same spot must show the same
  // spot of the picture, or the meadow jumps.
  it("gives one spot the same noise from any origin near it", () => {
    const lat = fc.double({ min: -75, max: 75, noNaN: true });
    const lng = fc.double({ min: -179, max: 179, noNaN: true });
    const step = fc.double({ min: -0.01, max: 0.01, noNaN: true });
    const spotOn = (
      origin: { lat: number; lng: number },
      spot: { lat: number; lng: number },
      layer: number,
    ) => {
      const { x, y } = enuFrameAt(origin).toEnu(spot);
      const { eastScale, layers } = groundLayersAt(origin);
      const [c, s, u, v] = layers[layer]!;
      const east = x * eastScale;
      return [c * east - s * y + u, s * east + c * y + v] as const;
    };
    fc.assert(
      fc.property(lat, lng, step, step, (la, ln, dLat, dLng) => {
        // Both origins in one band of latitude, as within one town.
        const middle = Math.round(la / 0.25) * 0.25;
        const spot = { lat: middle + dLat, lng: ln + dLng };
        NOISE_LAYERS.forEach(({ sideM }, i) => {
          const a = spotOn({ lat: middle, lng: ln }, spot, i);
          const b = spotOn({ lat: middle + 0.01, lng: ln + 0.01 }, spot, i);
          // 20 cm, which the frames differ by over a kilometre.
          expect(apart(a[0], b[0]) * sideM).toBeLessThan(0.2);
          expect(apart(a[1], b[1]) * sideM).toBeLessThan(0.2);
        });
      }),
    );
  });

  // Why this test matters: two layers whose sides share a measure repeat
  // together, which is the grid one sees from above.
  it("has sizes without a small common measure", () => {
    NOISE_LAYERS.forEach((a, i) => {
      for (const b of NOISE_LAYERS.slice(i + 1)) {
        const ratio = a.sideM / b.sideM;
        expect(Math.abs(ratio - Math.round(ratio))).toBeGreaterThan(0.04);
      }
    });
  });

  it.each([
    [86, 0],
    [NaN, 0],
    [0, Infinity],
  ])("refuses %s, %s", (lat, lng) => {
    expect(() => groundLayersAt({ lat, lng })).toThrow(RangeError);
  });
});
