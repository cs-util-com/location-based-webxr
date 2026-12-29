/**
 * WHY THESE PROPERTIES MATTER. Items look up only the lines in the squares
 * around them. A line missed at the edge of a square turns a bench the wrong
 * way, and nothing fails: only the slow search beside it can tell.
 */

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { OsmFeature } from "../model/osm-feature.js";
import { uniformIn } from "../test-utils/uniform-arbitrary.js";
import { enuFrameAt, type EnuPoint } from "./enu.js";
import { FACING_REACH_M, facingYaws, normalYaw } from "./facing.js";

const frame = enuFrameAt({ lat: 49.41, lng: 8.69 });
/** Closer than this an item stands on the path, metres. */
const ON_PATH_M = 0.3;

const point = fc.record({
  x: uniformIn(-45, 45),
  y: uniformIn(-45, 45),
});
const step = uniformIn(-15, 15);
/** SHORT PIECES: a long one runs through every square around an item. */
const lines = fc.array(
  fc
    .tuple(
      point,
      fc.array(fc.tuple(step, step), { minLength: 1, maxLength: 3 }),
    )
    .map(([from, steps]) => {
      const line = [from];
      for (const [x, y] of steps) {
        const last = line.at(-1)!;
        line.push({ x: last.x + x, y: last.y + y });
      }
      return line;
    }),
  { maxLength: 8 },
);

/** From `p` to the nearest place on a segment, straight from the definition. */
function towards(p: EnuPoint, a: EnuPoint, b: EnuPoint): EnuPoint {
  const [x, y] = [b.x - a.x, b.y - a.y];
  const share = ((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y || 1);
  const t = Math.min(1, Math.max(0, share));
  return { x: a.x + t * x - p.x, y: a.y + t * y - p.y };
}

describe("facingYaws (properties)", () => {
  it("turns each item as trying every line would", () => {
    fc.assert(
      fc.property(
        lines,
        fc.array(point, { minLength: 1, maxLength: 5 }),
        (drawn, places) => {
          const paths = drawn.map((line, id): OsmFeature => ({
            type: "way",
            id,
            tags: { highway: "footway" },
            geometry: line.map((p) => frame.toLatLng(p)),
          }));
          const segments = drawn.flatMap((line) => {
            const ring = line.map((p) => frame.toEnu(frame.toLatLng(p)));
            return ring.slice(1).map((b, i) => [ring[i]!, b] as const);
          });
          const items = places.map((position) => ({
            position,
            kind: "amenity=bench",
          }));
          facingYaws(items, paths, frame).forEach((yaw, i) => {
            const ways = segments.map(([a, b]) => towards(places[i]!, a, b));
            const far = ways.map(({ x, y }) => Math.hypot(x, y));
            const least = Math.min(...far);
            // EXACTLY AT A LIMIT the last bit decides.
            fc.pre(
              [ON_PATH_M, FACING_REACH_M].every(
                (limit) => Math.abs(least - limit) > 1e-6,
              ),
            );
            const isNear = least <= FACING_REACH_M && least >= ON_PATH_M;
            expect(yaw !== undefined).toBe(isNear);
            if (yaw === undefined) return;
            // Of two lines equally near either one will do.
            const front = { x: -Math.sin(yaw), y: Math.cos(yaw) };
            const isNearest = ways.some(
              ({ x, y }, k) =>
                far[k]! < least + 1e-6 &&
                Math.hypot(x / far[k]! - front.x, y / far[k]! - front.y) < 1e-4,
            );
            expect(isNearest && yaw >= 0 && yaw < 2 * Math.PI).toBe(true);
          });
        },
      ),
      { numRuns: 500 },
    );
  });

  it("gives any yaw as the same turn in [0, 2 pi)", () => {
    fc.assert(
      fc.property(fc.double({ min: -1e6, max: 1e6, noNaN: true }), (yaw) => {
        const turn = normalYaw(yaw);
        expect(turn).toBeGreaterThanOrEqual(0);
        expect(turn).toBeLessThan(2 * Math.PI);
        expect(Math.cos(turn - yaw)).toBeCloseTo(1, 9);
      }),
      { numRuns: 1000 },
    );
  });
});
