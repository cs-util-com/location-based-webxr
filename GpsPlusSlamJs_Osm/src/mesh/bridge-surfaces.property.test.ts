import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { LatLng, OsmFeature } from "../model/osm-feature.js";
import { withBridgeDecks } from "./bridge-decks.js";
import { buildBridgeSurfaces } from "./bridge-surfaces.js";
import { enuFrameAt } from "./enu.js";

/**
 * WHY THESE TESTS MATTER. What a bridge looks like depends on every way beside
 * it, and a map hands those over in any order, on any layer, and with ground
 * that is not known yet under some. One vertex that is not a number can hide a
 * whole chunk of roads.
 */

const frame = enuFrameAt({ lat: 47, lng: 8 });
const at = (x: number, y: number): LatLng => frame.toLatLng({ x, y });

const lane = fc.record({
  gap: fc.double({ min: 2, max: 12, noNaN: true }),
  /** Too little for two of them to meet. */
  slant: fc.double({ min: -0.4, max: 0.4, noNaN: true }),
  layer: fc.constantFrom(undefined, "0", "1", "2"),
  highway: fc.constantFrom("residential", "footway", "primary"),
  /** Of the land it starts from; `undefined` is not known. */
  bank: fc.option(fc.double({ min: 3, max: 15, noNaN: true }), {
    nil: undefined,
    freq: 4,
  }),
});
const bridge = fc.array(lane, { minLength: 2, maxLength: 6 });
type Lanes = typeof bridge extends fc.Arbitrary<infer T> ? T : never;

function build(lanes: Lanes) {
  let y = 0;
  const placed = lanes.map(({ gap, slant, layer, highway }, i) => {
    y += gap;
    const way: OsmFeature = {
      type: "way",
      id: i + 1,
      tags: { highway, bridge: "yes", ...(layer && { layer }) },
      geometry: [at(-60, y), at(0, y + slant / 2), at(60, y + slant)],
    };
    return { way, y };
  });
  /** The land of each lane reaches half a metre to its sides. */
  const groundHeightM = (p: LatLng): number => {
    const { x, y: north } = frame.toEnu(p);
    if (Math.abs(x) < 59.9) return 0;
    const i = placed.findIndex(
      (one, k) => Math.abs(one.y + (x > 0 ? lanes[k]!.slant : 0) - north) < 0.5,
    );
    return lanes[i]?.bank ?? Number.NaN;
  };
  return {
    ways: placed.map(({ way }) => way),
    ground: { frame, groundHeightM },
  };
}

describe("the surface of any bridge", () => {
  it("has a finite height at every vertex", () => {
    fc.assert(
      fc.property(bridge, (lanes) => {
        const { ways, ground } = build(lanes);
        const meshes = buildBridgeSurfaces(ways, withBridgeDecks(ground, ways));
        for (const { mesh } of meshes) {
          expect(mesh.positions.every(Number.isFinite)).toBe(true);
        }
      }),
    );
  });

  it("lies the same in any order, and its ways meet the land where they did", () => {
    fc.assert(
      fc.property(bridge, (lanes) => {
        const { ways, ground } = build(lanes);
        const one = withBridgeDecks(ground, ways);
        const other = withBridgeDecks(ground, [...ways].reverse());
        ways.forEach((way, i) => {
          // -1 WHERE IT IS NOT KNOWN: the two have to agree on that too.
          const heights = [one, other].map(({ heightFor }) =>
            way.geometry
              .map((p) => heightFor!(way)!(p))
              .map((height) => (Number.isFinite(height) ? height : -1)),
          );
          heights[0]!.forEach((height, k) => {
            expect(heights[1]![k]).toBeCloseTo(height, 6);
          });
          expect(heights[0]![0]).toBeCloseTo(lanes[i]!.bank ?? -1, 6);
        });
      }),
    );
  });
});
