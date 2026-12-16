import { describe, expect, it } from "vitest";
import { enuFrameAt } from "osm-h3";

import { buildCentre, clipBoxAround } from "./build-window.js";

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
