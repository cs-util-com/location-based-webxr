// Tests for the head motions the theater-rig prototypes play. The page needs
// them without a build, so tracks.js is a port of the app's TypeScript module.
import { Euler, Quaternion } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as source from "../../../src/theater/synthetic-head-motion.ts";
import {
  HEAD_MOTIONS,
  headPoseAt,
  stagePoseAt,
  startTilt,
  tiltQuaternion,
  tiltToHead,
} from "./tracks.js";

const TIMES = [0, 0.017, 0.1, 0.35, 0.36, 0.6, 0.77, 1.3, 2.05, 2.9, 5.99, 7.4, 31.7];
const RAD = Math.PI / 180;
const euler = (q) => new Euler().setFromQuaternion(q, "YXZ");

describe("headPoseAt", () => {
  it("returns the poses of the app's module for every motion", () => {
    // Why this test matters: a variant is judged on these motions, and a
    // drifted copy would let a rig pass here and fail on the real ones.
    expect(HEAD_MOTIONS).toEqual(source.HEAD_MOTIONS);
    for (const motion of source.HEAD_MOTIONS) {
      for (const t of TIMES) {
        const want = source.headPoseAt(motion, t);
        const got = headPoseAt(motion, t);
        for (const key of ["position", "rotation"]) {
          expect(got[key].length).toBe(want[key].length);
          want[key].forEach((v, i) => {
            expect(got[key][i], `${motion} ${key}[${i}] at ${t}`).toBeCloseTo(v, 12);
          });
        }
      }
    }
  });
});

describe("stagePoseAt", () => {
  it("keeps the figure on the stage and reports the way it walked", () => {
    // Why this test matters: the walk goes 1.2 m further every second; left
    // in the pose, the figure would leave the camera's orbit in two seconds.
    const { position, travel } = stagePoseAt("walk", 10, { size: 1.7, headY: 1.4 });
    expect(position.z).toBeCloseTo(0);
    expect(travel).toBeCloseTo(12);
  });

  it("puts the head at rest where the picture has it, at both sizes", () => {
    // Why this test matters: the motions carry a 1.6 m and a 0.2 m head
    // height; a rig reads "at rest" as no offset, whatever the size.
    for (const [motion, t] of [["look", 0], ["lean", 0], ["walk", 0], ["nods", 0], ["hop", 0.5]]) {
      for (const [size, headY] of [[1.7, 1.4], [0.3, 0.25]]) {
        const { position } = stagePoseAt(motion, t, { size, headY });
        expect(position.x, motion).toBeCloseTo(0);
        expect(position.y, motion).toBeCloseTo(headY);
        expect(position.z, motion).toBeCloseTo(0);
      }
    }
  });

  it("scales a person's motion down for a small figure, never the hop up", () => {
    // Why this test matters: a person's 15 cm lean is half a squirrel's
    // height, and a squirrel's hop scaled to a person is a 57 cm leap.
    const at = (motion, t, size) => stagePoseAt(motion, t, { size, headY: 0 }).position;
    expect(at("lean", 1.5, 0.3).x).toBeCloseTo(0.15 * (0.3 / 1.7));
    expect(at("hop", 0.175, 0.3).y).toBeCloseTo(at("hop", 0.175, 1.7).y);
  });
});

describe("the phone's tilt", () => {
  // Upright in portrait: beta 90, the back camera level.
  const neutral = tiltQuaternion(0, 90, 0, 0);

  it("looks level when the phone is held upright", () => {
    // Why this test matters: the angles describe the phone lying on a table;
    // without the turn to its back camera the figure would look at the ground.
    const e = euler(neutral);
    expect(e.x).toBeCloseTo(0);
    expect(e.z).toBeCloseTo(0);
  });

  it("starts from however the phone is held", () => {
    // Why this test matters: nobody holds a phone exactly upright facing
    // north, so the first reading has to be the figure's rest.
    const held = tiltQuaternion(200, 55, 4, 0);
    const e = euler(tiltToHead(held, held));
    expect([e.x, e.y, e.z].every((v) => Math.abs(v) < 1e-9)).toBe(true);
  });

  it("turns left, looks up and leans the way the phone does", () => {
    // Why this test matters: a mirrored axis makes the figure do the
    // opposite of the person, which no slider can repair.
    const left = euler(tiltToHead(tiltQuaternion(30, 90, 0, 0), neutral));
    expect(left.y).toBeCloseTo(30 * RAD);
    const up = euler(tiltToHead(tiltQuaternion(0, 110, 0, 0), neutral));
    expect(up.x).toBeCloseTo(20 * RAD);
    const roll = new Quaternion().setFromEuler(new Euler(0, 0, -15 * RAD));
    const leant = euler(tiltToHead(neutral.clone().multiply(roll), neutral));
    expect(leant.z).toBeCloseTo(-15 * RAD);
  });

  it("stops short of straight up instead of turning the figure round", () => {
    // Why this test matters: from a phone held low, looking up is more than a
    // quarter turn since rest. Read back, that is a head turned half way round
    // and upside down, and the whole body would flip.
    const low = tiltQuaternion(0, 30, 0, 0);
    const up = euler(tiltToHead(tiltQuaternion(0, 125, 0, 0), low));
    expect(up.x).toBeCloseTo(85 * RAD);
    expect(up.y).toBeCloseTo(0);
    expect(up.z).toBeCloseTo(0);
    const down = euler(tiltToHead(low, tiltQuaternion(0, 125, 0, 0)));
    expect(down.x).toBeCloseTo(-85 * RAD);
    expect(down.y).toBeCloseTo(0);
    expect(down.z).toBeCloseTo(0);
  });

  it("does not turn the figure when the screen turns with the phone", () => {
    // Why this test matters: held sideways, the browser turns the page by 90
    // degrees; without the correction the figure would lie down.
    const sideways = tiltQuaternion(0, 0, -90, 90);
    const e = euler(sideways);
    expect(e.x).toBeCloseTo(0);
    expect(e.z).toBeCloseTo(0);
  });
});

