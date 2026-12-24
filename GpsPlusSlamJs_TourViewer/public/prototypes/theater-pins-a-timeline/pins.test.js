// Tests for how pins correct a recorded take.
import { describe, expect, it } from "vitest";

import { LENGTH_S, RECORDED } from "./performance.js";
import {
  JUMP_REACH_M,
  JUMP_S,
  LOOK_S,
  STAY_M,
  airStretches,
  changePin,
  correctionAt,
  figureAt,
  jumpsBetween,
  placeAt,
  prepareTake,
  removePin,
} from "./pins.js";
import { groundAt } from "./set.js";

const squirrel = prepareTake(RECORDED.squirrel, LENGTH_S);
const FLOOR = { x: -0.5, y: 0, z: 0.8 };
const TABLE = { x: 0.05, y: 0.62, z: -0.1 };
const CHAIR = { x: 1.1, y: 0.45, z: 0.05 };
const story = [
  [2, FLOOR],
  [8, TABLE],
  [15.4, CHAIR],
].reduce((pins, [t, place]) => placeAt(squirrel, pins, t, place, { groundAt }), []);
const place = ({ x, y, z }) => ({ x, y, z });
/** The largest difference between two places, metres. */
const apart = (got, want) => Math.max(...Object.keys(want).map((key) => Math.abs(got[key] - want[key])));
const SAME_M = 1e-9;
/** A take that walks `speed` m/s between two moments and stands otherwise. */
const walker = (from, to, speed) =>
  prepareTake((t) => ({ x: speed * (Math.min(to, Math.max(from, t)) - from), y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, rise: 0 }), 20);

describe("where a pinned figure is", () => {
  it("stands exactly where it was put, at every pin's moment", () => {
    // Why this test matters: a figure that is not where the finger left it
    // makes every further correction pointless.
    for (const [t, want] of [[2, FLOOR], [8, TABLE], [15.4, CHAIR]]) {
      expect(apart(place(figureAt(squirrel, story, t, { groundAt })), want)).toBeLessThan(SAME_M);
    }
  });

  it("moves the whole path with a single pin", () => {
    // Why this test matters: the first grip has to bring all of the take
    // along, not only the moment it was made at.
    const pins = placeAt(squirrel, [], 8, { x: 0.6, y: 0, z: 0.9 });
    const shift = correctionAt(squirrel, pins, 8);
    for (let t = 0; t <= LENGTH_S; t += 0.5) expect(apart(correctionAt(squirrel, pins, t), place(shift))).toBeLessThan(SAME_M);
  });

  it("holds the nearest correction before the first and after the last pin", () => {
    // Why this test matters: outside the pins there is nothing to bend to.
    expect(apart(correctionAt(squirrel, story, 0), place(story[0]))).toBeLessThan(SAME_M);
    const end = figureAt(squirrel, story, LENGTH_S, { groundAt });
    expect(Math.hypot(end.x - CHAIR.x, end.y - CHAIR.y, end.z - CHAIR.z)).toBeLessThan(0.05);
  });

  it("leaves the recording as it is without pins", () => {
    // Why this test matters: the recording must never be lost or changed.
    for (const t of [0, 5.2, 13, 20]) {
      const recorded = RECORDED.squirrel(t);
      expect(apart(place(figureAt(squirrel, [], t)), place(recorded))).toBeLessThan(SAME_M);
      expect(figureAt(squirrel, [], t).size).toBe(1);
    }
  });
});

