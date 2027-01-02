import { describe, expect, it } from "vitest";

import type { LifePath } from "../mesh/life-paths.js";
import {
  besideTrack,
  forTravellers,
  lifePose,
  lifeTrack,
  metresAfter,
  onTrack,
  type Traveller,
} from "./life-track.js";

/** 100 m to the north, 10 m up on the way. */
const north: LifePath = {
  kind: "test",
  points: Float32Array.from([0, 0, 0, 2, 1, 0, 10, -100, 2, 1]),
  ...{ bothWays: true, perKm: 20, speed: 10, stops: [], seed: 7 },
};
const all = (
  path: LifePath,
  seconds: number,
  options: { turns: boolean; share?: number },
): Traveller[] => {
  const found: Traveller[] = [];
  forTravellers(lifeTrack(path), seconds, options, (one) => found.push(one));
  return found;
};

describe("a life track", () => {
  // Why this test matters: heading 0 is north and turns clockwise in the
  // shader; any other reading drives a whole city sideways.
  it("gives place, heading, slope and the side to the right", () => {
    const pose = onTrack(lifeTrack(north), 50, lifePose());
    expect(pose).toMatchObject({ x: 0, y: 5, z: -50, heading: 0, side: 2 });
    expect(pose.pitch).toBeCloseTo(Math.atan(0.1));
    // To the right of someone who goes north is the east.
    expect(besideTrack(pose, pose.side).x).toBeCloseTo(2);
  });

  // Why this test matters: a tram that passes its stop at full speed.
  it("waits at a stop, and nowhere without one", () => {
    const track = lifeTrack({ ...north, stops: [50] });
    const before = track.legs[0]!.takesS;
    expect(metresAfter(track, before + 1)).toBeCloseTo(50);
    expect(metresAfter(track, before + 13)).toBeCloseTo(50);
    expect(lifeTrack(north).runS).toBeCloseTo(10);
  });

  // Why this test matters: two in each direction on 100 m with 20 per km; at
  // night fewer, and those who stay must not jump to other places.
  it("has the path's number each way, and the same ones when fewer", () => {
    const day = all(north, 3, { turns: false });
    expect(day.map(({ way }) => way)).toEqual([1, 1, -1, -1]);
    const night = all(north, 3, { turns: false, share: 0.5 });
    expect(night.length).toBeLessThan(day.length);
    for (const one of night) expect(day).toContainEqual(one);
  });

  // Why this test matters: a duck at the end of its canal goes back; it does
  // not vanish and start again at the other end.
  it("turns at the end when asked to", () => {
    const run = lifeTrack(north).runS;
    const metres = Array.from(
      { length: 100 },
      (_, i) => all(north, (i / 100) * 2 * run, { turns: true })[0]!.metres,
    );
    const steps = metres.slice(1).map((m, i) => Math.abs(m - metres[i]!));
    expect(Math.max(...steps)).toBeLessThan(2.1);
    expect(all(north, 3, { turns: true })[0]!.metres).toBeCloseTo(
      all(north, 3 + 2 * run, { turns: true })[0]!.metres,
      3,
    );
  });
});
