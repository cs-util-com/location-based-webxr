/**
 * Why these tests matter: the figure and its voice follow this track. A
 * jump, a turn the long way round or an invented path would be seen and
 * heard as a movement the speaker never made.
 */
import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { recordTrack } from "./pose-track";

const turned = (degrees: number): Pose["rotation"] => {
  const q = new Quaternion().setFromAxisAngle(
    new Vector3(0, 1, 0),
    (degrees * Math.PI) / 180,
  );
  return [q.x, q.y, q.z, q.w];
};
const at = (x: number, degrees = 0): Pose => ({
  position: [x, 0, 0],
  rotation: turned(degrees),
});
const angle = (a: Pose, b: Pose): number =>
  (new Quaternion(...a.rotation).angleTo(new Quaternion(...b.rotation)) * 180) /
  Math.PI;

describe("a recorded track", () => {
  it("runs on the clock of the sound: 0 is where the sound begins", () => {
    const recorder = recordTrack(990, at(1));
    recorder.add(1010, at(3));
    recorder.add(1040, at(6));
    const poseAt = recorder.from(1000);
    expect(poseAt(0).position[0]).toBeCloseTo(2);
    expect(poseAt(0.01)).toEqual(at(3));
    expect(poseAt(0.025).position[0]).toBeCloseTo(4.5);
  });

  it("turns evenly, the short way round", () => {
    const recorder = recordTrack(0, at(0, 170));
    recorder.add(100, at(0, -170));
    const middle = recorder.from(0)(0.05);
    expect(angle(middle, at(0, 180))).toBeLessThan(0.01);
  });

  it("rests at both ends", () => {
    const recorder = recordTrack(0, at(1));
    recorder.add(40, at(2));
    const poseAt = recorder.from(0);
    expect(poseAt(-5)).toEqual(at(1));
    expect(poseAt(5)).toEqual(at(2));
  });

  // The phone lost its place: where the speaker went meanwhile is unknown.
  it("holds the last pose while none was known", () => {
    const recorder = recordTrack(0, at(1));
    recorder.add(30, null);
    recorder.add(60, null);
    recorder.add(90, at(9));
    const poseAt = recorder.from(0);
    expect(poseAt(0.03)).toEqual(at(1));
    expect(poseAt(0.06)).toEqual(at(1));
    expect(poseAt(0.09)).toEqual(at(9));
  });

  // A locked screen or a call stops the frames while the clock runs on.
  it("holds the last pose while no frame came", () => {
    const recorder = recordTrack(0, at(1));
    recorder.add(30, at(2));
    recorder.add(5000, at(9));
    const poseAt = recorder.from(0);
    expect(poseAt(4.9)).toEqual(at(2));
    expect(poseAt(5)).toEqual(at(9));
  });

  // The time of a frame can lie before the moment its recording was asked
  // for; times that run backwards would break the search.
  it("leaves out a frame older than the one before", () => {
    const recorder = recordTrack(100, at(1));
    recorder.add(95, at(5));
    recorder.add(130, at(2));
    expect(recorder.from(100)(0)).toEqual(at(1));
  });
});
