/**
 * Why this test matters: a finger means whoever is drawn below it. A camera
 * that is a little beside the page's own takes the one who stands beside.
 */
import { PerspectiveCamera, Vector3 } from "three";
import { expect, it } from "vitest";
import { roomCameraOf } from "./room-camera";

type Given = Parameters<typeof roomCameraOf>[0];

it("is the camera that the page draws with", () => {
  const camera = new PerspectiveCamera(60, 0.5, 0.1, 100);
  camera.position.set(1, 1.5, 2);
  camera.lookAt(1.4, 0, 0);
  camera.updateMatrixWorld();
  const transform = { matrix: camera.matrixWorld.toArray() };
  const projectionMatrix = camera.projectionMatrix.toArray();
  const pose = { transform, views: [{ transform, projectionMatrix }] };
  const { eye, on } = roomCameraOf(pose as unknown as Given)!;
  expect(eye.distanceTo(camera.position)).toBeCloseTo(0, 9);
  const point = new Vector3(1.2, 0.4, -1);
  const want = point.clone().project(camera);
  expect(point.applyMatrix4(on).distanceTo(want)).toBeCloseTo(0, 6);
});

it("is none while the phone does not know its place", () => {
  expect(roomCameraOf(null)).toBe(null);
});
