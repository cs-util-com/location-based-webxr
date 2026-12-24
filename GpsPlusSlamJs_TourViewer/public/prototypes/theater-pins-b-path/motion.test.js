// Tests of the pin mathematics, on small made-up recordings and on the page's
// own take.
import fc from "fast-check";
import { expect, it } from "vitest";

import {
  createMotion,
  HOP_REACH_M,
  HOP_S,
  LEVEL_M,
  LOOK_BLEND_S,
  MAX_SPEED_M_S,
  PIN_NEAR_S,
  pinNear,
  RAISED_REACH_M,
  SAME_PLACE_M,
  withoutPin,
  withPin,
} from "./motion.js";
import { KING_AT, kingAt, LENGTH_S, squirrelAt } from "./recording.js";
import { surfaceAt, TOPS } from "./surfaces.js";

const FRAME_S = 1 / 60;
const still = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, rise: 0 };
/** Stands to 2 s, walks 1 m along x to 4 s, stands to 6 s, walks 1 m to 8 s. */
const stopAndGo = (t) => {
  const part = (from) => Math.min(1, Math.max(0, (t - from) / 2));
  return { ...still, x: part(2) + part(6) };
};
const made = (track = stopAndGo, lengthS = 10) => createMotion({ track, lengthS, surfaceAt: () => 0 });
const real = () => createMotion({ track: squirrelAt, lengthS: LENGTH_S, surfaceAt, targets: { king: kingAt } });
const place = ({ x, y, z }) => ({ x, y, z });
const apart = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
/** Whether `got` has the values of `want`, to a thousandth of a millimetre. */
const like = (got, want) => Object.keys(want).every((key) => Math.abs(got[key] - want[key]) < 1e-6);
/** Pins with room for every hop, on the floor or on the furniture. */
const somePins = (gapS) =>
  fc
    .array(
      fc.record({
        gap: fc.double({ min: gapS, max: gapS + 3, noNaN: true }),
        top: fc.integer({ min: 0, max: TOPS.length }),
        x: fc.double({ min: -0.9, max: 0.9, noNaN: true }),
        z: fc.double({ min: -0.4, max: 0.9, noNaN: true }),
        turn: fc.double({ min: -3, max: 3, noNaN: true }),
        size: fc.double({ min: 0.5, max: 2, noNaN: true }),
      }),
      { minLength: 1, maxLength: 5 },
    )
    .map((list) => {
      let t = -gapS;
      const spots = [];
      for (const { gap, top, x, z, turn, size } of list) {
        t += gap;
        if (t > LENGTH_S) break;
        const at = TOPS[top] ?? { x, y: surfaceAt(x, z), z };
        spots.push({ t, x: at.x, y: at.y, z: at.z, turn, logSize: Math.log(size) });
      }
      return spots;
    });
const pinned = (motion, spots) => spots.reduce((pins, { t, ...put }) => withPin(motion, pins, t, put), []);

it("plays the recording as it is without a pin", () => {
  // Why this test matters: the recording is the person's work.
  const motion = real();
  const same = [0, 5, 7.6, 13, 20].map((t) => like(motion.poseAt([], t), { ...squirrelAt(t), size: 1 }));
  expect(same).toEqual(Array(5).fill(true));
});

it("moves the whole path with one pin and keeps what was acted", () => {
  // Why this test matters: this is what the first grip promises.
  const motion = real();
  const pins = withPin(motion, [], 8, { x: 0, y: 0, z: 0.3 });
  const by = { x: 0 - squirrelAt(8).x, z: 0.3 - squirrelAt(8).z };
  for (const t of [0, 3, 5.5, 8, 14, 20]) {
    const acted = squirrelAt(t);
    expect(like(motion.poseAt(pins, t), { ...acted, x: acted.x + by.x, y: 0, z: acted.z + by.z }), `at ${t} s`).toBe(true);
  }
});

