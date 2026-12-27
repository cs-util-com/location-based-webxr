/**
 * The globe's detail shader and the Osm library's ENU frame use one ruler.
 *
 * WHY: the detail texture is baked in the Osm library's `enuFrameAt` metres and
 * sampled in the globe's shader with the metres per degree the grid brings
 * (`globe-detail-region.js` takes them from `metresPerDegreeAt`; the Globe
 * package does not depend on the library). They depend on the latitude, and a
 * wrong one slides the detail against its region by a share of a percent, which
 * looks like nothing in particular. Nothing else compares the two.
 */
import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

// By file URL from the repository root, as the terrain lab's tests load
// package sources (a route URL here is invisible to the dead-code check).
const REPO = new URL("../../../", import.meta.url);
const { detailPlace } = await import(
  new URL("GpsPlusSlamJs_Globe/src/globe-detail.ts", REPO).href
);
const { enuFrameAt } = await import(
  new URL("GpsPlusSlamJs_Osm/src/mesh/enu.ts", REPO).href
);
const { metresPerDegreeAt } = await import(
  new URL("GpsPlusSlamJs_Osm/src/spatial/metres-per-degree.ts", REPO).href
);

describe("the detail's metres a degree", () => {
  it("equal the Osm frame's, north and east, from 70 S to 70 N", () => {
    for (let lat = -70; lat <= 70; lat += 10) {
      const origin = { lat, lng: 7.4 };
      const grid = {
        side: 513,
        extentM: 128_000,
        halfM: 128_000,
        metresPerDegree: metresPerDegreeAt(lat),
      };
      const at = { lat: lat + 0.02, lng: 7.43 };
      const p = enuFrameAt(origin).toEnu(at);
      const { u, v } = detailPlace(at.lat, at.lng, origin, grid);
      // From the texture back to metres in the grid.
      const spacing = (2 * grid.extentM) / (grid.side - 1);
      const metres = (t) => (t * grid.side - 0.5) * spacing - grid.extentM;
      assert.ok(Math.abs(p.y - metres(v)) < 1e-6, `north at ${lat}`);
      assert.ok(Math.abs(p.x - metres(u)) < 1e-6, `east at ${lat}`);
    }
  });
});
