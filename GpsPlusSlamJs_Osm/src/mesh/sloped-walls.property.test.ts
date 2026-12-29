import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { OsmFeature } from "../model/osm-feature.js";
import { buildBarriers } from "./barrier-volumes.js";
import { enuFrameAt } from "./enu.js";

/**
 * WHY THIS TEST MATTERS. A corner without a number is drawn by nobody and named
 * by nobody: the wall is simply not there. A wall reads the ground at many
 * points, and a source of heights may know none, some or all of them.
 */

const frame = enuFrameAt({ lat: 47, lng: 8 });
const heights = fc.oneof(
  fc.integer({ min: -400, max: 5000 }),
  fc.constantFrom(NaN, Infinity, -Infinity),
);
const tags = fc.constantFrom<Record<string, string>>(
  { barrier: "wall" },
  { barrier: "retaining_wall" },
  { barrier: "city_wall" },
  { barrier: "wall", building: "yes" },
);

describe("a wall over any ground", () => {
  it("has a number at every corner, and its height somewhere", () => {
    fc.assert(
      fc.property(
        tags,
        fc.array(heights, { minLength: 1, maxLength: 12 }),
        (own, known) => {
          const wall: OsmFeature = {
            type: "way",
            id: 1,
            tags: own,
            // 60 m long and 2 m wide.
            geometry: [
              [0, 0],
              [60, 0],
              [60, 2],
              [0, 2],
              [0, 0],
            ].map(([x, y]) => frame.toLatLng({ x: x!, y: y! })),
          };
          const [volume] = buildBarriers([wall], {
            frame,
            groundHeightM: (p) => {
              const { x } = frame.toEnu(p);
              const at = Math.floor((Math.max(0, x) / 60) * known.length);
              return known[Math.min(at, known.length - 1)]!;
            },
          });
          const { positions } = volume!.mesh;
          expect(positions.every(Number.isFinite)).toBe(true);
          const up = [...positions].filter((_, i) => i % 3 === 1);
          expect(Math.max(...up) - Math.min(...up)).toBeGreaterThanOrEqual(
            volume!.heightM - 1e-2,
          );
        },
      ),
    );
  });
});
