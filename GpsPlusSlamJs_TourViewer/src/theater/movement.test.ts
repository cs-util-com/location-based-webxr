/**
 * Why these tests matter: these corrections run over every take without
 * anybody asking. They must take out what the hand did and leave what was
 * acted: the nods, the hops, a head that is held to the side, and every
 * moment where it was.
 */
import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { Euler, MathUtils, Quaternion } from "three";
import { describe, expect, it } from "vitest";
import { mulberry32 } from "gps-plus-slam-app-framework/utils/mulberry32";
import {
  correctedTrack,
  cutoffHzOf,
  heldTilt,
  HEIGHT_TIMES,
  MOST_TILT_DEG,
  smoothedTrack,
} from "./movement";
import type { PoseTrack } from "./pose-track";
import { turnsOf } from "./quiet-stretches";
import { sampleHeadMotion } from "./synthetic-head-motion";

const { degToRad, radToDeg } = MathUtils;
const RATE = 60;

const turned = (pitch: number, yaw = 0, roll = 0): Pose["rotation"] => {
  const q = new Quaternion().setFromEuler(
    new Euler(degToRad(pitch), degToRad(yaw), degToRad(roll), "YXZ"),
  );
  return [q.x, q.y, q.z, q.w];
};
const track = (
  seconds: number,
  at: (t: number) => Pose | null,
  rate = RATE,
): PoseTrack => {
  const times = Array.from({ length: seconds * rate + 1 }, (_, i) => i / rate);
  return { times, poses: times.map(at) };
};
/** `inner` with the phone in a hand that tilts it. */
const heldLike = (
  { times, poses }: PoseTrack,
  pitch: number,
  roll: number,
): PoseTrack => ({
  times,
  poses: poses.map((pose) => {
    if (pose === null) return null;
    const q = new Quaternion(...pose.rotation).multiply(
      new Quaternion(...turned(pitch, 0, roll)),
    );
    return { ...pose, rotation: [q.x, q.y, q.z, q.w] };
  }),
});
const degreesOf = (pose: Pose | null) => {
  const { yaw, pitch, roll } = turnsOf(pose!.rotation);
  return {
    yaw: radToDeg(yaw),
    pitch: radToDeg(pitch),
    roll: radToDeg(roll),
  };
};
const tiltDeg = (of: PoseTrack, most?: number) => {
  const { pitch, roll } = heldTilt(of, most);
  return { pitch: radToDeg(pitch), roll: radToDeg(roll) };
};
const UPRIGHT = { upright: true, smooth: 0 };

describe("hold upright", () => {
  it.each(["walk", "look", "nods", "hop"] as const)(
    "takes the hand's tilt out of %s and leaves the rest",
    (motion) => {
      const acted = sampleHeadMotion(motion, { rateHz: RATE, durationS: 30 });
      const fixed = correctedTrack(heldLike(acted, -17, 6), UPRIGHT);
      for (const [i, pose] of acted.poses.entries()) {
        const was = new Quaternion(...pose.rotation);
        const is = new Quaternion(...fixed.poses[i]!.rotation);
        // The acted motion has a middle of its own, about a degree.
        expect(radToDeg(was.angleTo(is))).toBeLessThan(2);
        expect(fixed.poses[i]!.position).toEqual(pose.position);
      }
    },
  );

  it("takes out no more than the most", () => {
    const steep = track(5, () => ({
      position: [0, 1, 0],
      rotation: turned(-60, 0, 40),
    }));
    expect(tiltDeg(steep).pitch).toBeCloseTo(-MOST_TILT_DEG, 9);
    expect(tiltDeg(steep).roll).toBeCloseTo(MOST_TILT_DEG, 9);
  });

  // Why this test matters: a sad king lets his head hang for half a scene.
  // That is acting, and nothing but its length tells it from a phone that is
  // held badly.
  it.each([
    [0.2, 1],
    [0.4, 2.5],
  ])("leaves a head that hangs for %f of the time", (part, slackDeg) => {
    const LONG = 30;
    const acted = track(LONG, (t) => ({
      position: [0, 1.6, 0],
      // It is never quite still, or the middle would not move at all.
      rotation: turned(
        (t < part * LONG ? -30 : 0) + 2 * Math.sin(5 * t),
        0,
        t < part * LONG ? 20 : 0,
      ),
    }));
    const { pitch, roll } = tiltDeg(acted);
    expect(Math.abs(pitch)).toBeLessThan(slackDeg);
    expect(Math.abs(roll)).toBeLessThan(1e-9);
  });

  it("takes a tilt of more than half of the time for the phone's", () => {
    const hanging = track(30, (t) => ({
      position: [0, 1.6, 0],
      rotation: turned(t < 18 ? -20 : 0),
    }));
    expect(tiltDeg(hanging).pitch).toBeCloseTo(-20, 6);
  });

  it("counts time and not frames", () => {
    // Ten seconds at 60 frames each, hanging; twenty at 10 frames, level.
    const times = [
      ...Array.from({ length: 600 }, (_, i) => i / 60),
      ...Array.from({ length: 201 }, (_, i) => 10 + i / 10),
    ];
    const poses = times.map((t): Pose => ({
      position: [0, 1, 0],
      rotation: turned(t < 10 ? -20 : 0),
    }));
    expect(heldTilt({ times, poses }).pitch).toBeCloseTo(0, 9);
  });

  it("does not know a tilt where the phone never knew its place", () => {
    const lost = track(1, () => null);
    expect(correctedTrack(lost, UPRIGHT)).toBe(lost);
    expect(correctedTrack({ times: [], poses: [] }, UPRIGHT).poses).toEqual([]);
  });
});

