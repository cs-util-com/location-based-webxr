/**
 * Why these tests matter: a take holds only where the phone was. These rules
 * make a figure of it, and a person must not have to hold the phone at one
 * height for the king to stand on the floor and not in it.
 */
import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { Euler, Quaternion } from "three";
import { describe, expect, it } from "vitest";
import { headingOf, placeFigure, startPoint } from "./figure-place";
import { createHeadBodyMap } from "./head-body-map";

const RAD = Math.PI / 180;
const FIGURES = {
  king: { sizeM: 1.7, headM: 1.36 },
  jester: { sizeM: 1.7, headM: 1.3 },
  squirrel: { sizeM: 0.3, headM: 0.24 },
};
const HEIGHTS_M = [1.2, 1.4, 1.6];

/** The phone at a place, turned: yaw to the left, pitch up, roll. */
const phoneAt = (
  position: [number, number, number],
  yaw = 0,
  pitch = 0,
  roll = 0,
): Pose => {
  const q = new Quaternion().setFromEuler(
    new Euler(pitch * RAD, yaw * RAD, roll * RAD, "YXZ"),
  );
  return { position, rotation: [q.x, q.y, q.z, q.w] };
};
const near = (wanted: readonly number[]): unknown[] =>
  wanted.map((w): unknown => expect.closeTo(w, 9));

/** The figure of a new take, over a surface at the height `surfaceY`. */
const placeOver = (
  first: Pose,
  figure: { readonly sizeM: number; readonly headM: number },
  surfaceY: number,
): ReturnType<typeof placeFigure> =>
  placeFigure(first, figure, {
    surfaceY,
    startPoint: startPoint(first, figure.sizeM),
  });

describe("a figure of a person's size", () => {
  // The heights at which a person holds a phone, from the belly to the eyes.
  it.each(
    HEIGHTS_M.flatMap((h) =>
      (["king", "jester"] as const).map((name) => [name, h] as const),
    ),
  )("is the same %s with the phone held at %s m", (name, h) => {
    const figure = FIGURES[name];
    const first = phoneAt([2, h, -3], 30, -20);
    expect(startPoint(first, figure.sizeM)).toEqual(near([2, -3]));
    const at = placeOver(first, figure, 0);
    // It stands on the floor under the phone, its head at its own height.
    const begun = at(first);
    expect(begun.feet).toEqual(near([2, 0, -3]));
    expect(begun.head.position).toEqual(near([0, figure.headM, 0]));
    // Then it moves as the phone does, however high that is held.
    const later = at(phoneAt([2.5, h - 0.05, -4], 90));
    expect(later.feet).toEqual(near([2.5, 0, -4]));
    expect(later.head.position).toEqual(near([0, figure.headM - 0.05, 0]));
  });

  // Why this test matters: where a character looks is half of the acting.
  it("turns its head as the phone turns", () => {
    const turned = phoneAt([0, 1.4, 0], 75, -10, 5);
    const at = placeOver(phoneAt([0, 1.4, 0]), FIGURES.king, 0);
    expect(at(turned).head.rotation).toEqual(turned.rotation);
  });

  // Why this test matters: a crouching king bends down; he does not sink
  // into the floor.
  it("keeps its feet on the floor when the phone goes down", () => {
    const at = placeOver(phoneAt([0, 1.4, 0]), FIGURES.king, 0.2);
    const { feet, head } = at(phoneAt([0, 0.9, 0]));
    expect(feet).toEqual(near([0, 0.2, 0]));
    expect(head.position).toEqual(near([0, FIGURES.king.headM - 0.5, 0]));
  });
});