it("keeps a figure that a pin raised near the pin's place", () => {
  // Why this test matters: the steps were acted on the floor; on a table they
  // would lead over the edge and on through the air.
  const motion = createMotion({ track: (t) => ({ ...still, x: t - 5 }), lengthS: 10, surfaceAt: () => 0 });
  const raised = pinned(motion, [{ t: 5, x: 1, y: 0.5, z: 0.2 }]);
  const xs = Array.from({ length: 101 }, (_, i) => motion.poseAt(raised, i / 10).x);
  expect(Math.max(...xs.map((x) => Math.abs(x - 1)))).toBeLessThanOrEqual(RAISED_REACH_M);
  // Softly: small steps stay as they are, and no step is swallowed at once.
  expect(motion.poseAt(raised, 5.05).x - 1).toBeCloseTo(0.05, 2);
  expect(motion.poseAt(raised, 5.3).x).toBeGreaterThan(motion.poseAt(raised, 5.2).x + 0.02);
  // On the floor, and by less than a step up, the way keeps its length.
  const level = pinned(motion, [{ t: 5, x: 1, y: LEVEL_M / 2, z: 0.2 }]);
  expect(motion.poseAt(level, 9).x).toBeCloseTo(5);
});

it("jumps between two raised pins of one height, and the arc is above both", () => {
  // Why this test matters: from the sofa to the chair there is only air.
  const motion = made();
  const pins = pinned(motion, [
    { t: 1, x: 0, y: 0.36, z: 0 },
    { t: 9, x: 0.7, y: 0.34, z: 0 },
  ]);
  expect(motion.pathOf(pins).jumps).toHaveLength(1);
  expect(motion.poseAt(pins, 9 - HOP_S / 2).y).toBeGreaterThan(0.42);
  expect(motion.poseAt(pins, 5).x).toBeLessThanOrEqual(RAISED_REACH_M);
});

it("blends raised pins that are nearly at one place", () => {
  // Why this test matters: a small push on the table is no reason to jump.
  const motion = made(() => still);
  const at = (x) => pinned(motion, [{ t: 1, x: 0, y: 0.48, z: 0 }, { t: 6, x, y: 0.48, z: 0 }]);
  expect(motion.pathOf(at(0.09)).jumps).toEqual([]);
  expect(motion.poseAt(at(0.09), 6 - HOP_S / 2)).toMatchObject({ y: 0.48, airborne: false });
  expect(motion.pathOf(at(0.11)).jumps).toHaveLength(1);
});

it("jumps on the floor when the change is longer than the way walked", () => {
  // Why this test matters: a metre spread over a few steps is a slide.
  const motion = made();
  const jumps = (z) => motion.pathOf(pinned(motion, [{ t: 1, x: 0, y: 0, z: 0 }, { t: 5, x: 1, y: 0, z }])).jumps.length;
  expect([0.9, 1.1].map(jumps)).toEqual([0, 1]);
});

it("has the figure exactly where it was put at every pin's moment", () => {
  // Why this test matters: a pin that is only nearly kept cannot be trusted.
  const motion = real();
  fc.assert(
    fc.property(somePins(PIN_NEAR_S * 2), (spots) => {
      const pins = pinned(motion, spots);
      for (const { t, x, y, z, turn, logSize } of spots) {
        const pose = motion.poseAt(pins, t);
        expect(like(pose, { x, y, z, yaw: squirrelAt(t).yaw + turn, size: Math.exp(logSize) })).toBe(true);
        // And just before it: no step at the pin itself.
        expect(apart(motion.poseAt(pins, Math.max(0, t - 1e-6)), pose)).toBeLessThan(1e-3);
      }
    }),
    { numRuns: 60 },
  );
});

it("never slides while the recording stands, and never moves faster than a hop", () => {
  // Why this test matters: a sliding statue is the first thing an eye catches,
  // and a teleport the second.
  const motion = real();
  fc.assert(
    fc.property(somePins(3), (spots) => {
      const pins = pinned(motion, spots);
      const hops = motion.pathOf(pins).jumps;
      // Pins at one place do not hop: what is left between them is made up
      // for on the ground.
      const settled = pins.slice(1).reduce((sum, pin, i) => {
        const gap = apart(motion.poseAt([pins[i]], pin.t), motion.poseAt([pin], pin.t));
        const raised = pin.dy > LEVEL_M && pins[i].dy > LEVEL_M;
        return sum + (gap <= (raised ? LEVEL_M : SAME_PLACE_M) ? gap : 0);
      }, 0);
      let slid = 0;
      let fastest = 0;
      for (let t = FRAME_S; t <= LENGTH_S; t += FRAME_S) {
        const moved = apart(motion.poseAt(pins, t), motion.poseAt(pins, t - FRAME_S));
        const acted = apart(squirrelAt(t), squirrelAt(t - FRAME_S));
        const hopping = hops.some((h) => t >= h.from && t - FRAME_S <= h.to);
        if (acted === 0 && !hopping) slid += moved;
        if (hopping) fastest = Math.max(fastest, moved / FRAME_S);
      }
      expect(slid).toBeLessThan(settled + 1e-6);
      // 1.5 m/s for the acted walk, which goes on beneath a hop.
      expect(fastest).toBeLessThan(MAX_SPEED_M_S + 1.5);
    }),
    { numRuns: 25 },
  );
});

