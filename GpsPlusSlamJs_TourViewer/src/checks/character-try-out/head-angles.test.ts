/**
 * Why these tests matter: a finger and a phone both have to turn the figure
 * the way a person expects without thinking. A wrong sign is seen at once on
 * the page and by no type check.
 */
import { describe, expect, it } from "vitest";
import {
  dragged,
  eased,
  LIMITS,
  phoneRotation,
  phoneTurn,
  REST,
  twisted,
} from "./head-angles";

const RAD = Math.PI / 180;
const SPAN = 400;

describe("a finger", () => {
  it("turns the head to where it goes, and nods it down", () => {
    const right = dragged("head", REST, { x: 40, y: 0 }, SPAN);
    expect(right.yaw).toBeGreaterThan(0.2);
    expect(right.pitch).toBeCloseTo(0, 12);
    const down = dragged("head", REST, { x: 0, y: 40 }, SPAN);
    expect(down.pitch).toBeLessThan(-0.1);
    expect(down.yaw).toBe(0);
  });

  it("keeps the head within what a neck does", () => {
    const far = dragged("head", REST, { x: 9999, y: 9999 }, SPAN);
    expect(far.yaw).toBeCloseTo(LIMITS.headYaw, 12);
    expect(far.pitch).toBeCloseTo(-LIMITS.pitch, 12);
  });

  // Why this test matters: the back is the reason to drag the body, and a
  // thumb has less than half of a narrow screen for it.
  it("turns the body up to its back within half a figure's height", () => {
    const { yaw, pitch } = dragged("body", REST, { x: 200, y: 90 }, SPAN);
    expect(yaw).toBeCloseTo(Math.PI, 12);
    expect(pitch).toBe(0);
  });

  it("goes on from where the figure is", () => {
    const from = { yaw: 0.3, pitch: 0.1, roll: 0.2 };
    expect(dragged("head", from, { x: 0, y: 0 }, SPAN)).toEqual(from);
  });

  it("tilts the head with two fingers, within its limit", () => {
    expect(twisted(REST, 0.3).roll).toBeCloseTo(0.3, 12);
    expect(twisted(REST, -3).roll).toBeCloseTo(-LIMITS.roll, 12);
  });
});

describe("the phone's angles", () => {
  const upright = { alpha: 0, beta: 90, gamma: 0 };

  // Why this test matters: this is the pose that AR gives for the same phone;
  // the figure's code reads nothing else.
  it("are no turn at all for a phone held upright towards north", () => {
    const [x, y, z, w] = phoneRotation(upright, 0)!;
    expect(Math.hypot(x, y, z)).toBeCloseTo(0, 9);
    expect(Math.abs(w)).toBeCloseTo(1, 9);
  });

  it.each([
    ["turned to the left", { alpha: 20, beta: 90, gamma: 0 }, "yaw", 20],
    ["tipped back", { alpha: 0, beta: 110, gamma: 0 }, "pitch", 20],
    ["tipped forward", { alpha: 0, beta: 70, gamma: 0 }, "pitch", -20],
  ] as const)("say how it was %s", (_, angles, channel, deg) => {
    const turn = phoneTurn(
      phoneRotation(upright, 0)!,
      phoneRotation(angles, 0)!,
    );
    expect(turn).toMatchObject({ [channel]: expect.closeTo(deg * RAD, 9) });
  });

  // Why this test matters: with the screen on its side the phone's own axes
  // are a quarter turn off, and a nod would become a tilt.
  it("mean the same with the screen on its side", () => {
    // On its left side, towards north, then tipped back about the horizon.
    const zero = phoneRotation({ alpha: 90, beta: 0, gamma: -90 }, 90)!;
    const now = phoneRotation({ alpha: 90, beta: 0, gamma: -70 }, 90)!;
    const turn = phoneTurn(zero, now);
    expect(Math.abs(turn.pitch)).toBeCloseTo(20 * RAD, 9);
    expect(turn.yaw).toBeCloseTo(0, 9);
    expect(turn.roll).toBeCloseTo(0, 9);
  });

  it.each([
    { alpha: null, beta: null, gamma: null },
    { alpha: 0, beta: Number.NaN, gamma: 0 },
  ])("are nothing where the sensor gives nothing: %o", (angles) => {
    expect(phoneRotation(angles, 0)).toBeNull();
  });
});

describe("following", () => {
  it("covers half of the way in its half-life, at any frame rate", () => {
    const to = { yaw: 1, pitch: 0.4, roll: -0.2 };
    let small = REST;
    for (let i = 0; i < 10; i++) small = eased(small, to, 0.01, 0.1);
    expect(small.yaw).toBeCloseTo(0.5, 9);
    expect(eased(REST, to, 0.1, 0.1).pitch).toBeCloseTo(0.2, 9);
  });

  // Why this test matters: a phone that is turned past the back would
  // otherwise spin the figure round the long way.
  it("takes the short way past the back", () => {
    const from = { ...REST, yaw: 175 * RAD };
    const next = eased(from, { ...REST, yaw: -175 * RAD }, 0.1, 0.1);
    expect(Math.abs(next.yaw)).toBeCloseTo(Math.PI, 9);
  });
});
