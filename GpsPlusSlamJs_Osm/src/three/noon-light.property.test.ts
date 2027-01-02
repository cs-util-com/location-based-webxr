import fc from "fast-check";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { calmGreen, noonLightDeg, noonLightDirection } from "./noon-light.js";

const DEG = Math.PI / 180;
const channel = fc.double({ min: 0, max: 1, noNaN: true });
const amount = fc.double({ min: 0, max: 1, noNaN: true });

describe("noon light (properties)", () => {
  // Why this matters: the sun moves while one drags the time. A light that
  // falls while the sun climbs, or jumps, makes every shadow twitch.
  it("climbs with the sun, never above it, without a jump", () => {
    fc.assert(
      fc.property(fc.double({ min: -90, max: 89.9, noNaN: true }), (sun) => {
        const here = noonLightDeg(sun);
        const next = noonLightDeg(sun + 0.1);
        expect(here).toBeLessThanOrEqual(sun + 1e-9);
        expect(next).toBeGreaterThanOrEqual(here - 1e-9);
        expect(next - here).toBeLessThan(1);
      }),
    );
  });

  // Why this matters: in the tropics the sun passes the zenith at noon and
  // changes its side within minutes; the shadows may not sweep the city.
  it("does not swing round when the sun passes near the zenith", () => {
    fc.assert(
      fc.property(
        fc.double({ min: -12, max: 12, noNaN: true }),
        fc.double({ min: 0.3, max: 12, noNaN: true }),
        (hour, off) => {
          // A sun crossing from east to west, `off` degrees south of overhead.
          const at = (deg: number) =>
            new THREE.Vector3(
              Math.tan(deg * DEG),
              1,
              Math.tan(off * DEG),
            ).normalize();
          const a = noonLightDirection(at(hour), 1);
          const b = noonLightDirection(at(hour + 0.1), 1);
          expect(a.angleTo(b) / DEG).toBeLessThan(1);
        },
      ),
    );
  });

  // Why this matters: shade is the same ground at less light. A grade that
  // went by brightness would give the shaded half of a meadow another hue.
  it("calms a colour the same at every brightness", () => {
    fc.assert(
      fc.property(
        channel,
        channel,
        channel,
        amount,
        fc.double({ min: 0.05, max: 4, noNaN: true }),
        (r, g, b, by, times) => {
          const one = new THREE.Vector3(r, g, b);
          const other = one.clone().multiplyScalar(times);
          calmGreen(one, by);
          calmGreen(other, by);
          one.multiplyScalar(times);
          other
            .toArray()
            .forEach((c, i) => expect(c).toBeCloseTo(one.toArray()[i]!, 6));
          expect(other.toArray().every((c) => c >= 0)).toBe(true);
        },
      ),
    );
  });
});
