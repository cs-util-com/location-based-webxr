/**
 * Why these tests matter: points lie close together on a small figure. A press
 * that takes another point than the nearest, or a finger that misses what a
 * mouse would take, cannot be told from a page that is broken.
 */
import { assert, boolean, integer, property, record, tuple } from "fast-check";
import { expect, it } from "vitest";
import { POINTS, type SpotName } from "../../theater/skeleton";
import type { Place } from "./canvas-view";
import { skeletonHit } from "./point-hit";

const place = record({
  x: integer({ min: 0, max: 200 }),
  y: integer({ min: 0, max: 200 }),
});
const figure = tuple(...POINTS.map(() => place)).map(
  (places) =>
    new Map<SpotName, Place>(POINTS.map((name, i) => [name, places[i]!])),
);

it("takes the nearest point in reach, and a limb only where there is none", () => {
  assert(
    property(figure, place, boolean(), (points, at, isTouch) => {
      const pxOf = ({ x, y }: { x: number; y: number }): number =>
        Math.hypot(x - at.x, y - at.y);
      const nearestPx = Math.min(...[...points.values()].map(pxOf));
      const hit = skeletonHit(points, at, isTouch);
      const isInReach = nearestPx <= (isTouch ? 28 : 14);
      const hitPx = hit?.is === "point" ? pxOf(points.get(hit.name)!) : null;
      expect(hitPx).toBe(isInReach ? nearestPx : null);
    }),
  );
});

it("hits something with a finger wherever a mouse does", () => {
  assert(
    property(figure, place, (points, at) => {
      if (skeletonHit(points, at, false) === null) return;
      expect(skeletonHit(points, at, true)).not.toBeNull();
    }),
  );
});
