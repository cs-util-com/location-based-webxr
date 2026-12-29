/**
 * WHY THIS PROPERTY MATTERS. Two map cells hold the same tunnel with their
 * features in another order, and each draws its mouths: where the two disagree,
 * a gate stands in a ramp.
 */

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { LatLng, OsmFeature } from "../model/osm-feature.js";
import { enuFrameAt } from "./enu.js";
import { buildTunnelMouths, tunnelEnds } from "./tunnel-mouths.js";

const frame = enuFrameAt({ lat: 34, lng: -118 });

/** Few places, so that streets and tunnels meet, some too near for two ramps. */
const place = fc.record({
  x: fc.integer({ min: 0, max: 3 }).map((n) => 15 * n),
  y: fc.integer({ min: 0, max: 1 }).map((n) => 60 * n),
});
const TAGS: readonly Readonly<Record<string, string>>[] = [
  { highway: "secondary" },
  { highway: "secondary", tunnel: "yes", layer: "-1" },
  { railway: "rail" },
  { railway: "rail", tunnel: "yes", layer: "-1" },
  { highway: "footway" },
  { building: "yes" },
];
const features = fc
  .array(
    fc.tuple(
      fc.constantFrom(...TAGS),
      fc.array(place, { minLength: 2, maxLength: 3 }),
    ),
    { minLength: 1, maxLength: 12 },
  )
  .map((all) =>
    all.map(([tags, line], id): OsmFeature => ({
      type: "way",
      id,
      tags,
      geometry: line.map((p) => frame.toLatLng(p)),
    })),
  );

describe("buildTunnelMouths (properties)", () => {
  it("builds the same whole mouths in any order, one per end at most", () => {
    fc.assert(
      fc.property(
        features.chain((all) =>
          fc.tuple(
            fc.constant(all),
            fc.shuffledSubarray(all, { minLength: all.length }),
          ),
        ),
        fc.constantFrom(0, 0.05, 0.3),
        ([all, shuffled], slope) => {
          const groundHeightM = (p: LatLng) => 5 + slope * frame.toEnu(p).x;
          const mouthsOf = (some: readonly OsmFeature[]) =>
            buildTunnelMouths(some, { frame, groundHeightM });
          const mouths = mouthsOf(all);
          expect(mouths.length).toBeLessThanOrEqual(
            tunnelEnds(all, frame).length,
          );
          for (const { frame: rim, dark } of mouths) {
            for (const { positions, normals } of [rim, dark]) {
              expect(positions.length).toBeGreaterThan(0);
              expect([...positions, ...normals].every(Number.isFinite)).toBe(
                true,
              );
            }
          }
          const texts = (some: readonly OsmFeature[]) =>
            mouthsOf(some)
              .map(({ feature, frame: rim, dark }) =>
                JSON.stringify([
                  feature,
                  [...rim.positions],
                  [...dark.positions],
                ]),
              )
              .sort();
          expect(texts(shuffled)).toEqual(texts(all));
        },
      ),
      { numRuns: 500 },
    );
  });
});
