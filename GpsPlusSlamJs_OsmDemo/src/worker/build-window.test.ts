import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { enuFrameAt, TERRAIN_EXTENT_M } from "osm-h3";

import { tileBounds } from "../fetch-extent.js";
import { buildArea, buildCentre, clipBoxAround } from "./build-window.js";
import { ringFlower } from "./cell-order.js";
import { OUTER_RING } from "./outer-heights.js";

/**
 * The box one build covers.
 *
 * WHY THESE TESTS MATTER. The box must reach every edge of the drawn ground
 * from wherever inside its bucket the user stands, or a park ends in a
 * straight line the camera can see; and it must not follow each step, or each
 * step rebuilds the city.
 */

describe("the build window", () => {
  it("stays put for a step and moves with a walk", () => {
    expect(buildCentre({ lat: 47.0001, lng: 8.0002 })).toEqual(
      buildCentre({ lat: 47, lng: 8 }),
    );
    expect(buildCentre({ lat: 47.001, lng: 8 })).not.toEqual(
      buildCentre({ lat: 47, lng: 8 }),
    );
    expect(buildCentre({ lat: 47, lng: 8.001 })).not.toEqual(
      buildCentre({ lat: 47, lng: 8 }),
    );
  });

  it.each([0, 47, -33, 69])(
    "covers the drawn ground around the user from a bucket's corner at %i°",
    (lat) => {
      // Just inside the corner of the bucket.
      const user = { lat: lat + 0.000499, lng: 8.000499 };
      const box = clipBoxAround(buildCentre(user), 2400);
      const frame = enuFrameAt(user);
      for (const [x, y] of [
        [2400, 2400],
        [-2400, 2400],
        [2400, -2400],
        [-2400, -2400],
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
    // would cut a wood on ground that is drawn, and would move the paint's
    // picture, which is then made again, with every 111 m. The size of a map
    // cell differs by more than a third from place to place, so any place.
    fc.assert(
      fc.property(
        fc.double({ min: -75, max: 75, noNaN: true }),
        // Clear of the date line, where a cell's box is no box.
        fc.double({ min: -175, max: 175, noNaN: true }),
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
      clip: clipBoxAround(buildCentre(user), TERRAIN_EXTENT_M),
      holdsRing: false,
    });
  });
});