describe("the way between two pins", () => {
  it("follows the walked distance on one height, so that who stands does not slide", () => {
    // Why this test matters: a correction that runs by the clock pushes a
    // standing figure over the floor.
    const take = walker(6, 8, 0.5);
    let pins = placeAt(take, [], 2, { x: 0, y: 0, z: 0 });
    pins = placeAt(take, pins, 12, { x: 1.6, y: 0, z: 0.4 });
    expect(jumpsBetween(take, ...pins)).toBeNull();
    for (const t of [3, 4.5, 5.7]) expect(apart(figureAt(take, pins, t), { x: 0, z: 0 })).toBeLessThan(SAME_M);
    for (const t of [8.3, 10, 11.9]) expect(apart(figureAt(take, pins, t), { x: 1.6, z: 0.4 })).toBeLessThan(SAME_M);
    const half = figureAt(take, pins, 7);
    expect(half.x).toBeCloseTo(0.8, 1);
  });

  it("counts a hand's sway as standing", () => {
    // Why this test matters: a held phone is never quite still, and its sway
    // must not carry a figure along between two pins.
    const pins = [[1, 0], [4, 0.3]].reduce(
      (all, [t, dx]) => {
        const at = RECORDED.squirrel(t);
        return placeAt(squirrel, all, t, { x: at.x + dx, y: 0, z: at.z });
      },
      [],
    );
    expect(jumpsBetween(squirrel, ...pins)).not.toBeNull();
    expect(correctionAt(squirrel, pins, 3).x).toBeCloseTo(0, 9);
  });

  it("holds and then jumps when the second pin is on another height", () => {
    // Why this test matters: between floor and table a figure would float.
    const jump = jumpsBetween(squirrel, story[0], story[1]);
    expect(jump.to).toBe(8);
    expect(jump.to - jump.from).toBeCloseTo(jump.hops * JUMP_S, 9);
    expect(apart(correctionAt(squirrel, story, jump.from - 0.01), place(story[0]))).toBeLessThan(SAME_M);
    const mid = correctionAt(squirrel, story, (jump.from + jump.to) / 2 + 0.1, { groundAt });
    expect(mid.y).toBeGreaterThan(0.3);
  });

  it("takes one jump up to its reach and several for more", () => {
    // Why this test matters: a small figure that flies through the whole room
    // in one leap looks thrown.
    const still = walker(0, 0, 0);
    const hopsFor = (metres) => {
      const pins = placeAt(still, placeAt(still, [], 1, { x: 0, y: 0, z: 0 }), 10, { x: metres, y: 0, z: 0 });
      return jumpsBetween(still, ...pins).hops;
    };
    expect(hopsFor(JUMP_REACH_M)).toBe(1);
    expect(hopsFor(JUMP_REACH_M + 0.01)).toBe(2);
    expect(hopsFor(2.3)).toBe(3);
  });

  it("lands on the furniture in between, never inside it", () => {
    // Why this test matters: a landing at half height sinks into the table.
    const pins = placeAt(squirrel, placeAt(squirrel, [], 8, { x: -0.4, y: 0.62, z: -0.1 }), 11, CHAIR);
    const jump = jumpsBetween(squirrel, ...pins);
    expect(jump.hops).toBe(2);
    const landing = figureAt(squirrel, pins, jump.from + JUMP_S, { groundAt });
    expect(landing.x).toBeLessThan(0.6);
    expect(landing.y).toBeCloseTo(groundAt(landing.x, landing.z), 6);
  });

  it("jumps between two raised pins of the same height", () => {
    // Why this test matters: from the sofa to a chair just as high there is
    // nothing to walk on, however far the recording walked.
    const take = walker(6, 9, 0.6);
    const pins = [[4, 0], [12, 1.5]].reduce((all, [t, x]) => placeAt(take, all, t, { x, y: 0.45, z: 0 }), []);
    const jump = jumpsBetween(take, ...pins);
    // The held figure has come up to STAY_M nearer by then.
    expect(jump).toMatchObject({ isHop: true, hops: 2 });
    const before = figureAt(take, pins, jump.from - 0.01);
    expect(before.x).toBeLessThan(STAY_M);
    expect(figureAt(take, pins, jump.to - JUMP_S / 2).y).toBeGreaterThan(0.45);
  });

  it("blends between raised pins that are nearly at one place", () => {
    // Why this test matters: a pin that nudges a seated figure must not make
    // it hop.
    const still = walker(0, 0, 0);
    const pins = [[2, 0], [6, 0.09]].reduce((all, [t, x]) => placeAt(still, all, t, { x, y: 0.45, z: 0 }), []);
    expect(jumpsBetween(still, ...pins).isHop).toBe(false);
    for (let t = 2; t <= 6; t += 0.05) expect(figureAt(still, pins, t).y).toBeCloseTo(0.45, 9);
  });

  it("rises above both ends of a jump", () => {
    // Why this test matters: an arc below the higher end goes through the
    // table's edge.
    for (const [y0, y1] of [[0, 0.62], [0.62, 0], [0.45, 0.45]]) {
      const still = walker(0, 0, 0);
      const pins = placeAt(still, placeAt(still, [], 1, { x: 0, y: y0, z: 0 }), 5, { x: 0.4, y: y1, z: 0 });
      const { from, to } = jumpsBetween(still, ...pins);
      const heights = Array.from({ length: 61 }, (_, i) => figureAt(still, pins, from + ((to - from) * i) / 60).y);
      expect(Math.max(...heights)).toBeGreaterThan(Math.max(y0, y1) + 0.1);
    }
  });

  it("only blends when turn or size differ and the place does not", () => {
    // Why this test matters: a figure that hops because its head was tilted
    // looks broken.
    let pins = changePin(squirrel, [], 1, {});
    pins = changePin(squirrel, pins, 4, { roll: 0.4, logSize: Math.log(1.5) });
    for (let t = 1; t <= 4; t += 0.05) expect(apart(correctionAt(squirrel, pins, t), { x: 0, y: 0, z: 0 })).toBeLessThan(SAME_M);
    expect(figureAt(squirrel, pins, 4).size).toBeCloseTo(1.5, 9);
    expect(figureAt(squirrel, pins, 3.7).size).toBeGreaterThan(1);
  });

  it("fits its jumps between two pins that are close together", () => {
    // Why this test matters: jumps that begin before the first pin would move
    // the figure away from it.
    let pins = placeAt(squirrel, [], 8, TABLE);
    pins = placeAt(squirrel, pins, 8.5, CHAIR);
    const jump = jumpsBetween(squirrel, ...pins);
    expect(jump.from).toBeGreaterThanOrEqual(8);
    expect(apart(place(figureAt(squirrel, pins, 8)), TABLE)).toBeLessThan(SAME_M);
    expect(apart(place(figureAt(squirrel, pins, 8.5)), CHAIR)).toBeLessThan(SAME_M);
  });
});

