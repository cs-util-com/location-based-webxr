import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { OsmFeature } from "../model/osm-feature.js";
import { enuFrameAt } from "./enu.js";
import { buildWaterSurface } from "./water-surface.js";

const frame = enuFrameAt({ lat: -23, lng: -43 });
const BOX = { minX: -120, minY: -120, maxX: 120, maxY: 120 };

/** A star round a point: any number of corners, never crossing itself. */
const star = fc
  .record({
    x: fc.double({ min: -60, max: 60, noNaN: true }),
    y: fc.double({ min: -60, max: 60, noNaN: true }),
    radii: fc.array(fc.double({ min: 2, max: 55, noNaN: true }), {
      minLength: 3,
      maxLength: 24,
    }),
  })
  .map(({ x, y, radii }) =>
    radii.map((r, i) => {
      const angle = (2 * Math.PI * i) / radii.length;
      return { x: x + r * Math.cos(angle), y: y + r * Math.sin(angle) };
    }),
  );

const areaOf = (ring: readonly { x: number; y: number }[]): number =>
  ring.reduce((sum, p, i) => {
    const q = ring[(i + 1) % ring.length]!;
    return sum + (p.x * q.y - q.x * p.y) / 2;
  }, 0);

/**
 * How far a shared corner may lie from the one it stands for: the surface
 * joins corners that are equal to the millimetre, east and north.
 */
const WELD_M = Math.SQRT2 * 1e-3;

describe("buildWaterSurface (properties)", () => {
  // Why this test matters: a side lost at one square's corner fills or empties
  // that square, a black hole in a river that no single example shows.
  it("covers any area exactly", () => {
    fc.assert(
      fc.property(star, (ring) => {
        const line = ring.map((p) => frame.toLatLng(p));
        const pond = {
          type: "way",
          id: 1,
          tags: { natural: "water" },
          geometry: [...line, line[0]!],
        } as OsmFeature;
        const { positions, indices } = buildWaterSurface([pond], {
          frame,
          grid: undefined,
          box: BOX,
        });
        let sum = 0;
        for (let i = 0; i < indices.length; i += 3) {
          const corners = [0, 1, 2].map((k) => {
            const at = indices[i + k]! * 3;
            return { x: positions[at]!, y: -positions[at + 2]! };
          });
          const area = areaOf(corners);
          const longest = Math.max(
            ...corners.map((p, k) => {
              const q = corners[(k + 1) % 3]!;
              return Math.hypot(q.x - p.x, q.y - p.y);
            }),
          );
          // A sliver thinner than the weld may turn over, nothing wider: the
          // limit is a width, since a sliver's area grows with its length.
          expect((2 * area) / longest).toBeGreaterThanOrEqual(-WELD_M);
          sum += area;
        }
        expect(Math.abs(sum - areaOf(ring))).toBeLessThan(0.5);
      }),
    );
  });
});
