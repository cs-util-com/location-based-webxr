/**
 * Why these tests matter: the view from above is where a person finds out
 * where they are. A walk that runs out of the picture, or behind the controls,
 * shows them a part of it as if it were all.
 */
import type { Vector3 } from "gps-plus-slam-app-framework/core";
import { PerspectiveCamera, Vector3 as Vector } from "three";
import { describe, expect, it } from "vitest";

import { type Picture, viewFromAbove } from "./view-from-above.js";

const PICTURES: Record<string, Picture> = {
  "a phone held upright": { fov: 72, aspect: 412 / 915, floor: -0.3 },
  "a phone held sideways": { fov: 56, aspect: 915 / 412, floor: -0.15 },
  "a computer": { fov: 56, aspect: 1440 / 900, floor: -0.3 },
};

/** `metres` straight on, 100 points. */
const straight = (metres: number): Vector3[] =>
  Array.from({ length: 101 }, (_, i) => [
    (metres * i * 0.6) / 100,
    0,
    (metres * i * 0.8) / 100,
  ]);

/** The points that are not in the free part of the picture, for a camera that
 *  sees as far as it is told to. */
function outside(points: readonly Vector3[], picture: Picture): Vector3[] {
  const { pose, seesM } = viewFromAbove(points, picture);
  const { position, yaw, pitch } = pose;
  const eye = new PerspectiveCamera(picture.fov, picture.aspect, 0.05, seesM);
  eye.position.set(...position);
  eye.rotation.set(pitch, yaw, 0, "YXZ");
  eye.updateMatrixWorld();
  return points.filter((p) => {
    const v = new Vector(...p).project(eye);
    const free = Math.abs(v.x) < 0.8 && v.y > picture.floor && v.y < 0.72;
    return !free || v.z > 1;
  });
}

describe.each(Object.entries(PICTURES))(
  "from above, on %s",
  (_what, picture) => {
    it.each([0, 5, 60, 400, 1500, 5000, 40_000])(
      "a straight walk of %d m is all in the picture",
      (metres) => {
        expect(outside(straight(metres), picture)).toEqual([]);
      },
    );
  },
);

// Why: further away than needed the walk is a speck nobody can read.
it("is no further away than the walk needs", () => {
  for (const metres of [60, 1500]) {
    const { position } = viewFromAbove(
      straight(metres),
      PICTURES["a phone held upright"]!,
    ).pose;
    const [x, y, z] = position;
    const away = Math.hypot(x - metres * 0.3, y, z - metres * 0.4);
    expect(away / metres).toBeGreaterThan(1);
    expect(away / metres).toBeLessThan(2);
  }
});

it("looks down on nothing where there is no walk", () => {
  const { pose } = viewFromAbove([], PICTURES["a computer"]!);
  expect(pose.position[1]).toBeGreaterThan(0);
});