it("gives the same picture after a seek as when played through", () => {
  // Why this test matters: what is seen while paused must be what plays.
  const motion = real();
  const pins = pinned(motion, [
    { t: 1, x: -0.6, y: 0, z: 0.6 },
    { t: 8, x: 0, y: 0.48, z: -0.4, lookAt: "king" },
    { t: 16, x: 0.78, y: 0.34, z: 0.3 },
  ]);
  const times = Array.from({ length: 200 }, (_, i) => i / 10);
  const played = times.map((t) => motion.poseAt(pins, t));
  const fresh = real();
  const sought = times.toReversed().map((t) => fresh.poseAt(pins, t));
  expect(sought.toReversed()).toEqual(played);
});

it("bends a level path by the distance walked, not by the clock", () => {
  // Why this test matters: the figure stands from 4 to 6 s in the middle.
  const motion = made();
  const pins = pinned(motion, [
    { t: 1, x: 0, y: 0, z: 0 },
    { t: 9, x: 2, y: 0, z: 1 },
  ]);
  for (const [t, z] of [[1.9, 0], [3, 0.25], [4, 0.5], [5, 0.5], [6, 0.5], [7, 0.75], [8.2, 1]]) {
    expect(motion.poseAt(pins, t).z, `at ${t} s`).toBeCloseTo(z, 2);
  }
});

it("holds before the first pin and after the last", () => {
  // Why this test matters: the ends must not drift back to the recording.
  const motion = made();
  const pins = pinned(motion, [
    { t: 3, x: 0.5, y: 0, z: 0.4 },
    { t: 7, x: 1.5, y: 0, z: -0.4 },
  ]);
  expect(place(motion.poseAt(pins, 0))).toEqual({ x: 0, y: 0, z: 0.4 });
  expect(motion.poseAt(pins, 10).z).toBeCloseTo(-0.4);
});

it("holds, then hops up so that it lands at the second pin", () => {
  // Why this test matters: a figure that rises slowly through the air flies.
  const motion = made(() => still);
  const pins = pinned(motion, [
    { t: 1, x: 0, y: 0, z: 0 },
    { t: 6, x: 0.4, y: 0.5, z: 0 },
  ]);
  expect(place(motion.poseAt(pins, 6 - HOP_S))).toEqual({ x: 0, y: 0, z: 0 });
  const middle = motion.poseAt(pins, 6 - HOP_S / 2);
  expect(middle.x).toBeCloseTo(0.2);
  // Above the table's edge, not through it.
  expect(middle.y).toBeGreaterThan(0.5);
  expect(middle.airborne).toBe(true);
  expect(motion.poseAt(pins, 6).airborne).toBe(false);
  expect(motion.pathOf(pins).jumps).toEqual([{ from: 6 - HOP_S, to: 6, hops: 1 }]);
});

it("takes several hops for a longer way and lands on what is below", () => {
  // Why this test matters: one leap across the room looks like a throw.
  const motion = createMotion({ track: () => still, lengthS: 10, surfaceAt: (x) => (x > 1 ? 0.3 : 0) });
  const pins = pinned(motion, [
    { t: 1, x: 0, y: 0, z: 0 },
    { t: 8, x: 2.7 * HOP_REACH_M, y: 0.3, z: 0 },
  ]);
  expect(motion.pathOf(pins).jumps[0].hops).toBe(3);
  expect(motion.poseAt(pins, 8 - 2 * HOP_S).y).toBeCloseTo(0);
  expect(motion.poseAt(pins, 8 - HOP_S).y).toBeCloseTo(0.3);
});

