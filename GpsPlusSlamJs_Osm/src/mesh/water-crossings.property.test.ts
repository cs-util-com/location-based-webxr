/**
 * WHY THESE PROPERTIES MATTER. A bridge is mapped in either direction, and
 * whether a pillar stands in the river must not depend on which. The stretches
 * of water are joined from one end to the other, which is easily lopsided.
 */

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { OsmFeature } from "../model/osm-feature.js";
import { uniformIn } from "../test-utils/uniform-arbitrary.js";
import { enuFrameAt } from "./enu.js";
import { waterCrossings } from "./water-crossings.js";

const frame = enuFrameAt({ lat: 40, lng: 10 });
const way = (
  tags: Record<string, string>,
  points: readonly (readonly [number, number])[],
  id: number,
): OsmFeature => ({
  type: "way",
  id,
  tags,
  geometry: points.map(([x, y]) => frame.toLatLng({ x, y })),
});

/** Banks lie at every third metre and places between: NOTHING on a limit. */
const bank = fc.integer({ min: -40, max: 40 }).map((n) => 3 * n);
const place = fc.integer({ min: -40, max: 40 }).map((n) => 3 * n + 1);
const areas = fc
  .array(fc.tuple(bank, bank), { maxLength: 6 })
  .map((all) => all.filter(([a, b]) => a !== b));
/** A coast and whether it runs north, with the sea on its right. */
const coasts = fc.uniqueArray(fc.tuple(bank, fc.boolean()), {
  maxLength: 3,
  selector: ([x]) => x,
});

describe("waterCrossings (properties)", () => {
  it("holds the place, and is mirrored where the bridge is turned round", () => {
    fc.assert(
      fc.property(
        areas,
        coasts,
        place,
        uniformIn(-1.3, 1.3),
        (rivers, shores, x, turn) => {
          const features = [
            ...rivers.map(([a, b], i) =>
              way(
                { natural: "water" },
                [
                  [a, -900],
                  [b, -900],
                  [b, 900],
                  [a, 900],
                  [a, -900],
                ],
                i,
              ),
            ),
            ...shores.map(([at, isNorth], i) =>
              way(
                { natural: "coastline" },
                isNorth
                  ? [
                      [at, -900],
                      [at, 900],
                    ]
                  : [
                      [at, 900],
                      [at, -900],
                    ],
                100 + i,
              ),
            ),
          ];
          const crossingAt = waterCrossings(features, frame);
          const along = { x: Math.cos(turn), y: Math.sin(turn) };
          const ahead = crossingAt({ x, y: 3 }, along);
          const back = crossingAt({ x, y: 3 }, { x: -along.x, y: -along.y });
          const isInRiver = rivers.some(
            ([a, b]) => Math.min(a, b) < x && x < Math.max(a, b),
          );
          expect(isInRiver && ahead === undefined).toBe(false);
          expect(back === undefined).toBe(ahead === undefined);
          if (ahead === undefined || back === undefined) return;
          expect(ahead[0]).toBeLessThanOrEqual(0);
          expect(ahead[1]).toBeGreaterThanOrEqual(0);
          expect(back[0]).toBeCloseTo(-ahead[1], 6);
          expect(back[1]).toBeCloseTo(-ahead[0], 6);
        },
      ),
      { numRuns: 500 },
    );
  });
});