describe("a small figure", () => {
  const { squirrel } = FIGURES;

  // On the floor, a bench and a fountain's rim: the surface is measured by
  // the caller, below the point asked for.
  it.each(
    HEIGHTS_M.flatMap((h) => [0, 0.45, 0.6].map((surface) => [h, surface])),
  )(
    "stands 0.4 m in front of a phone at %s m, on a surface at %s m",
    (h, surface) => {
      const first = phoneAt([1, h, 1], 90, -35);
      expect(startPoint(first, squirrel.sizeM)).toEqual(near([0.6, 1]));
      const at = placeOver(first, squirrel, surface);
      expect(at(first).feet).toEqual(near([0.6, surface, 1]));
      expect(at(first).head.position).toEqual(near([0, squirrel.headM, 0]));
    },
  );

  // Why this test matters: the person moves the squirrel by moving the
  // phone. A figure that swung round the phone at each turn could not look
  // to the side without sliding over the bench.
  it("moves one to one with the phone and turns on the spot", () => {
    const first = phoneAt([0, 1.2, 0]);
    const at = placeOver(first, squirrel, 0.45);
    expect(at(phoneAt([0.3, 1.2, -0.2])).feet).toEqual(near([0.3, 0.45, -0.6]));
    const turned = at(phoneAt([0, 1.2, 0], 90));
    expect(turned.feet).toEqual(near([0, 0.45, -0.4]));
    expect(turned.head.rotation).toEqual(near(phoneAt([0, 0, 0], 90).rotation));
  });

  // Why this test matters: a squirrel moves in hops. Without the lift it would
  // slide along the bench.
  it("is lifted by a hop", () => {
    const at = placeOver(phoneAt([0, 1.2, 0]), squirrel, 0.45);
    const { feet, head } = at(phoneAt([0, 1.3, 0]));
    expect(feet).toEqual(near([0, 0.45, -0.4]));
    expect(head.position).toEqual(near([0, squirrel.headM + 0.1, 0]));
    const { bob, lift } = createHeadBodyMap(squirrel)(head, 0);
    expect(bob + lift).toBeCloseTo(0.1, 9);
    expect(lift).toBeGreaterThan(0.08);
  });

  // Why this test matters: from a bench to the floor is further than the
  // squirrel is high. Held on the bench it would be squashed to less than
  // nothing.
  it("comes down whole from a bench", () => {
    const at = placeOver(phoneAt([0, 1.2, 0]), squirrel, 0.45);
    const { feet, head } = at(phoneAt([0, 0.75, -0.3]));
    expect(feet).toEqual(near([0, 0, -0.7]));
    expect(head.position).toEqual(near([0, squirrel.headM, 0]));
  });

  // Why this test matters: a hand sinks while it acts. A squirrel on the floor
  // would sink into it, and one below the stage would jump up to it.
  it.each([
    ["the floor", 0, 0],
    ["a bench", 0.45, 0],
    ["a step below the stage", -0.2, -0.2],
  ])("does not sink below the floor from %s", (_name, surface, lowest) => {
    const at = placeOver(phoneAt([0, 1.2, 0]), squirrel, surface);
    const { feet, head } = at(phoneAt([0, 0.3, 0]));
    expect(feet).toEqual(near([0, lowest, -0.4]));
    expect(head.position).toEqual(near([0, squirrel.headM, 0]));
  });

  // Why this test matters: a person who acts a squirrel looks down at it, and
  // may turn the phone on its side. Straight down, in front is where the top
  // of the phone points, and a direction taken from the camera would be noise;
  // before that the phone's edge would put the squirrel to the side.
  it.each([
    ["ahead", 0, 0],
    ["down at 80 degrees", -80, 0],
    ["straight down", -90, 0],
    ["past straight down", -100, 0],
    ["ahead, held sideways", 0, 90],
    ["down at 50 degrees, tilted", -50, 20],
    ["down at 60 degrees, held sideways", -60, 90],
    ["down at 60 degrees, held sideways the other way", -60, -90],
    ["down at 70 degrees, held sideways", -70, 90],
  ])("is in front of a phone that looks %s", (_name, pitch, roll) => {
    for (const yaw of [0, 60, -150]) {
      const phone = phoneAt([0, 1.2, 0], yaw, pitch, roll);
      expect(startPoint(phone, squirrel.sizeM)).toEqual(
        near([-0.4 * Math.sin(yaw * RAD), -0.4 * Math.cos(yaw * RAD)]),
      );
      expect(headingOf(phone)).toBeCloseTo(yaw * RAD, 9);
    }
  });
});

// Why this test matters: the limit decides between two ways to act. A child
// of a metre is played from inside, a cat is carried.
it.each([
  [0.3, true],
  [0.99, true],
  [1, false],
  [1.2, false],
  [1.7, false],
])("a figure of %s m is small: %s", (sizeM, small) => {
  const [x, z] = startPoint(phoneAt([0, 1.4, 0]), sizeM);
  expect(Math.hypot(x, z)).toBeCloseTo(small ? 0.4 : 0, 9);
});

// Why this test matters: how far in front of the phone a small figure stands
// may change. A take that was recorded before must stay where it was acted.
it("stands where its take says, not where the rule would put it now", () => {
  const first = phoneAt([0, 1.2, 0]);
  const stand = { surfaceY: 0.45, startPoint: [0.1, -0.7] } as const;
  const at = placeFigure(first, FIGURES.squirrel, stand);
  expect(at(first).feet).toEqual(near([0.1, 0.45, -0.7]));
  expect(at(phoneAt([1, 1.2, 0])).feet).toEqual(near([1.1, 0.45, -0.7]));
});
