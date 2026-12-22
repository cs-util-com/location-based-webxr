// Tests for the pose mapping the three theater-rig variants share.
import { Euler, Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { DEFAULT_PARAMS, createPoseMapper } from "./pose-mapper.js";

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

  it("does not overshoot and does not depend on the frame rate", () => {
    // Why this test matters: a phone drops frames; a figure that swings past
    // its target or moves differently at 20 fps cannot be compared.
    const fast = hold(head(60), 0.5, {}, 1.7, 1 / 120);
    const slow = hold(head(60), 0.5, {}, 1.7, 1 / 20);
    expect(slow.bodyYaw).toBeCloseTo(fast.bodyYaw, 6);
    expect(fast.bodyYaw).toBeLessThan(60 * RAD);
  });
});

describe("pitch and roll", () => {
  it("gives the body its share and the head the whole", () => {
    const out = hold(head(0, 12, -18), 0.1, { bodyShare: 0.5 });
    expect(out.headPitch).toBeCloseTo(12 * RAD);
    expect(out.headRoll).toBeCloseTo(-18 * RAD);
    expect(out.bodyPitch).toBeCloseTo(6 * RAD);
    expect(out.bodyRoll).toBeCloseTo(-9 * RAD);
  });
});

describe("the vertical bob", () => {
  it("has the head half way after the half-life", () => {
    const y = HEAD_Y + 0.02;
    const out = hold(head(0, 0, 0, y), 0.1, { bobHalfLife: 0.1 });
    expect(out.bob).toBeCloseTo(0.02);
    expect(out.headLag).toBeCloseTo(-0.01, 3);
  });

  it("has no lag at a half-life of 0", () => {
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
