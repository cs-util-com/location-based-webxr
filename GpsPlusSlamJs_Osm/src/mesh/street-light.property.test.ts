/**
 * Property tests for the points of light at night.
 *
 * WHY THIS FILE MATTERS. The lamps come from free text and from ways of any
 * shape: cut into pieces, drawn twice, running out of the fetched data. A light
 * that is no number can take the whole draw call with it, two in one place
 * shine twice as bright, and one outside the data stands on ground nobody
 * drew.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { OsmFeature } from "../model/osm-feature.js";
import { enuFrameAt } from "./enu.js";
import {
  STREET_LIGHT_STRIDE,
  buildStreetLights,
  joinStreetLights,
} from "./street-light.js";

const frame = enuFrameAt({ lat: 47, lng: 8 });
const HALF_M = 300;
const southWest = frame.toLatLng({ x: -HALF_M, y: -HALF_M });
const northEast = frame.toLatLng({ x: HALF_M, y: HALF_M });
const WINDOW = {
  south: southWest.lat,
  west: southWest.lng,
  north: northEast.lat,
  east: northEast.lng,
};
/** The distance the library keeps, less what Float32 rounds off. */
const APART_M = 24 - 0.01;

/** Also well outside the window. */
const place = fc
  .record({
    x: fc.double({ min: -500, max: 500, noNaN: true }),
    y: fc.double({ min: -500, max: 500, noNaN: true }),
  })
  .map((p) => frame.toLatLng(p));
const road = fc
  .record({
    highway: fc.constantFrom("primary", "residential", "service", "footway"),
    lit: fc.constantFrom(undefined, "yes", "no"),
    geometry: fc.array(place, { minLength: 1, maxLength: 5 }),
  })
  .map(({ highway, lit, geometry }) => ({
    type: "way",
    tags: { highway, ...(lit === undefined ? {} : { lit }) },
    geometry,
  }));
const lamp = place.map((position) => ({
  type: "node",
  tags: { highway: "street_lamp" },
  position,
}));
const features = fc
  .array(fc.oneof(road, lamp), { maxLength: 12 })
  .map((all) => all.map((f, id) => ({ ...f, id }) as unknown as OsmFeature));
const STREET = {
  type: "way",
  id: 1,
  tags: { highway: "residential" },
  geometry: [-100, 100].map((x) => frame.toLatLng({ x, y: 0 })),
} as unknown as OsmFeature;
/** A ground with holes in it. */
const heights = fc.constantFrom(0, 250, NaN);

const lightsOf = (all: OsmFeature[], heightM: number) =>
  buildStreetLights(all, {
    frame,
    window: WINDOW,
    groundHeightM: () => heightM,
  });
const listed = (data: Float32Array) =>
  Array.from({ length: data.length / STREET_LIGHT_STRIDE }, (_, i) => {
    const [x, y, z, strength, mapped] = data.subarray(i * STREET_LIGHT_STRIDE);
    return { x: x!, y: y!, z: z!, strength: strength!, mapped: mapped! };
  });
type Light = ReturnType<typeof listed>[number];

function expectSpaced(lights: readonly Light[]): void {
  lights.forEach((a, i) => {
    lights.slice(i + 1).forEach((b) => {
      if (a.mapped === 1 && b.mapped === 1) return;
      expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(APART_M);
    });
  });
}

describe("buildStreetLights, for any roads and lamps", () => {
  it("gives finite lights inside the window, the invented ones apart", () => {
    fc.assert(
      fc.property(features, heights, (all, heightM) => {
        const data = lightsOf(all, heightM);
        expect(data.length % STREET_LIGHT_STRIDE).toBe(0);
        expect(data.every(Number.isFinite)).toBe(true);
        const lights = listed(data);
        for (const { x, z, strength, mapped } of lights) {
          expect(Math.abs(x)).toBeLessThanOrEqual(HALF_M + 0.01);
          expect(Math.abs(z)).toBeLessThanOrEqual(HALF_M + 0.01);
          expect(strength).toBeGreaterThan(0);
          expect(strength).toBeLessThanOrEqual(1);
          expect([0, 1]).toContain(mapped);
        }
        expectSpaced(lights);
      }),
      // A lit street over a hole in the ground, in every run.
      { examples: [[[STREET], NaN]] },
    );
  });
});

describe("joinStreetLights, for any cells", () => {
  const shift = { x: 0, y: 0, up: 0 };

  it("keeps the spacing over all cells, whatever order they come in", () => {
    fc.assert(
      fc.property(
        fc
          .array(features, { minLength: 1, maxLength: 4 })
          .chain((cells) =>
            fc.tuple(
              fc.constant(cells),
              fc.shuffledSubarray(cells, { minLength: cells.length }),
            ),
          ),
        ([cells, shuffled]) => {
          const joined = (from: OsmFeature[][]) =>
            joinStreetLights(
              from.map((all) => ({ lights: lightsOf(all, 0), shift })),
            );
          const one = joined(cells);
          expectSpaced(listed(one));
          expect(joined(shuffled)).toEqual(one);
        },
      ),
    );
  });
});
