import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { OsmFeature, OsmTags } from "../model/osm-feature.js";
import { landWay, paintLand } from "../test-utils/land.js";
import { BARE_GROUND } from "./bare-ground.js";

const TAGS: readonly OsmTags[] = [
  { landuse: "residential" },
  { landuse: "farmland" },
  { natural: "bare_rock" },
  { building: "house" },
  { highway: "path" },
  { highway: "track", surface: "dirt" },
];
const metre = fc.integer({ min: -100, max: 100 });
const features = fc
  .array(
    fc.record({
      tags: fc.constantFrom(...TAGS),
      points: fc.array(fc.tuple(metre, metre), { minLength: 1, maxLength: 6 }),
      isClosed: fc.boolean(),
    }),
    { minLength: 1, maxLength: 8 },
  )
  .map((ways) =>
    ways.map(({ tags, points, isClosed }, i): OsmFeature =>
      landWay(i + 1, tags, isClosed ? [...points, points[0]!] : points),
    ),
  );

describe("naturalGroundDetail", () => {
  // Why this test matters: map data holds crossed rings, single points and
  // doubled corners; whatever comes, every texel has a byte of a known kind
  // and the same town looks the same at the next visit and in another order.
  it("takes any shapes, and gives the same for the same town", () => {
    const meadow = landWay(99, { landuse: "meadow" }, [
      [-90, -90],
      [90, -90],
      [0, 90],
      [-90, -90],
    ]);
    const paint = (list: readonly OsmFeature[]) => paintLand([meadow, ...list]);
    fc.assert(
      fc.property(features, (list) => {
        const tint = paint(list);
        expect(tint.detail).toHaveLength(tint.classes.length);
        expect(Math.max(...tint.classes)).toBeLessThanOrEqual(
          BARE_GROUND.earth,
        );
        const again = paint([...list].reverse());
        expect(again.detail).toEqual(tint.detail);
      }),
      { numRuns: 60 },
    );
  });
});
