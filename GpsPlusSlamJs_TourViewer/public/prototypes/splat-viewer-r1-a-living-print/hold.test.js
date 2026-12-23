// Tests for the pure maths of the living print prototype: the walked line,
// the line guessed for a file that does not hold it, and the hold that keeps
// the view inside the part of a stretch that looks right.
import { describe, expect, it } from "vitest";

import {
  HOLDS,
  estimateLine,
  goTo,
  heldView,
  liveFov,
  makeLine,
  orbitStep,
  overviewPose,
  poseOf,
  project,
  rubber,
  settle,
  stretchLimits,
  walkStep,
} from "./hold.js";
import { parsePly } from "./ply.js";
import { buildDemoPackage, packageFile, readPackage } from "../splat-viewer-shared/splat-demo-package.mjs";

const pkg = buildDemoPackage({ density: 0.15 });
const parsed = pkg.stretches.map((s) => ({
  fromM: s.info.fromM,
  toM: s.info.toM,
  points: parsePly(s.ply).points,
}));
const LIMITS = { min: 0, max: 24 };

describe("rubber", () => {
  // Why this test matters: a hold that jumps at its border, or that can be
  // pulled without end, is either felt as a stutter or lets a person drag
  // the view out into the fog.
  it("follows the hand inside the limit and never passes limit + give", () => {
    for (const limit of [0.5, 2, 90]) {
      for (const give of [0.1, 1, 25]) {
        let before = -Infinity;
        for (let x = -4 * limit - 200; x <= 4 * limit + 200; x += limit / 7) {
          const y = rubber(x, -limit, limit, give);
          expect(y).toBeGreaterThanOrEqual(before);
          expect(Math.abs(y)).toBeLessThanOrEqual(limit + give);
          before = y;
        }
        for (const part of [-1, -0.4, 0, 0.7, 1]) {
          expect(rubber(part * limit, -limit, limit, give)).toBe(part * limit);
        }
        expect(rubber(limit + 1e-6, -limit, limit, give)).toBeCloseTo(limit, 5);
      }
    }
  });
});

describe("the walked line", () => {
  // Why this test matters: every position on the page is "metres along the
  // walk"; a line that answers a wrong place or heading puts the person
  // beside the walk or facing a wall.
  it("gives the place and the heading at a distance", () => {
    const line = makeLine([[0, 0, 0, 0], [0, 0, -10, 10], [10, 0, -10, 20]]);
    expect(line.at(5).p).toEqual([0, 0, -5]);
    expect(line.at(2).dir[1]).toBeCloseTo(-1);
    expect(line.at(18).dir[0]).toBeCloseTo(1);
    expect(line.at(99).p).toEqual([10, 0, -10]);
    expect(line.nearest(7, -9, 0, 20).s).toBeCloseTo(17, 0);
    expect(line.nearest(7, -9, 0, 8).s).toBeCloseTo(8, 0);
  });
});

describe("the guessed line of a file without one", () => {
  // Why this test matters: a file of version 0 does not hold the walked line, so
  // every real file rests on this guess. Standing 1.5 m off or half a metre
  // underground would show the fog instead of the place.
  it("runs near the real one, in the right direction, at eye height", () => {
    const real = makeLine(pkg.path);
    const guess = estimateLine(parsed);
    for (const s of parsed) {
      const m = (s.fromM + s.toM) / 2;
      const [x, y, z] = guess.at(m).p;
      const near = real.nearest(x, z, 0, 84);
      const [rx, ry, rz] = real.at(near.s).p;
      expect(Math.hypot(x - rx, z - rz), `beside at ${m}`).toBeLessThan(1.5);
      expect(Math.abs(y - ry), `height at ${m}`).toBeLessThan(0.45);
      expect(Math.abs(near.s - m), `along at ${m}`).toBeLessThan(4);
      const a = guess.at(m).dir;
      const b = real.at(near.s).dir;
      expect(a[0] * b[0] + a[1] * b[1], `heading at ${m}`).toBeGreaterThan(0.95);
    }
  });

  // Why this test matters: a person may save a single stretch, and a walk may
  // lack one; both must still open facing along the walk.
  it("holds for one stretch alone and for a gap in the walk", () => {
    const one = estimateLine([parsed[0]]);
    expect(one.at(15).dir[1]).toBeLessThan(-0.95);
    const gap = estimateLine([parsed[0], { ...parsed[1], points: null }, parsed[2]]);
    expect(Math.abs(gap.at(45).p[2] + 45)).toBeLessThan(5);
    expect(gap.at(45).p.every(Number.isFinite)).toBe(true);
  });
});

