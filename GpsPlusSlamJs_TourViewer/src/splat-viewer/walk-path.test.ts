/**
 * Why these tests matter: the camera goes where this module says. A line
 * that is mirrored, turned or joined over a tracking jump would lead a
 * person through walls or look at the wrong side of the street, and a hand's
 * shake that is not averaged away makes people dizzy.
 */
import { describe, expect, it } from "vitest";

import type { WalkedLine } from "../splat-view/splat-package-format.js";
import { nearestMetre, paceAt, poseAt, walkPath } from "./walk-path.js";

type Point = WalkedLine[number][number];

const point = (
  atM: number,
  position: Point["position"],
  look: Point["look"] = [0, 0, -1],
): Point => ({ atM, position, look });

const pathOf = (line: WalkedLine) => {
  const path = walkPath(line);
  if (path === null) throw new Error("no path");
  return path;
};

/** A straight walk of `metres` towards -z, a point per metre. */
const straight = (metres: number, change = (p: Point): Point => p) =>
  Array.from({ length: metres + 1 }, (_, i) => change(point(i, [0, 1.5, -i])));

describe("the camera's way along the walked line", () => {
  // Why: three.js turns a camera about y from -z, counter-clockwise seen
  // from above. One wrong sign mirrors every bend.
  it.each<[string, Point["look"], number, number]>([
    ["ahead, along -z", [0, 0, -1], 0, 0],
    ["to the left, along -x", [-1, 0, 0], Math.PI / 2, 0],
    ["to the right, along +x", [1, 0, 0], -Math.PI / 2, 0],
    ["30 degrees down", [0, -0.5, -Math.sqrt(0.75)], 0, -Math.PI / 6],
  ])("looks where the camera looked: %s", (_what, look, yaw, pitch) => {
    const path = pathOf([straight(10, (p) => ({ ...p, look }))]);
    const pose = poseAt(path, 5);
    expect(pose.yaw).toBeCloseTo(yaw, 6);
    expect(pose.pitch).toBeCloseTo(pitch, 6);
  });

  it("stands at the recorded place and height, between two points too", () => {
    const pose = poseAt(pathOf([straight(10)]), 4.5);
    expect(pose.position[0]).toBeCloseTo(0, 6);
    expect(pose.position[1]).toBeCloseTo(1.5, 6);
    expect(pose.position[2]).toBeCloseTo(-4.5, 6);
  });

  // Why: between two pieces nobody knows how the walk went on. An average
  // over the jump would put the camera in the wall between them.
  it("never averages over the gap between two pieces", () => {
    const far = straight(5).map((p) => ({
      ...p,
      atM: p.atM + 20,
      position: [40, 1.5, p.position[2]] as const,
    }));
    const path = pathOf([straight(10), far]);
    expect(poseAt(path, 10).position[0]).toBeCloseTo(0, 6);
    expect(poseAt(path, 20).position[0]).toBeCloseTo(40, 6);
    // In the gap it stands at the nearer end, never between them.
    expect(poseAt(path, 13).position[0]).toBeCloseTo(0, 6);
    expect(poseAt(path, 18).position[0]).toBeCloseTo(40, 6);
  });

  it("evens out a hand's sway, and keeps both ends where they were", () => {
    const sway = (p: Point): Point => ({
      ...p,
      position: [p.atM % 2 === 0 ? 0.06 : -0.06, 1.5, p.position[2]],
    });
    const path = pathOf([straight(20, sway)]);
    for (let m = 5; m <= 15; m += 0.5) {
      expect(Math.abs(poseAt(path, m).position[0])).toBeLessThan(0.02);
    }
    expect(poseAt(path, 0).position[0]).toBeCloseTo(0.06, 6);
    expect(poseAt(path, 20).position[2]).toBeCloseTo(-20, 6);
  });

  // Why: held straight down for a moment, a phone looks in no direction of
  // the compass; the view must keep the one before, not spin.
  it("keeps its direction where the camera looked straight down", () => {
    const down = straight(12, (p) => ({
      ...p,
      look: p.atM > 6 ? [0, -1, 0] : [1, 0, 0],
    }));
    const pose = poseAt(pathOf([down]), 11);
    expect(pose.yaw).toBeCloseTo(-Math.PI / 2, 3);
    expect(pose.pitch).toBeLessThan(-1);
    expect(pose.pitch).toBeGreaterThan(-Math.PI / 2);
  });

  // Why: somebody who ends the walk turning on the spot takes several photos
  // at its last metre. The view must end where they looked last.
  it("ends with the look of the last photo at the last metre", () => {
    const turned = [
      ...straight(5),
      point(5, [0, 1.5, -5], [-1, 0, 0]),
      point(5, [0, 1.5, -5], [0, 0, 1]),
      point(5, [0, 1.5, -5], [1, 0, 0]),
    ];
    expect(poseAt(pathOf([turned]), 5).yaw).toBeCloseTo(-Math.PI / 2, 6);
    expect(poseAt(pathOf([turned]), 99).yaw).toBeCloseTo(-Math.PI / 2, 6);
    // Nobody walked at all: the same.
    const stood = [point(0, [0, 1.5, 0]), point(0, [0, 1.5, 0], [1, 0, 0])];
    expect(poseAt(pathOf([stood]), 0).yaw).toBeCloseTo(-Math.PI / 2, 6);
  });

  it("knows one place of a piece with a single photo", () => {
    const path = pathOf([[point(3, [1, 2, 3], [1, 0, 0])]]);
    expect(poseAt(path, 3).position).toEqual([1, 2, 3]);
    expect(poseAt(path, 99).yaw).toBeCloseTo(-Math.PI / 2, 6);
  });

  // Why: the reader checks each piece on its own. Two pieces over the same
  // metres would stand the person in two places at once.
  it("takes no line without a point, or with pieces that overlap", () => {
    expect(walkPath([])).toBeNull();
    expect(walkPath([straight(5), straight(5)])).toBeNull();
    // Rounded to the same metre is no overlap.
    const next = [point(5, [9, 1.5, 0]), point(6, [9, 1.5, -1])];
    expect(walkPath([straight(5), next])).not.toBeNull();
  });
});

