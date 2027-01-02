import { isDeepStrictEqual } from "node:util";

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { enuFrameAt, TERRAIN_EXTENT_M } from "osm-h3";

import { tileBounds } from "../fetch-extent.js";
import { buildArea, clipBoxAround, groundCentre } from "./build-window.js";
import { cellUnder, ringFlower } from "./cell-order.js";
import { OUTER_RING } from "./outer-heights.js";

/**
 * The box one build covers.
 *
 * WHY THESE TESTS MATTER. The box is in the key of every drawn cell, so each
 * move of it builds the whole city again. It may move only when the user comes
 * into another map cell, and must still hold all the ground that is drawn
 * around them, or a park ends in a straight line the camera can see.
 */

/**
 * Evenly spread to the limit on both sides. NOT `fc.double`: most of what it
 * draws lies next to zero, which is one place in the sea.
 */
const anyDegree = (limit: number) =>
  fc
    .integer({ min: -limit * 10_000, max: limit * 10_000 })
    .map((steps) => steps / 10_000);

describe("the build window", () => {
  const HERE = { lat: 47.0003, lng: 8.0002 };

  it("stays wherever in one map cell the user stands, and moves with the cell", () => {
    // WHY: a tap 300 m away would build all seven cells again for the same
    // picture.
    const cell = cellUnder(HERE);
    const centre = groundCentre(HERE);
    const frame = enuFrameAt(HERE);
    fc.assert(
      fc.property(
        fc.integer({ min: -3000, max: 3000 }),
        fc.integer({ min: -3000, max: 3000 }),
        (x, y) => {
          const there = frame.toLatLng({ x, y });
          const same = cellUnder(there) === cell;
          expect(isDeepStrictEqual(groundCentre(there), centre)).toBe(same);
        },
      ),
    );
  });

  it("keeps drawn ground around the user from the corner of any cell", () => {
    // WHY: the ground's fine part is centred there too. A user at a cell's
    // corner must not stand at its end, nor beyond it where the far part fails
    // to load.
    fc.assert(
      fc.property(anyDegree(75), anyDegree(175), (lat, lng) => {
        const user = { lat, lng };
        const { x, y } = enuFrameAt(user).toEnu(groundCentre(user));
        const offM = Math.max(Math.abs(x), Math.abs(y));
        expect(TERRAIN_EXTENT_M - offM).toBeGreaterThan(750);
      }),
      { numRuns: 3000 },
    );
  });

  it.each([0, 47, -33, 69])(
    "covers the drawn ground, which lies up to 34 m beside its centre, at %i°",
    (lat) => {
      const centre = { lat, lng: 8 };
      const box = clipBoxAround(centre, 2400);
      const frame = enuFrameAt(centre);
      for (const [x, y] of [
        [2434, 2434],
        [-2434, 2434],
        [2434, -2434],
        [-2434, -2434],
      ] as const) {
        const corner = frame.toLatLng({ x, y });
        expect(corner.lat).toBeLessThan(box.north);
        expect(corner.lat).toBeGreaterThan(box.south);
        expect(corner.lng).toBeLessThan(box.east);
        expect(corner.lng).toBeGreaterThan(box.west);
      }
    },
  );
});

describe("the area of a build", () => {
  it("holds the user's cell and its neighbours whole on the far ground", () => {
    // WHY: an area is cut to this box. One that ended inside the seven cells
    // would cut a wood on ground that is drawn. The size of a map
    // cell differs by more than a third from place to place, so any place.
    fc.assert(
      fc.property(
        anyDegree(75),
        // Clear of the date line, where a cell's box is no box.
        anyDegree(175),
        (lat, lng) => {
          const user = { lat, lng };
          const { clip, holdsRing } = buildArea(user, OUTER_RING.extentM);
          expect(holdsRing).toBe(true);
          for (const box of ringFlower(user).map(tileBounds)) {
            expect(box.south).toBeGreaterThanOrEqual(clip.south);
            expect(box.north).toBeLessThanOrEqual(clip.north);
            expect(box.west).toBeGreaterThanOrEqual(clip.west);
            expect(box.east).toBeLessThanOrEqual(clip.east);
          }
        },
      ),
      { numRuns: 3000 },
    );
  });

  // Why this test matters: a place without far heights must not build cells
  // that would stand beyond its ground.
  it("is the box of the ground's own size on the near ground alone", () => {
    const user = { lat: 47.0003, lng: 8.0002 };
    expect(buildArea(user, TERRAIN_EXTENT_M)).toEqual({
      clip: clipBoxAround(groundCentre(user), TERRAIN_EXTENT_M),
      holdsRing: false,
    });
  });
});
