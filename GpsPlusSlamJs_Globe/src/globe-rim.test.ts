import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { GLOBE_RIM_GLSL, RIM, rimColour, rimGivesWay } from "./globe-rim.js";
import { GLOBE_SKY } from "./globe-sky.js";

const channel = fc.double({ min: 0, max: 60, noNaN: true });
const colour = fc.tuple(channel, channel, channel);

describe("the Earth's rim at a low sun", () => {
  // Why this test matters: the tone curve turns every channel white that is
  // brighter than it can show. The air beside the sun is, by many times, so
  // the rim was a wide white band. Whatever the air's light, the band stays
  // under that brightness and keeps its hue.
  it("stays under the brightness that turns white, in its own hue", () => {
    fc.assert(
      fc.property(
        colour,
        fc.double({ min: 0.2, max: 3, noNaN: true }),
        (c, most) => {
          const held = rimColour(c, most);
          expect(Math.max(...held)).toBeLessThanOrEqual(most * (1 + 1e-12));
          const k = Math.max(...held) / Math.max(...c, 1e-12);
          held.forEach((v, i) => expect(v).toBeCloseTo(c[i]! * k, 9));
        },
      ),
    );
  });

  // Why this test matters: the band has to stay brightest beside the sun and
  // run into the blue above it without an edge.
  it("leaves dim air alone and never turns brighter air darker", () => {
    expect(rimColour([0.1, 0.2, 0.3], RIM.most)).toEqual([0.1, 0.2, 0.3]);
    let last = 0;
    for (let peak = 0; peak < 20; peak += 0.01) {
      const now = rimColour([peak / 2, peak, 0], RIM.most)[1];
      expect(now).toBeGreaterThanOrEqual(last - 1e-12);
      expect(now - last).toBeLessThanOrEqual(0.0101);
      last = now;
    }
  });

  // Why this test matters: the sun lies behind the air. Made to give way like a
  // cloud, it was a pale violet disc in place of a white one. Beyond its glow
  // the band has to keep its colour, so the clouds there still give way.
  it("lets the sun's disc shine through, and nothing beside it", () => {
    const radius = (GLOBE_SKY.sunDiameterDeg / 2) * (Math.PI / 180);
    const at = (radii: number) => rimGivesWay(Math.cos(radii * radius));
    expect(at(0)).toBe(0);
    expect(at(1.1)).toBe(0);
    expect(at(1.75)).toBeGreaterThan(0.3);
    expect(at(1.75)).toBeLessThan(0.7);
    expect(at(2.1)).toBe(1);
    expect(rimGivesWay(-1)).toBe(1);
    expect(GLOBE_RIM_GLSL).toContain(
      "float globeRimGivesWay( float cosToSun )",
    );
  });

  it("refuses no brightness at all, and is the shader's formula", () => {
    expect(() => rimColour([1, 1, 1], 0)).toThrow(RangeError);
    expect(GLOBE_RIM_GLSL).toContain(
      "return colour * ( ( most - room * exp( ( from - peak ) / room ) ) / peak );",
    );
  });
});