describe("smoothness", () => {
  const swing = (hz: number, rate = RATE): PoseTrack =>
    track(
      6,
      (t) => {
        const s = Math.sin(2 * Math.PI * hz * t);
        return {
          position: [0.1 * s, 1.6 + 0.1 * s, 0],
          rotation: turned(10 * s),
        };
      },
      rate,
    );
  /** The largest of a channel in the middle, against the largest before. */
  const leftOf = (hz: number, cutoff: number, rate = RATE) => {
    const is = smoothedTrack(swing(hz, rate), cutoff);
    const most = (of: (pose: Pose) => number) =>
      Math.max(
        ...is.poses
          .filter((_, i) => is.times[i]! > 2 && is.times[i]! < 4)
          .map((pose) => Math.abs(of(pose!))),
      );
    return {
      side: most((p) => p.position[0]) / 0.1,
      height: most((p) => p.position[1] - 1.6) / 0.1,
      pitch: radToDeg(most((p) => turnsOf(p.rotation).pitch)) / 10,
    };
  };

  it("lets through what is slow, half the power at its limit, and no shaking", () => {
    for (const rate of [60, 120]) {
      const at = (hz: number) => leftOf(hz, 4, rate);
      expect(at(0.5).side).toBeGreaterThan(0.98);
      expect(at(4).side).toBeCloseTo(Math.SQRT1_2, 1);
      expect(at(4).pitch).toBeCloseTo(Math.SQRT1_2, 1);
      // So near to the rate of the frames a little more comes through.
      expect(at(4 * HEIGHT_TIMES).height).toBeGreaterThan(0.7);
      expect(at(4 * HEIGHT_TIMES).height).toBeLessThan(0.8);
      expect(at(16).side).toBeLessThan(0.1);
    }
  });

  it("moves nothing in time, also when frames are dropped", () => {
    const random = mulberry32(3);
    const acted = sampleHeadMotion("nods", { rateHz: 60, durationS: 8 });
    const isKept = acted.times.map(() => random() > 0.3);
    const uneven = {
      times: acted.times.filter((_, i) => isKept[i]),
      poses: acted.poses.filter((_, i) => isKept[i]),
    };
    const smooth = smoothedTrack(uneven, 4);
    const pitches = (of: PoseTrack) =>
      of.poses.map((p) => turnsOf(p!.rotation).pitch);
    const [was, is] = [pitches(uneven), pitches(smooth)];
    const crossings = (of: readonly number[]) =>
      of.flatMap((v, i) => {
        const next = of[i + 1];
        if (next === undefined || v < 0 === next < 0) return [];
        const [a, b] = [uneven.times[i]!, uneven.times[i + 1]!];
        const t = a + ((b - a) * v) / (v - next);
        // Its first one is where the track begins, and may be before it.
        return t > 0.1 ? [t] : [];
      });
    const [then, now] = [crossings(was), crossings(is)];
    expect(now).toHaveLength(then.length);
    for (const [i, t] of now.entries()) {
      // Less than a frame.
      expect(Math.abs(t - then[i]!)).toBeLessThan(1 / 60);
    }
  });

  it("leaves who stands and who walks evenly, to both ends", () => {
    const walking = track(4, (t) => ({
      position: [t, 1.6, -2 * t],
      rotation: turned(0, 20),
    }));
    const { poses } = smoothedTrack(walking, 2);
    for (const [i, pose] of walking.poses.entries()) {
      for (const axis of [0, 1, 2] as const) {
        expect(poses[i]!.position[axis]).toBeCloseTo(pose!.position[axis], 6);
      }
      expect(degreesOf(poses[i]!).yaw).toBeCloseTo(20, 6);
    }
  });

  it("does not mix what lies on two sides of a gap", () => {
    const jump = track(4, (t) =>
      t > 1.9 && t < 2.1
        ? null
        : { position: [t < 2 ? 0 : 5, 1.6, 0], rotation: turned(0) },
    );
    const { poses } = smoothedTrack(jump, 2);
    expect(poses.map((p) => p?.position[0])).toEqual(
      jump.poses.map((p) => p?.position[0]),
    );
  });

  it("does not mind a rotation that is written with the other sign", () => {
    const still = track(2, () => ({
      position: [0, 1, 0],
      rotation: turned(10, 30),
    }));
    const flipped = {
      ...still,
      poses: still.poses.map((p, i): Pose =>
        i % 2 ? { ...p!, rotation: p!.rotation.map((v) => -v) as never } : p!,
      ),
    };
    for (const pose of smoothedTrack(flipped, 3).poses) {
      expect(degreesOf(pose).yaw).toBeCloseTo(30, 6);
    }
  });

  it("goes from 10 to 2 hertz", () => {
    expect(cutoffHzOf(1e-9)).toBeCloseTo(10, 6);
    expect(cutoffHzOf(0.32)).toBeCloseTo(6, 1);
    expect(cutoffHzOf(1)).toBeCloseTo(2, 9);
  });
});
