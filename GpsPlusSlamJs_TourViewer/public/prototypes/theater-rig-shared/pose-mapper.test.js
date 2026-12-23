// Tests for the pose mapping the three theater-rig variants share.
import { Euler, Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import {
  DEFAULT_PARAMS,
  TURN_HALF_LIFE_S,
  createPoseMapper,
  deadZoneInEffect,
} from "./pose-mapper.js";
import { stagePoseAt } from "./tracks.js";

const RAD = Math.PI / 180;
const HEAD_Y = 1.4;

function head(yaw = 0, pitch = 0, roll = 0, y = HEAD_Y) {
  return {
    position: new Vector3(0, y, 0),
    quaternion: new Quaternion().setFromEuler(new Euler(pitch * RAD, yaw * RAD, roll * RAD, "YXZ")),
  };
}

/** Runs the mapper for `seconds` on one held pose, after a rest frame. */
function hold(pose, seconds, params = {}, size = 1.7, dt = 1 / 60) {
  const mapper = createPoseMapper({ size, headY: HEAD_Y });
  const all = { ...DEFAULT_PARAMS, ...params };
  mapper.update(head(), 0, all);
  let out = mapper.update(pose, 0, all);
  for (let i = 0; i < Math.round(seconds / dt); i++) out = mapper.update(pose, dt, all);
  return out;
}

describe("body yaw", () => {
  it("turns the whole figure with the head at a dead zone of 0", () => {
    // Why this test matters: this is the default the variants are judged at.
    const out = hold(head(60), 5);
    expect(out.bodyYaw).toBeCloseTo(60 * RAD, 3);
    expect(out.neckYaw).toBeCloseTo(0, 3);
  });

  it("leaves the dead zone to the neck", () => {
    // Why this test matters: a glance to the side is the head's alone, and
    // the body then turns only by what is left over, the same both ways.
    const params = { deadZoneDeg: 40 };
    expect(hold(head(30), 5, params).bodyYaw).toBe(0);
    expect(hold(head(60), 5, params).bodyYaw).toBeCloseTo(20 * RAD, 3);
    expect(hold(head(-60), 5, params).bodyYaw).toBeCloseTo(-20 * RAD, 3);
  });

  it("shrinks the dead zone with the figure", () => {
    // Why this test matters: a small character that turns only its head is
    // too small to read, so its whole body has to turn sooner.
    const small = hold(head(60), 5, { deadZoneDeg: 40 }, 0.3);
    expect(small.bodyYaw).toBeCloseTo((60 - 40 * (0.3 / 1.7)) * RAD, 3);
  });

  it("tells the zone in effect, the one the body obeys", () => {
    // Why this test matters: the slider shows this number; at squirrel size
    // the set 40 degrees are 7, and a verdict read off the slider would be wrong.
    expect(deadZoneInEffect(40, 1.7)).toBe(40);
    expect(deadZoneInEffect(40, 2.5)).toBe(40);
    expect(deadZoneInEffect(40, 0.3)).toBeCloseTo(7.06, 2);
    const small = hold(head(60), 5, { deadZoneDeg: 40 }, 0.3);
    expect(small.neckYaw / RAD).toBeCloseTo(deadZoneInEffect(40, 0.3), 1);
  });

  it("goes the short way round past half a turn", () => {
    // Why this test matters: a head turning from 170 to 190 degrees reads as
    // -170, and a body unwinding 340 degrees would spin on the stage.
    const mapper = createPoseMapper({ size: 1.7, headY: HEAD_Y });
    mapper.update(head(170), 0, DEFAULT_PARAMS);
    let least = Infinity;
    let out;
    for (let i = 0; i < 300; i++) {
      out = mapper.update(head(190), 1 / 60, DEFAULT_PARAMS);
      least = Math.min(least, out.bodyYaw);
    }
    expect(least).toBeGreaterThan(169 * RAD);
    expect(out.bodyYaw).toBeCloseTo(190 * RAD, 3);
  });

  it("keeps the gap in the dead zone while the head turns within the cap", () => {
    // Why this test matters: the slider promises that the body follows once
    // the head has used up the dead zone. A spring that trails a steady turn
    // would add its own gap, and the figure would look past its own feet.
    // Only the smoothed start may exceed the zone: the body comes up to the
    // cap as cap * (1 - e^(-2 rate t)), which leaves at most cap / (2 rate)
    // behind, about 4 degrees at 3 rad/s.
    for (const deadZoneDeg of [0, 30]) {
      for (const speed of [1, 2.9]) {
        const mapper = createPoseMapper({ size: 1.7, headY: HEAD_Y });
        const params = { ...DEFAULT_PARAMS, deadZoneDeg };
        const start = params.followRate / (2 * (1.678 / TURN_HALF_LIFE_S));
        mapper.update(head(), 0, params);
        for (let i = 1; i <= 240; i++) {
          const t = i / 60;
          const { neckYaw } = mapper.update(head((speed * t) / RAD), 1 / 60, params);
          const allowed = deadZoneDeg * RAD + (t < 1.5 ? start : 0.002);
          expect(Math.abs(neckYaw), `zone ${deadZoneDeg}, ${speed} rad/s, ${t} s`).toBeLessThan(allowed);
        }
      }
    }
  });

  it("keeps up with the slow look-around at the starting values", () => {
    // Why this test matters: this is the motion that shows whether a head
    // turn turns the whole character, and it stays below the cap.
    const mapper = createPoseMapper({ size: 1.7, headY: HEAD_Y });
    let widest = 0;
    for (let i = 0; i <= 480; i++) {
      const { quaternion } = stagePoseAt("look", i / 60, { size: 1.7, headY: HEAD_Y });
      const pose = { position: head().position, quaternion };
      const { neckYaw } = mapper.update(pose, i ? 1 / 60 : 0, DEFAULT_PARAMS);
      widest = Math.max(widest, Math.abs(neckYaw));
    }
    expect(widest).toBeLessThan(2 * RAD);
  });

  it("never turns the body faster than the cap, and closes the gap after", () => {
    // Why this test matters: a fast head turn must outrun the body, then the
    // body has to arrive without swinging past the way the head looks.
    const mapper = createPoseMapper({ size: 1.7, headY: HEAD_Y });
    mapper.update(head(), 0, DEFAULT_PARAMS);
    let before = 0;
    let fastest = 0;
    let widest = 0;
    let out;
    for (let i = 1; i <= 120; i++) {
      out = mapper.update(head(Math.min(90, i * 10)), 1 / 60, DEFAULT_PARAMS);
      fastest = Math.max(fastest, (out.bodyYaw - before) * 60);
      before = out.bodyYaw;
      widest = Math.max(widest, out.neckYaw);
      expect(out.bodyYaw).toBeLessThan(90.01 * RAD);
    }
    expect(widest).toBeGreaterThan(50 * RAD);
    expect(fastest).toBeLessThanOrEqual(DEFAULT_PARAMS.followRate + 1e-9);
    expect(fastest).toBeGreaterThan(0.9 * DEFAULT_PARAMS.followRate);
    expect(out.neckYaw).toBeCloseTo(0, 3);
  });

  it("holds the cap on a turn to the right too", () => {
    // Why this test matters: right is the negative way round, with a limit of
    // its own; without it the body would snap round on one side only.
    const mapper = createPoseMapper({ size: 1.7, headY: HEAD_Y });
    mapper.update(head(), 0, DEFAULT_PARAMS);
    let before = 0;
    let fastest = 0;
    let out;
    for (let i = 1; i <= 120; i++) {
      out = mapper.update(head(Math.max(-90, i * -10)), 1 / 60, DEFAULT_PARAMS);
      fastest = Math.max(fastest, (before - out.bodyYaw) * 60);
      before = out.bodyYaw;
    }
    expect(fastest).toBeLessThanOrEqual(DEFAULT_PARAMS.followRate + 1e-9);
    expect(fastest).toBeGreaterThan(0.9 * DEFAULT_PARAMS.followRate);
    expect(out.bodyYaw).toBeCloseTo(-90 * RAD, 3);
  });

  it("does not depend on the frame rate", () => {
    // Why this test matters: a phone drops frames; a figure that moves
    // differently at 20 fps cannot be compared.
    const fast = hold(head(60), 0.2, {}, 1.7, 1 / 120);
    const slow = hold(head(60), 0.2, {}, 1.7, 1 / 20);
    expect(slow.bodyYaw).toBeCloseTo(fast.bodyYaw, 6);
    expect(fast.bodyYaw).toBeGreaterThan(10 * RAD);
  });
});

describe("pitch and roll", () => {
  it("gives the body its share and the head the whole", () => {
    // Why this test matters: the head must show the recorded nod itself; a
    // rig that added the body's part on top would nod too far.
    const out = hold(head(0, 12, -18), 0.1, { bodyShare: 0.5 });
    expect(out.headPitch).toBeCloseTo(12 * RAD);
    expect(out.headRoll).toBeCloseTo(-18 * RAD);
    expect(out.bodyPitch).toBeCloseTo(6 * RAD);
    expect(out.bodyRoll).toBeCloseTo(-9 * RAD);
  });
});

describe("the vertical bob", () => {
  it("has the head half way after the half-life", () => {
    // Why this test matters: the slider is in seconds, and a head that comes
    // sooner or later than it says makes its value worthless for the app.
    const y = HEAD_Y + 0.02;
    const out = hold(head(0, 0, 0, y), 0.1, { bobHalfLife: 0.1 });
    expect(out.bob).toBeCloseTo(0.02);
    expect(out.headLag).toBeCloseTo(-0.01, 3);
  });

  it("has no lag at a half-life of 0", () => {
    // Why this test matters: the slider's end divides by zero in the spring.
    expect(hold(head(0, 0, 0, HEAD_Y + 0.02), 0.1, { bobHalfLife: 0 }).headLag).toBe(0);
  });

  it("takes the feet off the ground for a hop but not for a step", () => {
    // Why this test matters: stretching a figure through a hop looks like
    // rubber, and lifting it at every step looks like floating.
    const step = hold(head(0, 0, 0, HEAD_Y + 0.025), 1);
    expect(step.lift).toBe(0);
    const hop = hold(head(0, 0, 0, HEAD_Y + 0.1), 0, {}, 0.3);
    expect(hop.lift + hop.bob).toBeCloseTo(0.1);
    expect(hop.lift).toBeGreaterThan(0.08);
    expect(Math.abs(hop.headLag)).toBeLessThanOrEqual(0.04 * 0.3 + 1e-9);
  });
});
