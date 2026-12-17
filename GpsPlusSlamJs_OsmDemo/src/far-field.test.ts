/**
 * WHY THESE TESTS MATTER (W21, R4-16). The far plane and the haze are two
 * numbers that only make sense together, and getting their relationship wrong
 * fails in a way that looks intentional: haze that ends beyond the far plane
 * means geometry pops out of existence un-faded, and haze in the wrong colour
 * means a grey band hanging in front of the sky. Both read as "that is just how
 * it looks" rather than as a mistake.
 *
 * The class itself needs a `WebGLRenderer` and cannot be constructed here, so
 * these assert the constants and their relationship — which is the whole of what
 * can be wrong without a GPU.
 */

import { describe, expect, it } from "vitest";

import { FAR_PLANE_M, FOG_NEAR_M, groundPositionFor } from "./building-view.js";
import { OUTER_RING } from "./worker/outer-heights.js";
import { TERRAIN_EXTENT_M } from "osm-h3";
import { HAZE_START_RATIO } from "./atmosphere-rig.js";
import {
  DEFAULT_RENDER_MULTIPLIER,
  renderDistanceFor,
} from "./render-distance.js";

describe("the far field", () => {
  it("starts the haze INSIDE the far plane", () => {
    // Otherwise geometry crosses the far plane with no fade at all and simply
    // vanishes — the wall the haze exists to prevent.
    expect(FOG_NEAR_M).toBeLessThan(FAR_PLANE_M);
    expect(FOG_NEAR_M).toBeGreaterThan(0);
  });

  it("leaves enough distance for the fade to read as distance", () => {
    // A haze band a few metres deep is a hard edge with extra steps.
    expect(FAR_PLANE_M - FOG_NEAR_M).toBeGreaterThan(200);
  });

  it("keeps the 1x view inside the near ground", () => {
    // THE INVARIANT THAT REPLACES A HARD-CODED CEILING (W5, DEC-R5-3). This test
    // used to assert `FAR_PLANE_M < 2000` — a round-4 guard whose reasoning was
    // "4000 put every building in a res-7 fetch tile inside the frustum". W20's
    // per-chunk meshes changed that trade: the frustum now culls, so drawing
    // distance costs what is visible rather than everything fetched. What still
    // binds is the GROUND, which simply ends.
    //
    // RE-EXPRESSED AGAINST THE CAMERA, NOT THE ORIGIN (round 5B). The comparison
    // is unchanged, but what it MEANS was not: while the plane sat permanently
    // at the scene origin, "the ground reaches as far as the camera can see" and
    // "the extent is at least the far plane" were only the same statement
    // because the camera sat at the origin too. Once the frame was fixed and the
    // user could walk away from it, this assertion would have kept passing while
    // the invariant it names was false — the plan's example of a test that
    // passes for the wrong reason.
    //
    // What restores the equivalence is a real change rather than a rewording:
    // the ground plane now FOLLOWS the sampled window, which is centred on the
    // user, and `recentreOn` puts the orbit target on the user as well. So the
    // default view is centred on the plane's own centre again, and the distance
    // from the camera to the nearest edge is `TERRAIN_EXTENT_M`.
    //
    // This is the 1x baseline only. The default view draws twice as far and has
    // the test below.
    expect(FAR_PLANE_M).toBeLessThanOrEqual(TERRAIN_EXTENT_M);
    // The lower end of the trade is unchanged: 300 is what the AR apps in this
    // workspace use and would cut the desktop view off at the knees.
    expect(FAR_PLANE_M).toBeGreaterThan(300);
  });

  it("reaches the far plane at the DEFAULT distance, with the far ground", () => {
    // WHY THIS TEST MATTERS. The page draws 4800 m, and the near heights alone
    // end at 2400 m, so the city's outer cells stood on nothing. With the far
    // ground everything the default view draws has ground under it. Anyone who
    // shortens that ground or raises the default has to meet this line.
    const defaultFarM = renderDistanceFor(DEFAULT_RENDER_MULTIPLIER).farPlaneM;
    expect(defaultFarM).toBeGreaterThan(TERRAIN_EXTENT_M);
    expect(defaultFarM).toBeLessThanOrEqual(OUTER_RING.extentM);
  });

  it("starts the DEFAULT distance haze on the ground", () => {
    // Haze that begins where the ground has already ended hides nothing: the
    // edge shows as a hard line, as it did while the ground ended at 2400 m.
    const { farPlaneM } = renderDistanceFor(DEFAULT_RENDER_MULTIPLIER);
    expect(farPlaneM * HAZE_START_RATIO).toBeLessThan(OUTER_RING.extentM);
    // The 1x baseline fades inside the near ground.
    expect(FOG_NEAR_M).toBeLessThan(TERRAIN_EXTENT_M);
  });

  it("keeps the ground centred on the user, which is what makes that true", () => {
    // WHY THIS TEST MATTERS. The assertion above is only about constants, and
    // constants cannot notice that the plane stopped being under the camera.
    // This is the half that can: `BuildingView.setTerrain` positions the plane at
    // the field's `centreEnu`, and the field is sampled around the user — so the
    // camera-to-edge distance stays `TERRAIN_EXTENT_M` however far the user has
    // walked from the scene anchor.
    //
    // Asserted through `groundPositionFor`, the function the view actually
    // calls, because `BuildingView` itself needs a `WebGLRenderer` that jsdom
    // cannot provide. Asserting the arithmetic inline here instead would be a
    // test that proves only its own restatement — the very failure mode this
    // case was written to remove.
    for (const walked of [0, 500, 2_400, 4_999]) {
      const centreEnu = { x: walked, y: -walked / 2 };
      const placed = groundPositionFor(centreEnu);

      // ENU (x, y) becomes scene (x, 0, -y): the plane's centre IS the window's.
      expect(placed).toEqual({ x: centreEnu.x, y: 0, z: -centreEnu.y });
      // So the camera, which `recentreOn` puts on the user, is the same distance
      // from the nearest edge however far the user has walked.
      const reach = placed.x + TERRAIN_EXTENT_M - centreEnu.x;
      expect(reach).toBe(TERRAIN_EXTENT_M);
      expect(reach).toBeGreaterThanOrEqual(FAR_PLANE_M);
    }
  });

  it("hazes before the ground can run out", () => {
    // Fog that starts beyond the terrain's own edge would fade nothing: the
    // ground would already have ended in clear air. This is the specific way
    // raising the far plane alone goes wrong, and the reason DEC-R5-3 moves
    // three constants together instead of one.
    expect(FOG_NEAR_M).toBeLessThan(TERRAIN_EXTENT_M);
  });

  // "hazes towards the sky's HORIZON colour" lived here and could only check
  // that a constant was a colour, because the fog colour WAS a constant. It
  // now follows the sky at every sun change, and that is tested where it
  // happens: atmosphere-rig.test.ts.
});
