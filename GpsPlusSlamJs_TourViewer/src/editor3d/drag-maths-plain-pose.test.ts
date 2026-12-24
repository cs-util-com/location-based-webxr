/**
 * Why these tests matter: the drag maths serves any editor whose objects
 * have a place and a heading, not only the tour's latitudes and
 * longitudes. A pose of plain metres run through every kind of edit shows
 * that it reads a pose through its `PoseSpace` alone; one geographic rule
 * called directly again would break the other editors, and no tour test
 * would notice. Every expected number below is worked out by hand in the
 * comment beside it.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  gizmoSubjectOf,
  startGesture,
  startKeyGesture,
  type GestureTarget,
  type GestureWorld,
  type PoseSpace,
} from "./gesture.js";

/** Metres: x east, y up, z south; degrees clockwise from north. */
interface PlainPose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly headingDeg: number;
}

/** Plain metres over a ground whose height is `ground(x, z)`. */
function plainSpace(
  ground: (x: number, z: number) => number | null,
): PoseSpace<PlainPose> {
  return {
    headingOf: (p) => p.headingDeg,
    turned: (p, deg) => ({
      ...p,
      headingDeg: (p.headingDeg + deg + 360) % 360,
    }),
    startMove(p) {
      let before: number | null = null;
      return (to) => {
        before ??= ground(p.x, p.z);
        const after = ground(to.x, to.z);
        if (before === null || after === null) return null;
        return { ...p, x: to.x, y: p.y - before + after, z: to.z };
      };
    },
    nudged(p, eastM, northM) {
      const x = p.x + eastM;
      const z = p.z - northM;
      const before = ground(p.x, p.z);
      const after = ground(x, z);
      const rise = before === null || after === null ? 0 : after - before;
      return { ...p, x, y: p.y + rise, z };
    },
    lifted: (p, m) => ({ ...p, y: p.y + m }),
    same: (a, b) =>
      a.x === b.x &&
      a.y === b.y &&
      a.z === b.z &&
      a.headingDeg === b.headingDeg,
  };
}

/** A pixel is a metre on the ground (x east, the screen's y south). */
const WORLD: GestureWorld = {
  groundUnder: (p) => ({ at: { x: p.x, y: 0, z: p.y } }),
  planeUnder: (p, y) => ({ x: p.x, y, z: p.y }),
};

/** A box 10 m east and 20 m south of the origin, facing east, 2 m over a
 *  ground at 5 m. */
const BOX: GestureTarget<PlainPose, string> = {
  ref: "box",
  pose: { x: 10, y: 7, z: 20, headingDeg: 90 },
  turns: true,
  lifts: true,
  extent: null,
  locked: false,
  centre: { x: 10, y: 5, z: 20 },
};