describe("the hold", () => {
  // Why this test matters: this is the promise "you cannot get lost". It is
  // tried with random hands, because one path that adds up its errors would
  // leave the region only after many drags.
  it("keeps every view near the line, whatever the hand does", () => {
    let seed = 5;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const hold of Object.values(HOLDS)) {
      let asked = { s: 0, side: 0, yaw: 0, pitch: 0 };
      for (let i = 0; i < 4000; i++) {
        asked = orbitStep(asked, (random() - 0.5) * 90, (random() - 0.5) * 60);
        asked = walkStep(asked, (random() - 0.5) * 6, random() - 0.5);
        if (random() < 0.2) asked = settle(asked, hold, LIMITS);
        const v = heldView(asked, hold, LIMITS);
        expect(Math.abs(v.side)).toBeLessThanOrEqual(hold.side + hold.sideGive);
        expect(Math.abs(v.yaw)).toBeLessThanOrEqual(hold.yaw + hold.yawGive);
        expect(v.pitch).toBeLessThanOrEqual(hold.up + hold.pitchGive);
        expect(v.pitch).toBeGreaterThanOrEqual(-hold.down - hold.pitchGive);
        expect(v.s).toBeGreaterThanOrEqual(LIMITS.min - hold.alongGive);
        expect(v.s).toBeLessThanOrEqual(LIMITS.max + hold.alongGive);
        expect(v.over).toBeGreaterThanOrEqual(0);
        expect(v.over).toBeLessThanOrEqual(1);
      }
      // Let go: it springs back inside, and says that nothing is strained.
      const rest = heldView(settle(asked, hold, LIMITS), hold, LIMITS);
      expect(rest.over).toBe(0);
      expect(Math.abs(rest.side)).toBeLessThanOrEqual(hold.side);
    }
  });

  // Why this test matters: turning about a point in front of the viewer is
  // the idea of this design; there and back must end where it began, or the
  // view creeps away from the walk with every look around.
  it("turns about a point in front and comes back to the same place", () => {
    const start = { s: 5, side: 0.2, yaw: 0, pitch: 0 };
    const turned = orbitStep(start, 40, 0);
    expect(turned.side).toBeLessThan(-1);
    const back = orbitStep(turned, -40, 0);
    expect(back.s).toBeCloseTo(5, 9);
    expect(back.side).toBeCloseTo(0.2, 9);
  });

  // Why this test matters: a pull against the border springs back; if each
  // pull also moved the person a little, looking around would walk them on.
  it("does not creep when the turn is pulled against its border", () => {
    for (const hold of Object.values(HOLDS)) {
      let v = settle(orbitStep({ s: 5, side: 0, yaw: 0, pitch: 0 }, 400, 0, hold), hold, LIMITS);
      const { s, side } = v;
      for (let i = 0; i < 5; i++) v = settle(orbitStep(v, 60, 0, hold), hold, LIMITS);
      expect(v.s).toBeCloseTo(s, 9);
      expect(v.side).toBeCloseTo(side, 9);
    }
  });

  // Why this test matters: a stretch may stop holding anything before its
  // last metre (the next stretch holds the rest). Walking to that metre
  // would fill the print with nothing.
  it("stops walking where too little of the stretch lies ahead", () => {
    const line = makeLine(pkg.path);
    const l = stretchLimits(line, parsed[0]);
    expect(l.min).toBeGreaterThanOrEqual(0);
    expect(l.max).toBeGreaterThan(18);
    expect(l.max).toBeLessThan(29);
  });
});

