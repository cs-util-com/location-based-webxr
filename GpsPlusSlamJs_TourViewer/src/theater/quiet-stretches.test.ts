/**
 * Why these tests matter: a figure goes on with these moments after its take.
 * One with a word in it opens no mouth and looks dumb; one with a turn, a
 * step or a hop repeats it every few seconds.
 */
import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { Euler, Quaternion } from "three";
import { describe, expect, it } from "vitest";
import type { PoseTrack } from "./pose-track";
import { QUIET, quietStretches } from "./quiet-stretches";
import { HEAD_MOTIONS, sampleHeadMotion } from "./synthetic-head-motion";

const silent = () => 0;
const RAD = Math.PI / 180;

/** Somebody who stands and listens: a sway of 1 cm, a turn of 4 degrees. */
function standing(t: number, from = 0): Pose {
  const { x, y, z, w } = new Quaternion().setFromEuler(
    new Euler(
      -8 * RAD + RAD * Math.sin(1.9 * t),
      (from + 4 * Math.sin(0.8 * t)) * RAD,
      0,
      "YXZ",
    ),
  );
  return {
    position: [0.01 * Math.sin(1.1 * t), 1.5 + 0.004 * Math.sin(1.7 * t), 0],
    rotation: [x, y, z, w],
  };
}
function trackOf(
  seconds: number,
  poseAt: (t: number) => Pose | null,
  rateHz = 30,
): PoseTrack {
  const times = Array.from({ length: seconds * rateHz + 1 }, (_, i) =>
    i === 0 ? 0 : i / rateHz,
  );
  return { times, poses: times.map(poseAt) };
}

describe("quiet stretches of a take", () => {
  it("are found where somebody stands and says nothing", () => {
    const [one, ...more] = quietStretches(
      trackOf(6, (t) => standing(t)),
      silent,
      6,
    );
    expect(more).toEqual([]);
    expect(one!.fromS).toBe(0);
    expect(one!.lengthS).toBeCloseTo(6, 1);
    // Told against its own middle: the head nods and turns about that.
    const seen = Array.from({ length: 61 }, (_, i) => one!.at(i / 10));
    const mean = (of: (o: (typeof seen)[number]) => number): number =>
      seen.reduce((sum, o) => sum + of(o), 0) / seen.length;
    expect(mean((o) => o.yaw)).toBeCloseTo(0, 1);
    expect(mean((o) => o.x)).toBeCloseTo(0, 2);
    // How far the head looks down is the actor's own.
    expect(mean((o) => o.pitch) / RAD).toBeCloseTo(-8, 0);
  });

  it("hold no word, and none at their edges", () => {
    const speaks = (t: number): number => (t > 4 && t < 5 ? 0.5 : 0);
    const found = quietStretches(
      trackOf(12, (t) => standing(t)),
      speaks,
      12,
    );
    expect(found).toHaveLength(2);
    const [after, before] = found;
    expect(before!.fromS + before!.lengthS).toBeLessThanOrEqual(3.8);
    expect(after!.fromS).toBeGreaterThanOrEqual(5.2);
  });

  it("are none in a take whose voice cannot be read", () => {
    // Why this test matters: nobody knows whether it speaks there.
    expect(
      quietStretches(
        trackOf(9, (t) => standing(t)),
        null,
        9,
      ),
    ).toEqual([]);
  });

  it.each(HEAD_MOTIONS)("are none while the head does this: %s", (motion) => {
    const track = sampleHeadMotion(motion, { rateHz: 30, durationS: 20 });
    expect(quietStretches(track, silent, 20)).toEqual([]);
  });

  it.each([
    [
      "the phone is lost",
      (t: number) => (t > 5 && t < 5.2 ? null : standing(t)),
    ],
    ["the figure turns", (t: number) => standing(t, t < 5 ? 0 : 60)],
  ])("do not reach over a moment in which %s", (_, poseAt) => {
    const found = quietStretches(trackOf(10, poseAt), silent, 10);
    expect(found).toHaveLength(2);
    for (const { fromS, lengthS } of found) {
      expect(fromS >= 5 || fromS + lengthS <= 5.01).toBe(true);
    }
  });

  it("do not reach over a pause in the frames", () => {
    const { times, poses } = trackOf(10, (t) => standing(t));
    const isKept = (i: number): boolean => times[i]! < 5 || times[i]! > 6;
    const track = {
      times: times.filter((_, i) => isKept(i)),
      poses: poses.filter((_, i) => isKept(i)),
    };
    expect(quietStretches(track, silent, 10)).toHaveLength(2);
  });

  it("are the three longest, none longer than eight seconds", () => {
    const speaks = (t: number): number =>
      [4, 9, 15].some((s) => Math.abs(t - s) < 0.05) ? 1 : 0;
    const found = quietStretches(
      trackOf(40, (t) => standing(t)),
      speaks,
      40,
    );
    expect(found).toHaveLength(3);
    for (const { lengthS } of found) {
      expect(lengthS).toBeGreaterThan(7.4);
      expect(lengthS).toBeLessThanOrEqual(8);
    }
  });

  it("end with the take, not with what the phone did afterwards", () => {
    const track = trackOf(8, (t) => standing(t));
    const [one] = quietStretches(track, silent, 5);
    expect(one!.fromS + one!.lengthS).toBeLessThanOrEqual(5);
    expect(quietStretches(track, silent, QUIET.shortestS - 0.1)).toEqual([]);
  });

  it("are found in no track without a pose", () => {
    expect(quietStretches({ times: [], poses: [] }, silent, 5)).toEqual([]);
    expect(
      quietStretches({ times: [0, 1], poses: [null, null] }, silent, 5),
    ).toEqual([]);
  });
});