it("hops also on level ground when the recording stands", () => {
  // Why this test matters: the other way out would be sliding.
  const motion = made(() => still);
  const pins = pinned(motion, [
    { t: 1, x: 0, y: 0, z: 0 },
    { t: 4, x: 0.5, y: 0, z: 0 },
  ]);
  expect(motion.poseAt(pins, 3).x).toBe(0);
  expect(motion.poseAt(pins, 4 - HOP_S / 2).y).toBeGreaterThan(0.05);
});

it("turns on the spot without a hop when only the turn differs", () => {
  // Why this test matters: a second pin for a look must not make it jump.
  const motion = made(() => still);
  let pins = withPin(motion, [], 1, { x: 0, y: 0, z: 0 });
  pins = withPin(motion, pins, 5, { turn: 1 });
  expect(motion.pathOf(pins).jumps).toEqual([]);
  expect(motion.poseAt(pins, 4).yaw).toBe(0);
  expect(motion.poseAt(pins, 5).yaw).toBeCloseTo(1);
  expect(motion.poseAt(pins, 5 - HOP_S / 2).y).toBe(0);
});

it("grows evenly: half the way between one half and two is one", () => {
  // Why this test matters: sizes multiply, so they blend in their logarithm.
  const motion = made();
  const pins = pinned(motion, [
    { t: 1, x: 0, logSize: Math.log(0.5) },
    { t: 9, x: 2, logSize: Math.log(2) },
  ]);
  expect(motion.poseAt(pins, 5).size).toBeCloseTo(1, 2);
});

it("looks at the other figure from its pin to the next, quick turns on top", () => {
  // Why this test matters: a figure locked onto its target is a robot.
  const track = (t) => ({ ...still, yaw: 2 + (t > 4 && t < 4.3 ? 0.6 : 0) });
  const motion = createMotion({ track, lengthS: 10, surfaceAt: () => 0, targets: { king: () => KING_AT } });
  let pins = withPin(motion, [], 2, { lookAt: "king" });
  pins = withPin(motion, pins, 8, { lookAt: null });
  const wanted = Math.atan2(-KING_AT.x, -KING_AT.z);
  expect(motion.poseAt(pins, 2).yaw).toBeCloseTo(wanted);
  expect(motion.poseAt(pins, 6.5).yaw).toBeCloseTo(wanted);
  expect(motion.poseAt(pins, 4.15).yaw - wanted).toBeGreaterThan(0.35);
  expect(motion.poseAt(pins, 8 - LOOK_BLEND_S).yaw).toBeCloseTo(wanted);
  expect(motion.poseAt(pins, 8).yaw).toBeCloseTo(2);
});

it("changes a pin close by and adds one elsewhere, where nothing else moves", () => {
  // Why this test matters: two pins a blink apart would make it jump there,
  // and tilting a head must not move the feet.
  const motion = real();
  let pins = withPin(motion, [], 8, { x: 0, y: 0.48, z: -0.4 });
  pins = withPin(motion, pins, 8 + PIN_NEAR_S / 2, { nod: 0.3 });
  expect(pins).toHaveLength(1);
  expect(pinNear(pins, 8 + PIN_NEAR_S / 2)).toBe(pins[0]);
  const before = motion.poseAt(pins, 3);
  pins = withPin(motion, pins, 3, { roll: 0.2 });
  expect(pins.map((pin) => pin.t)).toEqual([3, 8]);
  expect(like(motion.poseAt(pins, 3), { ...before, roll: before.roll + 0.2 })).toBe(true);
  expect(withoutPin(pins, pins[0].id).map((pin) => pin.t)).toEqual([8]);
});

it("tells the path in runs that join: standing, walking, hopping", () => {
  // Why this test matters: the page draws the way in the room from these.
  const motion = real();
  const plain = motion.pathOf([]);
  expect(plain.runs.map((run) => run.kind)).toEqual(["stand", "walk", "stand", "walk", "stand"]);
  const pins = pinned(motion, [
    { t: 1, x: -0.6, y: 0, z: 0.6 },
    { t: 8, x: 0, y: 0.48, z: -0.4 },
  ]);
  const { runs } = motion.pathOf(pins);
  expect(runs.map((run) => run.kind)).toEqual(["stand", "walk", "stand", "hop", "stand", "walk", "stand"]);
  for (let i = 1; i < runs.length; i++) expect(runs[i].from).toBe(runs[i - 1].to);
  expect(runs[3].points.every((p) => p.t >= 8 - HOP_S - 0.05 && p.t <= 8.05)).toBe(true);
});