describe("the pace of the walk", () => {
  it("is a slow walk on a straight line", () => {
    expect(paceAt(pathOf([straight(10)]), 5)).toBeCloseTo(1.2, 6);
  });

  // Why: a view that swings round fast is what makes people sick.
  it("slows down where the view turns", () => {
    const turning = straight(20, (p) => {
      const yaw = p.atM * 0.4;
      return { ...p, look: [-Math.sin(yaw), 0, -Math.cos(yaw)] };
    });
    const pace = paceAt(pathOf([turning]), 10);
    expect(pace).toBeLessThan(1);
    expect(pace * 0.4).toBeLessThan(0.4);
  });
});

// Why: averaged over much less, each sway of the hand gets through; over much
// more, a corner is cut so far that the way leads through the wall beside it.
// Both are read off the way itself: how near it passes to a sharp corner.
it("smooths over about a metre", () => {
  // 10 m along -z, then 10 m along -x.
  const corner = Array.from({ length: 201 }, (_, i) => {
    const atM = i / 10;
    const [left, ahead] = [Math.max(0, atM - 10), Math.min(10, atM)];
    return point(atM, [-left, 1.5, -ahead]);
  });
  const [x, , z] = poseAt(pathOf([corner]), 10).position;
  const cut = Math.hypot(x, z + 10);
  expect(cut).toBeGreaterThan(0.25);
  expect(cut).toBeLessThan(0.75);
});

describe("the nearest metre", () => {
  // There and back again, 0.4 m beside the way there.
  const path = walkPath([
    Array.from({ length: 41 }, (_, atM) => ({
      atM,
      position: [atM < 20 ? 0 : 0.4, 1.5, atM < 20 ? -atM : atM - 40] as const,
      look: [0, 0, -1] as const,
    })),
  ])!;
  // Why: each flip between the two ways loads one stretch and drops another.
  it("stays on the way one is on where another passes close by", () => {
    expect(nearestMetre(path, [0.4, 1.5, -10], 10)).toBe(10);
    expect(nearestMetre(path, [0, 1.5, -10], 30)).toBe(30);
  });
  it("is another part of the walk once that is clearly nearer", () => {
    expect(nearestMetre(path, [0, 1.5, -2], 20)).toBe(2);
    expect(nearestMetre(path, [0, 1.5, 0], 20)).toBe(0);
  });
});