describe("the drag maths over a pose of plain metres", () => {
  it("moves by the grab's offset, as high above the ground as before", () => {
    // The ground rises half a metre per metre east: 5 m at x = 10.
    const space = plainSpace((x) => x / 2);
    const g = startGesture("move", BOX, { x: 11, y: 22 }, WORLD, space);
    g?.move({ x: 17, y: 18 }, false);
    // Grabbed 1 m east and 2 m south of the centre, so the box goes to
    // x = 17 - 1 = 16 and z = 18 - 2 = 16. The ground there is 16 / 2 = 8,
    // and the box stood 7 - 5 = 2 above its own: y = 8 + 2 = 10.
    const pose = { x: 16, y: 10, z: 16, headingDeg: 90 };
    expect(g?.preview().pose).toEqual(pose);
    expect(g?.edit()).toEqual({ kind: "pose", ref: "box", pose });
  });

  // Why: terrain refines while a drag runs. The height above the ground is
  // the one at the start; read again later, the same drag would lift the
  // object by whatever the tile under its old spot changed.
  it("keeps the ground it started from when that ground refines during the drag", () => {
    let startM = 5;
    let goalM = 8;
    const space = plainSpace((x) => (x === 10 ? startM : goalM));
    const g = startGesture("move", BOX, { x: 10, y: 20 }, WORLD, space);
    g?.move({ x: 16, y: 20 }, false);
    // 2 m above a goal at 8 m: 10.
    expect(g?.preview().pose.y).toBe(10);
    startM = 6;
    goalM = 9;
    g?.move({ x: 17, y: 20 }, false);
    // Still 7 - 5 = 2 above the start as first read, so 9 + 2 = 11 (the
    // refined start would give 7 - 6 + 9 = 10).
    expect(g?.preview().pose).toEqual({ x: 17, y: 11, z: 20, headingDeg: 90 });
  });

  it("waits while the ground at the goal has not loaded", () => {
    let goalM: number | null = null;
    const space = plainSpace((x) => (x === 10 ? 5 : goalM));
    const g = startGesture("move", BOX, { x: 10, y: 20 }, WORLD, space);
    g?.move({ x: 16, y: 20 }, false);
    expect(g?.waiting()).toBe(true);
    expect(g?.edit()).toBeNull();
    goalM = 1;
    g?.retry();
    expect(g?.waiting()).toBe(false);
    // 2 m above a goal at 1 m: 3.
    expect(g?.preview().pose.y).toBe(3);
  });

  it("turns by the knob's sweep", () => {
    const space = plainSpace(() => 5);
    // The knob grabbed 10 m east of the centre (bearing 90) and swept to
    // 10 m south of it (bearing 180): a quarter turn clockwise, 90 + 90.
    const g = startGesture("turn", BOX, { x: 20, y: 20 }, WORLD, space);
    g?.move({ x: 10, y: 30 }, false);
    expect(g?.edit()).toEqual({
      kind: "pose",
      ref: "box",
      pose: { x: 10, y: 7, z: 20, headingDeg: 180 },
    });
  });

  it("nudges, lifts and turns by the keys, as one edit", () => {
    const g = startKeyGesture(
      BOX,
      plainSpace((x) => x / 2),
    );
    // 2 m east onto ground at 12 / 2 = 6, one metre above the old: y = 8.
    g.press({ kind: "nudge", eastM: 2, northM: 0 });
    expect(g.preview().pose).toEqual({ x: 12, y: 8, z: 20, headingDeg: 90 });
    // 3 m north: z = 20 - 3 = 17, on level ground.
    g.press({ kind: "nudge", eastM: 0, northM: 3 });
    // Half a metre up: y = 8.5.
    g.press({ kind: "lift", m: 0.5 });
    // 90 - 15 = 75.
    g.press({ kind: "turn", deg: -15 });
    expect(g.edit()).toEqual({
      kind: "pose",
      ref: "box",
      pose: { x: 12, y: 8.5, z: 17, headingDeg: 75 },
    });
  });

  it("reads the gizmo's heading from the pose shown", () => {
    const space = plainSpace(() => 5);
    const now = { pose: { ...BOX.pose, headingDeg: 30 }, value: null };
    expect(gizmoSubjectOf(BOX, now, BOX.centre, space).headingDeg).toBe(30);
  });

  // Why: how far a line bends is its format's rule, not the drag's: the
  // bound comes with the target.
  it("holds a bend within the bound its target gives", () => {
    const line = { ...BOX, bend: { deg: 0, maxDeg: 40 } };
    const space = plainSpace(() => 5);
    // Swept from south (180) to west (270): 90 degrees, held to 40.
    const g = startGesture("bend", line, { x: 10, y: 30 }, WORLD, space);
    g?.move({ x: 0, y: 20 }, false);
    expect(g?.edit()).toEqual({ kind: "bend", ref: "box", deg: 40 });
  });
});

// Why: types are imports too, and the boundaries check does not see them:
// one `import type` of the tour's pose or its page state ties the drag
// maths to the tour again. The list names all these modules may import; a
// new entry must know no latitude and longitude, nor import what does.
describe("what the drag maths imports", () => {
  const ALLOWED: Readonly<Record<string, readonly string[]>> = {
    "gizmo-maths.ts": ["gps-plus-slam-app-framework/utils/bearing-degrees"],
    "gesture.ts": ["./gizmo-maths.js"],
    "editor3d-input.ts": [
      "../editor/long-press.js",
      "./gesture.js",
      "./gizmo-maths.js",
    ],
    "../editor/long-press.ts": [],
  };

  for (const [file, allowed] of Object.entries(ALLOWED)) {
    it(`${file}: nothing that knows latitude and longitude`, () => {
      const source = readFileSync(new URL(file, import.meta.url), "utf8");
      const found = [
        ...source.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*["']([^"']+)["']/g),
      ].map((m) => m[1]);
      expect([...new Set(found)].sort()).toEqual([...allowed].sort());
    });
  }
});