describe("a raised figure", () => {
  const take = walker(8, 12, 0.5);
  const pins = placeAt(take, [], 9, TABLE);
  const from = (t) => figureAt(take, pins, t).x - TABLE.x;

  it("stays near its pin while the recording walks on", () => {
    // Why this test matters: it would walk off the table through the air.
    expect(apart(place(figureAt(take, pins, 9)), TABLE)).toBeLessThan(SAME_M);
    for (let t = 0; t <= 20; t += 0.25) expect(Math.abs(from(t))).toBeLessThanOrEqual(STAY_M);
    expect(from(20)).toBeGreaterThan(0.9 * STAY_M);
  });

  it("still takes its small steps as they were acted, without a hard edge", () => {
    // Why this test matters: a figure frozen on its pin has lost the acting,
    // and one that stops dead at a border looks held.
    expect(from(9.02) / 0.01).toBeCloseTo(1, 2);
    const steps = Array.from({ length: 30 }, (_, i) => from(9.1 + i / 10) - from(9 + i / 10));
    steps.slice(1).forEach((step, i) => {
      expect(step).toBeGreaterThan(0);
      expect(step).toBeLessThanOrEqual(steps[i]);
    });
  });

  it("keeps its place when a pin is added that changes nothing", () => {
    // Why this test matters: the new pin holds what is seen, which is the
    // limited step and not the recorded one.
    const more = changePin(take, pins, 11, {});
    expect(apart(place(figureAt(take, more, 11)), place(figureAt(take, pins, 11)))).toBeLessThan(SAME_M);
    expect(jumpsBetween(take, ...more).isHop).toBe(false);
  });
});

