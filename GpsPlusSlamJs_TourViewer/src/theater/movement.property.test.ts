/**
 * Why these tests matter: with both corrections off a take has to play as it
 * was recorded, to the last bit; with them on it may lose a shake, but never
 * its place, its time or a pose.
 */
import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import fc from "fast-check";
import { Quaternion } from "three";
import { expect, it } from "vitest";
import { correctedTrack } from "./movement";
import type { PoseTrack } from "./pose-track";

const metres = fc.double({ min: -5, max: 5, noNaN: true });
const part = fc.double({ min: -1, max: 1, noNaN: true });
const rotation = fc
  .tuple(part, part, part, part)
  .filter((q) => Math.hypot(...q) > 0.1)
  .map((q): Pose["rotation"] => {
    const { x, y, z, w } = new Quaternion(...q).normalize();
    return [x, y, z, w];
  });
const pose = fc.record({
  position: fc.tuple(metres, metres, metres),
  rotation,
});
const frame = fc.record({
  // Up to a pause that is a gap.
  dt: fc.double({ min: 0.001, max: 0.4, noNaN: true }),
  pose: fc.option(pose, { freq: 5 }),
});
const track = fc.array(frame, { maxLength: 60 }).map((frames): PoseTrack => {
  let t = 0;
  return {
    times: frames.map(({ dt }) => (t += dt)),
    poses: frames.map((one) => one.pose),
  };
});

it("gives back the very same track with both off", () => {
  fc.assert(
    fc.property(track, (of) => {
      expect(correctedTrack(of, { upright: false, smooth: 0 })).toBe(of);
    }),
  );
});

it("keeps every moment, every gap and the room it was acted in", () => {
  const settings = fc.record({
    upright: fc.boolean(),
    smooth: fc.double({ min: 0, max: 1, noNaN: true }),
  });
  fc.assert(
    fc.property(track, settings, (of, by) => {
      const before = JSON.stringify(of);
      const is = correctedTrack(of, by);
      expect(JSON.stringify(of)).toBe(before);
      expect(is.times).toEqual(of.times);
      expect(is.poses.map((p) => p === null)).toEqual(
        of.poses.map((p) => p === null),
      );
      for (const one of is.poses) {
        if (one === null) continue;
        expect(Math.hypot(...one.rotation)).toBeCloseTo(1, 9);
        // The ends are mirrored, so it may leave the room by its own size.
        for (const v of one.position) expect(Math.abs(v)).toBeLessThan(15.001);
      }
    }),
  );
});
