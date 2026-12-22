/**
 * Test-only: a phone held at eye height as an `ArView`, and the check
 * tolerance the gesture tests share.
 *
 * @see ar-test-view.ts.md
 */
import { PerspectiveCamera } from "three";

import type { ArView } from "./ar-view.js";

export interface PhoneStand {
  readonly x?: number;
  readonly z?: number;
  readonly eyeM?: number;
  /** Down from level, degrees. */
  readonly pitchDeg?: number;
  /** Clockwise from north, degrees. */
  readonly headingDeg?: number;
  readonly rollDeg?: number;
}

const RAD = Math.PI / 180;

/** A 412x915 phone screen with a 62 degree lens, 1.6 m over the ground at
 *  y 0, looking north and 20 degrees down unless told otherwise. */
export function phoneView(stand: PhoneStand = {}): ArView {
  const camera = new PerspectiveCamera(62, 412 / 915, 0.05, 200);
  camera.rotation.order = "YXZ";
  camera.position.set(stand.x ?? 0, stand.eyeM ?? 1.6, stand.z ?? 0);
  camera.rotation.set(
    -(stand.pitchDeg ?? 20) * RAD,
    -(stand.headingDeg ?? 0) * RAD,
    (stand.rollDeg ?? 0) * RAD,
  );
  camera.updateMatrixWorld();
  return {
    viewProjection: camera.projectionMatrix
      .clone()
      .multiply(camera.matrixWorldInverse)
      .toArray(),
    eye: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
    widthPx: 412,
    heightPx: 915,
  };
}