describe("going to a spot", () => {
  // Why this test matters: a double tap promises "take me there". Arriving
  // outside the hold would spring the person away again at once, and
  // arriving without the spot in the picture would feel like being thrown.
  it("arrives inside the hold with the spot in the picture", () => {
    const line = makeLine(pkg.path);
    for (const hold of Object.values(HOLDS)) {
      for (const [s, right, up] of [[14, 2.4, -1], [8, -6.5, 1], [20, 6.5, 0], [12, 0, -1.5], [23, 1, 0]]) {
        const { p, dir } = line.at(s);
        const spot = [p[0] - dir[1] * right, p[1] + up, p[2] + dir[0] * right];
        const v = goTo(line, spot, { s: 2, side: 0, yaw: 0, pitch: 0 }, hold, LIMITS);
        expect(settle(v, hold, LIMITS)).toEqual(v);
        const seen = project(poseOf(line, v), 70, 0.6, spot);
        expect(seen, `${s} ${right}`).not.toBeNull();
        expect(Math.abs(seen.x), `${s} ${right}`).toBeLessThan(1);
        expect(Math.abs(seen.y), `${s} ${right}`).toBeLessThan(1);
      }
    }
  });
});

describe("the picture", () => {
  // Why this test matters: the whole walk has to be in the picture on a
  // phone held upright and on a wide screen alike, the right way up and
  // running to the right or upwards.
  it("fits the whole walk at every shape of window", () => {
    const line = makeLine(pkg.path);
    const shapes = [
      [0.45, "y"],
      [0.7, "y"],
      [1.6, "x"],
      [2.4, "x"],
    ];
    for (const [aspect, runs] of shapes) {
      const pose = overviewPose(line, aspect);
      expect(pose.u[1]).toBeGreaterThan(0);
      const seen = pkg.path.map((q) => project(pose, pose.fov, aspect, q));
      for (const q of seen) {
        expect(Math.abs(q.x)).toBeLessThan(1);
        expect(Math.abs(q.y)).toBeLessThan(1);
      }
      const last = seen[seen.length - 1];
      expect(last[runs]).toBeGreaterThan(seen[0][runs] + 1);
    }
  });

  // Why this test matters: the drawn still covers the live picture while it
  // loads; it is cropped to fill the window, and only the right lens makes
  // the two lie on top of each other.
  it("gives the live picture the lens of the cropped still", () => {
    const pose = { p: [0, 0, 0], f: [0, 0, -1], r: [1, 0, 0], u: [0, 1, 0] };
    const still = project(pose, 70, 4 / 3, [1, 0.5, -4]);
    const tall = project(pose, liveFov(0.6), 0.6, [1, 0.5, -4]);
    expect(tall.y).toBeCloseTo(still.y);
    const wide = project(pose, liveFov(2), 2, [1, 0.5, -4]);
    expect(wide.x).toBeCloseTo(still.x);
  });
});

describe("parsePly", () => {
  // Why this test matters: the trainer's file goes through a zip first, and
  // the zip reader does not check sums; a file cut short must be refused in
  // words and not drawn as noise.
  it("reads a saved package and refuses a cut file", async () => {
    const saved = await readPackage(packageFile(pkg));
    const ply = parsePly(saved.stretches[0].ply);
    expect(ply.count).toBeGreaterThan(1000);
    expect(ply.points.length).toBe(ply.count * 3);
    expect(() => parsePly(saved.stretches[0].ply.slice(0, 5000))).toThrow(/shorter/);
    expect(() => parsePly(new ArrayBuffer(40))).toThrow(/not a splat/);
  });
});