describe("over the whole take", () => {
  it("never moves further in a picture than a jump does", () => {
    // Why this test matters: one step too large is a figure that teleports.
    const dt = 1 / 60;
    // A jump's steepest moment: onto the table with the arc above it.
    const FASTEST = 6;
    let last = figureAt(squirrel, story, 0, { groundAt });
    for (let i = 1; i <= LENGTH_S / dt; i++) {
      const now = figureAt(squirrel, story, i * dt, { groundAt });
      const across = Math.hypot(now.x - last.x, now.z - last.z);
      expect(across).toBeLessThan((JUMP_REACH_M / JUMP_S + 1) * dt);
      expect(Math.abs(now.y - last.y)).toBeLessThan(FASTEST * dt);
      last = now;
    }
  });

  it("shows the same picture after a seek as after playing there", () => {
    // Why this test matters: the pin is made on the picture that a seek
    // shows, and judged on the one that playing shows.
    const played = [];
    for (let i = 0; i <= 400; i++) played.push(figureAt(squirrel, story, i / 20, { groundAt }));
    for (const i of [390, 12, 155, 149, 301, 0]) {
      expect(figureAt(squirrel, story, i / 20, { groundAt })).toEqual(played[i]);
    }
  });

  it("names the stretches that hang in the air, and none in the finished story", () => {
    // Why this test matters: a pin near the table's edge can still leave
    // part of the way beside it; the strip shows where.
    expect(airStretches(squirrel, story, groundAt)).toEqual([]);
    // From the middle of the table the steps do not reach its edge.
    expect(airStretches(squirrel, placeAt(squirrel, [], 8, TABLE), groundAt)).toEqual([]);
    const atEdge = airStretches(squirrel, placeAt(squirrel, [], 8, { ...TABLE, z: 0.2 }), groundAt);
    expect(atEdge[0].from).toBe(0);
    expect(atEdge[0].to).toBeGreaterThan(4);
  });
});

describe("what else a pin holds", () => {
  const whereIs = () => ({ x: -0.9, z: -0.7, headY: 1.3 });

  it("looks at someone from its pin to the next one", () => {
    // Why this test matters: who is looked at is a decision for a part of the
    // scene, not for all of it.
    let pins = placeAt(squirrel, [], 6, TABLE);
    pins = changePin(squirrel, pins, 6, { lookAt: "king" });
    pins = placeAt(squirrel, pins, 15, CHAIR);
    pins = changePin(squirrel, pins, 15, { lookAt: null });
    const off = (t) => {
      const at = figureAt(squirrel, pins, t, { whereIs });
      const towards = Math.atan2(at.x + 0.9, at.z + 0.7);
      return Math.abs(Math.atan2(Math.sin(at.yaw - towards), Math.cos(at.yaw - towards)));
    };
    // The actor's own quick turns stay on top, so it is near and not exact.
    for (const t of [6, 8, 11]) expect(off(t)).toBeLessThan(0.35);
    const free = changePin(squirrel, pins, 6, { lookAt: null });
    for (const t of [6 - LOOK_S - 0.01, 15, 18]) {
      expect(figureAt(squirrel, pins, t, { whereIs }).yaw).toBeCloseTo(figureAt(squirrel, free, t, { whereIs }).yaw, 9);
    }
  });

  it("makes a new pin that changes nothing but what was asked for", () => {
    // Why this test matters: tilting a head must not move the figure.
    const pins = changePin(squirrel, story, 11, { nod: 0.3 });
    expect(pins).toHaveLength(4);
    expect(place(figureAt(squirrel, pins, 11))).toEqual(place(figureAt(squirrel, story, 11)));
    expect(changePin(squirrel, pins, 11, { nod: 0.1 })).toHaveLength(4);
    expect(removePin(pins, pins[2].id)).toEqual(story);
  });
});