describe("startTilt", () => {
  let target;
  let screenAngle;
  beforeEach(() => {
    vi.useFakeTimers();
    target = new EventTarget();
    screenAngle = 0;
    vi.stubGlobal("screen", { orientation: { get angle() { return screenAngle; } } });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  const reading = (alpha, beta, gamma) =>
    target.dispatchEvent(Object.assign(new Event("deviceorientation"), { alpha, beta, gamma }));
  /** A started tilt whose first reading, its rest, is the phone held upright. */
  const started = () => {
    const tilt = startTilt({ target, timeoutMs: 100 });
    reading(0, 90, 0);
    return tilt;
  };

  it("says what to do when no reading comes, and stops listening", async () => {
    // Why this test matters: a desktop, or a phone whose browser blocks the
    // sensors, sends nothing at all, and the page would wait for ever.
    const removed = vi.spyOn(target, "removeEventListener");
    const message = startTilt({ target, timeoutMs: 100 }).catch((e) => e.message);
    vi.advanceTimersByTime(100);
    expect(await message).toMatch(/phone.*Chrome.*motion sensors/);
    expect(removed).toHaveBeenCalledWith("deviceorientation", expect.any(Function));
  });

  it("does not take a reading without angles for a tilt", async () => {
    // Why this test matters: a desktop browser sends one event with null
    // angles, which would count as a phone lying flat and never move.
    const message = startTilt({ target, timeoutMs: 100 }).catch((e) => e.message);
    reading(null, null, null);
    vi.advanceTimersByTime(100);
    expect(await message).toMatch(/no tilt/);
  });

  it("starts at rest and follows the phone from there", async () => {
    // Why this test matters: the first reading is the promise the page makes,
    // "the way you hold it now is rest", and it must not move with the phone.
    const tilt = await started();
    expect(euler(tilt.quaternion()).y).toBeCloseTo(0);
    reading(20, 90, 0);
    reading(30, 90, 0);
    expect(euler(tilt.quaternion()).y).toBeCloseTo(30 * RAD);
  });

  it("takes the way the phone is held as rest on recentre", async () => {
    // Why this test matters: a person who turns round on the chair needs the
    // figure to face them again without starting over.
    const tilt = await started();
    reading(30, 90, 0);
    tilt.recentre();
    expect(euler(tilt.quaternion()).y).toBeCloseTo(0);
    reading(50, 90, 0);
    expect(euler(tilt.quaternion()).y).toBeCloseTo(20 * RAD);
  });

  it("follows nothing after stop", async () => {
    // Why this test matters: a listener left behind keeps the sensors on.
    const tilt = await started();
    tilt.stop();
    reading(30, 90, 0);
    expect(euler(tilt.quaternion()).y).toBeCloseTo(0);
  });

  it("keeps the rest pose when the screen turns on the way to landscape", async () => {
    // Why this test matters: the browser turns the page part of the way
    // through the hand's turn. Resting there would leave the figure leaning
    // by what was left of the turn once the phone is level again.
    // The hand turns the phone about the way it looks, held a little low.
    const held = new Quaternion().setFromEuler(new Euler(70 * RAD, 20 * RAD, 0, "YXZ"));
    const turnTo = (deg) => {
      const turn = new Quaternion().setFromEuler(new Euler(0, deg * RAD, 0));
      const e = euler(held.clone().multiply(turn));
      reading(e.y / RAD, e.x / RAD, -e.z / RAD);
    };
    const started = startTilt({ target, timeoutMs: 100 });
    turnTo(0);
    const tilt = await started;
    turnTo(60);
    screenAngle = 90;
    turnTo(61);
    turnTo(90);
    const e = euler(tilt.quaternion());
    expect(e.x).toBeCloseTo(0);
    expect(e.y).toBeCloseTo(0);
    expect(e.z).toBeCloseTo(0);
  });
});
