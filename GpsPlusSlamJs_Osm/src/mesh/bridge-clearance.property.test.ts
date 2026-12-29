/**
 * WHY THIS PROPERTY MATTERS. Decks and streets are compared by squares. A
 * crossing missed at the edge of a square leaves a train standing on a street,
 * and only the search through every pair can tell.
 */

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { LatLng, OsmFeature } from "../model/osm-feature.js";
import { uniformIn } from "../test-utils/uniform-arbitrary.js";
import { clearancesOf } from "./bridge-clearance.js";
import { enuFrameAt, type EnuPoint } from "./enu.js";

const frame = enuFrameAt({ lat: 47, lng: 8 });
type Way = Extract<OsmFeature, { type: "way" }>;

/** Over several squares of 60 m. */
const metres = uniformIn(-100, 100);
const step = uniformIn(-50, 50);
/** SHORT PIECES: two long ones share many squares, and one missed is no loss. */
const ways = fc
  .array(
    fc
      .tuple(
        metres,
        metres,
        fc.array(fc.tuple(step, step), { minLength: 1, maxLength: 3 }),
      )
      .map(([x, y, steps]) => {
        const line = [{ x, y }];
        for (const [east, north] of steps) {
          const last = line.at(-1)!;
          line.push({ x: last.x + east, y: last.y + north });
        }
        return line;
      }),
    { maxLength: 8 },
  )
  .map((lines) =>
    lines.map((line, id): Way => ({
      type: "way",
      id,
      tags: {},
      geometry: line.map((p) => frame.toLatLng(p)),
    })),
  );

/** On which side of a line a point lies; near 0 it is on it. */
const side = (a: EnuPoint, b: EnuPoint, p: EnuPoint): number =>
  (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);

const segmentsOf = (all: readonly Way[]) =>
  all.flatMap(({ geometry }) =>
    geometry.slice(1).map((b, i) => [geometry[i]!, b] as const),
  );

describe("clearancesOf (properties)", () => {
  it("lifts both ends of every piece that crosses a street, and no other", () => {
    const ground = ({ lat }: LatLng): number => (lat - 47) * 1000;
    fc.assert(
      fc.property(ways, ways, (decks, streets) => {
        const expected = new Set<LatLng>();
        for (const deck of segmentsOf(decks)) {
          const [a, b] = deck.map((p) => frame.toEnu(p)) as [EnuPoint, EnuPoint]; // prettier-ignore
          for (const street of segmentsOf(streets)) {
            const [c, d] = street.map((p) => frame.toEnu(p)) as [EnuPoint, EnuPoint]; // prettier-ignore
            const sides = [side(a, b, c), side(a, b, d), side(c, d, a), side(c, d, b)]; // prettier-ignore
            // A CORNER ON A LINE falls on either side by its last bit.
            fc.pre(sides.every((value) => Math.abs(value) > 1e-3));
            const [s, t, u, v] = sides.map((value) => value > 0);
            if (s !== t && u !== v) deck.forEach((end) => expected.add(end));
          }
        }
        const found = clearancesOf(decks, streets, {
          frame,
          groundHeightM: ground,
        });
        expect(new Set(found.map(({ at }) => at))).toEqual(expected);
        const heights = streets.flatMap(({ geometry }) => geometry).map(ground);
        for (const { height } of found) {
          expect(height).toBeGreaterThan(Math.min(...heights) + 4.4);
          expect(height).toBeLessThan(Math.max(...heights) + 4.6);
        }
      }),
      { numRuns: 500 },
    );
  });
});
