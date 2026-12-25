/**
 * `world-over-place.ts`: the way out ends over the place.
 *
 * Why these tests matter: a view tilted by 50 degrees and zoomed out to the
 * whole Earth ended over another country, and nothing led back to the place
 * by eye. The turn must also leave no trace near the ground, or zooming in
 * would not come back to the same view.
 */
import { describe, expect, it } from "vitest";
import { PerspectiveCamera, Vector3 } from "three";

import {
  createOverPlace,
  overPlaceShare,
  WORLD_OVER_PLACE as RULE,
} from "./world-over-place.js";

const TARGET = new Vector3(120, 0, -40);

/** A camera `distanceM` from the target, `tiltDeg` from straight above. */
function cameraAt(distanceM: number, tiltDeg: number, yawDeg = 30) {
  const camera = new PerspectiveCamera();
  const tilt = (tiltDeg * Math.PI) / 180;
  const yaw = (yawDeg * Math.PI) / 180;
  camera.position
    .set(
      Math.sin(tilt) * Math.sin(yaw),
      Math.cos(tilt),
      Math.sin(tilt) * Math.cos(yaw),
    )
    .multiplyScalar(distanceM)
    .add(TARGET);
  camera.lookAt(TARGET);
  return camera;
}

const tiltOf = (camera: PerspectiveCamera) =>
  (camera.position
    .clone()
    .sub(TARGET)
    .angleTo(new Vector3(0, 1, 0)) *
    180) /
  Math.PI;

describe("overPlaceShare", () => {
  it("is 0 near, 1 far, and has no step between", () => {
    expect(overPlaceShare(0)).toBe(0);
    expect(overPlaceShare(RULE.fromM)).toBe(0);
    expect(overPlaceShare(RULE.toM)).toBe(1);
    let before = 0;
    for (let m = RULE.fromM; m <= RULE.toM; m *= 1.02) {
      const now = overPlaceShare(m);
      expect(now).toBeGreaterThanOrEqual(before);
      expect(now - before).toBeLessThan(0.02);
      before = now;
    }
  });
});

describe("createOverPlace", () => {
  it("ends straight over the place, which stays in the middle all the way", () => {
    const over = createOverPlace();
    const near = cameraAt(2000, 50);
    const untouched = near.clone();
    over.turn(near.position, near.quaternion, TARGET);
    expect(near.position).toEqual(untouched.position);
    expect(near.quaternion.equals(untouched.quaternion)).toBe(true);

    let tilt = 50;
    for (const km of [300, 600, 1200, 2500, 5000, 20_000]) {
      const camera = cameraAt(km * 1000, 50);
      over.turn(camera.position, camera.quaternion, TARGET);
      expect(tiltOf(camera)).toBeLessThanOrEqual(tilt + 1e-6);
      tilt = tiltOf(camera);
      const toTarget = TARGET.clone().sub(camera.position);
      expect(toTarget.length() / (km * 1000)).toBeCloseTo(1, 9);
      const ahead = camera.getWorldDirection(new Vector3());
      expect(ahead.angleTo(toTarget)).toBeLessThan(1e-6);
    }
    expect(tilt).toBeLessThan(1e-4);
  });

  // Why this test matters: far out a drag turns the globe. Taking the whole
  // tilt of every frame away would hold the Earth still under the hand.
  it("keeps the tilt that is added far out, and takes the new one along from near", () => {
    const over = createOverPlace();
    const start = cameraAt(2000, 20);
    over.turn(start.position, start.quaternion, TARGET);
    const dragged = cameraAt(2e7, 60);
    over.turn(dragged.position, dragged.quaternion, TARGET);
    expect(tiltOf(dragged)).toBeCloseTo(40, 4);
    const back = cameraAt(2000, 60);
    over.turn(back.position, back.quaternion, TARGET);
    expect(tiltOf(back)).toBeCloseTo(60, 6);
    const out = cameraAt(2e7, 60);
    over.turn(out.position, out.quaternion, TARGET);
    expect(tiltOf(out)).toBeLessThan(1e-4);
  });

  it("stands over the place at once when the page opens far out", () => {
    const camera = cameraAt(2e7, 45);
    createOverPlace().turn(camera.position, camera.quaternion, TARGET);
    expect(tiltOf(camera)).toBeLessThan(1e-4);
  });
});
