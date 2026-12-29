import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { LatLng, OsmFeature } from "../model/osm-feature.js";
import { withBridgeDecks } from "./bridge-decks.js";
import { levelEnds, type BridgeLine } from "./bridge-ends.js";
import { enuFrameAt } from "./enu.js";

/**
 * WHY THESE TESTS MATTER. The map lists its ways in any order, and two cells of
 * it list the same ways differently: a bridge whose ends depended on that would
 * have a step where two cells meet. And an end that sank would leave the land it
 * comes from.
 */

const frame = enuFrameAt({ lat: 47, lng: 8 });
const at = (x: number, y: number): LatLng => frame.toLatLng({ x, y });
type Way = Extract<OsmFeature, { type: "way" }>;

const tags = fc.constantFrom<Record<string, string>>(
  { highway: "residential", bridge: "yes" },
  { highway: "footway", bridge: "yes" },
  { highway: "secondary", bridge: "yes", layer: "2" },
  { railway: "tram", bridge: "yes" },
  { railway: "rail", bridge: "yes" },
);

describe("the ends of one bridge", () => {
  const line = fc
    .record({
      tags,
      x: fc.integer({ min: -6, max: 6 }),
      y: fc.integer({ min: -12, max: 12 }),
      degrees: fc.integer({ min: -90, max: 90 }),
    })
    .map(({ tags, x, y, degrees }): BridgeLine => {
      const turn = (degrees * Math.PI) / 180;
      const far = { x: x + 50 * Math.cos(turn), y: y + 50 * Math.sin(turn) };
      const geometry = [at(x, y), at(far.x, far.y)];
      return {
        way: { type: "way", id: 1, tags, geometry },
        line: [
          { p: { x, y }, joint: geometry[0] },
          { p: far, joint: undefined },
        ],
      };
    });
  const pairsOf = (lines: readonly BridgeLine[]) =>
    levelEnds(lines)
      .map((pair) =>
        pair
          .map(({ lat, lng }) => `${lat},${lng}`)
          .sort()
          .join(" "),
      )
      .sort();

  it("are the same pairs in any order of the ways", () => {
    fc.assert(
      fc.property(
        fc
          .array(line, { minLength: 2, maxLength: 8 })
          .chain((lines) =>
            fc.tuple(
              fc.constant(lines),
              fc.shuffledSubarray(lines, { minLength: lines.length }),
            ),
          ),
        ([lines, shuffled]) => {
          expect(pairsOf(shuffled)).toEqual(pairsOf(lines));
        },
      ),
      { numRuns: 500 },
    );
  });

  it("only rise when another way lies beside them", () => {
    /** A river from 0 to 100, and the land before it slopes down to it. */
    const ground = (fall: number) => (position: LatLng) => {
      const { x } = frame.toEnu(position);
      if (x > 0.1 && x < 99.9) return 0;
      return 10 - fall * Math.max(0, Math.min(1, (x + 25) / 25));
    };
    const across = (own: Record<string, string>, y: number, id: number) => {
      const { bridge: _, ...onLand } = own;
      const piece = (k: number, t: typeof own, a: number, b: number): Way => ({
        type: "way",
        id: id + k,
        tags: t,
        geometry: [at(a, y), at(b, y)],
      });
      return [
        piece(0, onLand, -200, 0),
        piece(1, own, 0, 100),
        piece(2, onLand, 100, 200),
      ];
    };
    let raised = 0;
    fc.assert(
      fc.property(
        tags,
        tags,
        fc.integer({ min: 1, max: 12 }),
        fc.integer({ min: 0, max: 6 }),
        (one, other, gap, fall) => {
          const road = across(one, 0, 1);
          const both = [...road, ...across(other, gap, 11)];
          const plain = { frame, groundHeightM: ground(fall) };
          const endIn = (all: readonly OsmFeature[]) =>
            withBridgeDecks(plain, all).heightFor!(road[1]!)!(at(0, 0));
          const [alone, beside] = [endIn(road), endIn(both)];
          expect(beside).toBeGreaterThanOrEqual(alone - 1e-6);
          if (beside > alone + 0.1) raised += 1;
        },
      ),
      // A tram in a road at a steep bank, so that one end does rise.
      {
        examples: [
          [
            { highway: "residential", bridge: "yes" },
            { railway: "tram", bridge: "yes" },
            2,
            6,
          ],
        ],
      },
    );
    // Else no way ever lay beside another, and nothing was tested.
    expect(raised).toBeGreaterThan(0);
  });
});
