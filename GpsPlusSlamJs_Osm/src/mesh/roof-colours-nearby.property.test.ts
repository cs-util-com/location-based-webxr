/**
 * WHY THIS PROPERTY MATTERS. The map arrives cell by cell, in any order. A roof
 * whose colour depended on that would differ from visit to visit, and the
 * houses on the two sides of a cell's edge from each other.
 */

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { OsmFeatureKey, OsmTags } from "../model/osm-feature.js";
import type { BuildingVolume } from "./buildings.js";
import { enuFrameAt } from "./enu.js";
import { ROOF_KIND_TONES, roofTonesNearby } from "./roof-colours-nearby.js";

const frame = enuFrameAt({ lat: 51.5, lng: -0.1 });
const metres = fc.integer({ min: -500, max: 500 });
const roofs = fc.array(
  fc.record({
    x: metres,
    y: metres,
    colour: fc.constantFrom("red", "grey", "darkgrey", "blue", undefined),
  }),
  { minLength: 5, maxLength: 25 },
);

const LISTS: unknown[] = [undefined, ...Object.values(ROOF_KIND_TONES)];

describe("roofTonesNearby (properties)", () => {
  it("answers one of its lists, the same in any order and with roofs far off", () => {
    fc.assert(
      fc.property(roofs, fc.nat(), (all, seed) => {
        const tags = new Map<OsmFeatureKey, OsmTags>();
        const volumeAt = (
          { x, y, colour }: { x: number; y: number; colour?: string },
          id: number,
        ): BuildingVolume => {
          const feature: OsmFeatureKey = `way/${id}`;
          tags.set(feature, {
            building: "yes",
            "roof:shape": "gabled",
            ...(colour === undefined ? {} : { "roof:colour": colour }),
          });
          // All it reads of a volume.
          return {
            feature,
            footprint: [{ x, y }],
          } as unknown as BuildingVolume;
        };
        const volumes = all.map((roof, id) => volumeAt(roof as never, id));
        const far = Array.from({ length: 9 }, (_, i) =>
          volumeAt({ x: 5000 + i, y: 0, colour: "red" }, 1000 + i),
        );
        const tones = (some: readonly BuildingVolume[]) => {
          const of = roofTonesNearby(some, tags, frame);
          return volumes.map(of);
        };
        const found = tones(volumes);
        for (const list of found) expect(LISTS).toContain(list);
        const at = seed % volumes.length;
        const turned = [...volumes.slice(at), ...volumes.slice(0, at)];
        expect(tones(turned.reverse())).toEqual(found);
        expect(tones([...far, ...volumes])).toEqual(found);
      }),
      { numRuns: 200 },
    );
  });
});
