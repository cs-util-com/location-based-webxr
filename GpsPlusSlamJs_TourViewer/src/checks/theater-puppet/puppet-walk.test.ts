/**
 * Why these tests matter: how it feels to lead the figure is judged on a
 * phone, and what is wrong there is hard to tell from what was meant. These
 * hold what was meant, state by state.
 */
import { OccupancyGrid } from "gps-plus-slam-app-framework/ar/occupancy-grid";
import { meshOccupiedCells } from "gps-plus-slam-app-framework/ar/occupancy-mesher";
import { makeWorldPointSample } from "gps-plus-slam-app-framework/test-utils/synthetic-depth-samples";
import { expect, it } from "vitest";
import { leadThrough, wayThrough } from "../../test-support/puppet-hands";
import { boxesOf, CHAIR, HOLE, madeRoom, TABLE } from "./made-room";
import { DEFAULT_SETTINGS, stringsOf } from "./puppet-settings";
import { createPuppetWalk } from "./puppet-walk";
import { createRoomMesh, EMPTY_ROOM, type Point } from "./room-mesh";

const room = createRoomMesh(madeRoom());
const S = DEFAULT_SETTINGS;
const SEAT = CHAIR.to[1];
const STRINGS = stringsOf(S);
/** On the free floor, before the chair and over it. */
const [FLOOR, BEFORE, OVER] = [
  [0, 0.8],
  [0.47, 0.1],
  [0.47, -0.37],
] as const;
const at = ([x, z]: readonly [number, number], y: number): Point => [x, y, z];

const lead = (
  stops: Parameters<typeof wayThrough>[0],
  settings = S,
  lastsS = stops.at(-1)![0] + 1.5,
) => leadThrough(wayThrough(stops), lastsS, settings, () => room);
const kinds = (run: ReturnType<typeof lead>): string[] =>
  run
    .map(({ state }) => state.doing)
    .filter((doing, i, all) => doing !== all[i - 1]);

it("stands on the floor below the hand as far as its strings reach", () => {
  const { state } = lead([[0, at(FLOOR, 0.2)]]).at(-1)!;
  expect(state.doing).toBe("standing");
  expect(state.feet[1]).toBeCloseTo(0, 5);
  expect(state.squash).toBe(0);
});

it("hangs at the end of its strings above that", () => {
  const { state } = lead([[0, at(FLOOR, 0.9)]]).at(-1)!;
  expect(state.doing).toBe("carried");
  expect(state.feet[1]).toBeCloseTo(0.9 - STRINGS, 5);
});

it("hangs right at the hand when it is free", () => {
  const free = { ...S, isFree: true };
  const { state } = lead([[0, at(FLOOR, 0.2)]], free).at(-1)!;
  expect(state.doing).toBe("carried");
  expect(state.feet[1]).toBeCloseTo(0.2, 5);
});

it("stands on the surface when the hand is below, and ducks by how far", () => {
  const squashAt = (depth: number) =>
    lead([
      [0, at(FLOOR, 0.1)],
      [0.5, at(FLOOR, -depth)],
    ]).at(-1)!.state;
  expect(squashAt(0.04)).toMatchObject({ doing: "standing", squash: 0 });
  expect(squashAt(0.1).doing).toBe("ducked");
  expect(squashAt(0.1).squash).toBeCloseTo(0.5, 2);
  expect(squashAt(0.4).squash).toBe(1);
  expect(squashAt(0.4).feet[1]).toBeCloseTo(0, 5);
});

it("jumps out of a duck onto the chair and stays there", () => {
  const run = lead([
    [0, at(BEFORE, 0.1)],
    [0.5, at(BEFORE, -0.12)],
    [0.8, at(BEFORE, -0.12)],
    [1.2, at(OVER, 0.7)],
  ]);
  expect(kinds(run)).toEqual(
    ["carried", "standing", "ducked", "flying", "standing"].slice(
      run[0]!.state.doing === "carried" ? 0 : 1,
    ),
  );
  const highest = Math.max(...run.map(({ state }) => state.feet[1]));
  expect(highest).toBeGreaterThan(SEAT + 0.1);
  const { state } = run.at(-1)!;
  expect(state.feet[1]).toBeCloseTo(SEAT, 5);
  expect(state.feet[2]).toBeCloseTo(OVER[1], 2);
  // A small squash as it lands.
  const landed = run.map(({ state: s }) => s.doing).lastIndexOf("flying") + 1;
  const after = run.slice(landed, landed + 20).map(({ state: s }) => s.squash);
  expect(Math.max(...after)).toBeGreaterThan(0.15);
  expect(state.squash).toBe(0);
});

// After a jump the hand is often high above: the strings must not pluck the
// figure off the seat it has just reached.
it("stays where it landed under a hand that is high above", () => {
  const run = lead([
    [0, at(BEFORE, -0.12)],
    [1, at(BEFORE, -0.12)],
    [1.4, at(OVER, 1)],
    [2.4, at(OVER, 1)],
    // No hand is still.
    [2.8, at(OVER, 1.06)],
  ]);
  expect(run.at(-1)!.state.doing).toBe("standing");
  expect(run.at(-1)!.state.feet[1]).toBeCloseTo(SEAT, 5);
});

it("is only carried by a slow lift, up onto the chair as well", () => {
  const run = lead([
    [0, at(BEFORE, -0.12)],
    [1, at(BEFORE, -0.12)],
    [3, at(BEFORE, 0.6)],
    [4, at(OVER, 0.6)],
  ]);
  expect(kinds(run)).not.toContain("flying");
  expect(run.at(-1)!.state.feet[1]).toBeCloseTo(SEAT, 5);
});

it("stops at the side of the chair under a low hand, and goes along it", () => {
  const run = lead([
    [0, at([0.4, 0.4], 0.1)],
    [1, at([0.6, -0.4], 0.1)],
  ]);
  const { feet, strayM } = run.at(-1)!.state;
  expect(feet[1]).toBeCloseTo(0, 5);
  // With room for its width.
  expect(feet[2]).toBeGreaterThan(CHAIR.to[2] + 0.04);
  expect(feet[0]).toBeCloseTo(0.6, 1);
  expect(strayM).toBeGreaterThan(0.2);
});

it("goes under the table, and not up through it", () => {
  const under = [-0.68, -0.7] as const;
  const run = lead([
    [0, at([-0.68, -0.1], 0.1)],
    [1, at(under, 0.1)],
    [2, at(under, 1.3)],
  ]);
  const heights = run.map(({ state }) => state.feet[1]);
  expect(run.at(-1)!.state.feet[2]).toBeCloseTo(under[1], 2);
  expect(Math.max(...heights)).toBeLessThan(TABLE.from[1]);
  // The page tells the person then.
  expect(run.at(-1)!.state.strayM).toBeGreaterThan(0.4);
});

it("falls from the edge of the table with gravity", () => {
  const run = lead([
    [0, at([-0.68, -0.6], 0.8)],
    [1, at([-0.68, -0.6], 0.6)],
    [2, at([-0.68, 0], 0.2)],
  ]);
  expect(run[60]!.state.feet[1]).toBeCloseTo(TABLE.to[1], 5);
  expect(run.at(-1)!.state.feet[1]).toBeCloseTo(0, 5);
  const inAir = run.filter(
    ({ state: { feet } }) => feet[1] > 0.01 && feet[1] < TABLE.to[1] - 0.01,
  );
  // From 0.01 m below the top to 0.01 m above the floor: 0.38 s.
  expect(inAir.length / 60).toBeCloseTo(0.38, 1);
});

it("keeps its height over a hole and says that nothing is known", () => {
  const middle = [
    (HOLE.from[0] + HOLE.to[0]) / 2,
    (HOLE.from[1] + HOLE.to[1]) / 2,
  ] as const;
  const run = lead([
    [0, at([0, 0.8], 0.1)],
    [1, at(middle, 0.1)],
  ]);
  const { state } = run.at(-1)!;
  expect(state).toMatchObject({ isKnown: false, groundY: 0 });
  expect(state.feet[1]).toBeCloseTo(0, 5);
});

it("is at the hand while no ground was ever seen", () => {
  const walk = createPuppetWalk();
  const hand = { at: [0, 0.7, 0], yaw: 0 } as const;
  expect(walk.step(null, 0, EMPTY_ROOM, S)).toBeNull();
  for (let i = 0; i < 60; i++) walk.step(hand, i / 60, EMPTY_ROOM, S);
  expect(walk.step(hand, 1, EMPTY_ROOM, S)).toMatchObject({
    ...{ feet: [0, 0.7, 0], groundY: null, isKnown: false },
    doing: "carried",
  });
});

it("looks where it goes, and where the phone points when it stands", () => {
  const way = wayThrough(
    [
      [0, at([-0.2, 0.8], 0.1)],
      [2, at([1.2, 0.8], 0.1)],
    ],
    0.3,
  );
  const run = leadThrough(way, 4, S, () => room);
  // To the right of -z.
  expect(run[60]!.state.yaw).toBeCloseTo(-Math.PI / 2, 1);
  expect(run.at(-1)!.state.yaw).toBeCloseTo(0.3, 2);
});

// The phone was away: where the hand is now says nothing of how fast it went.
it("takes a pause for no swing", () => {
  const walk = createPuppetWalk();
  const low = { at: at(FLOOR, -0.12), yaw: 0 };
  for (let i = 0; i <= 60; i++) walk.step(low, i / 60, room, S);
  const high = { at: at(FLOOR, 0.6), yaw: 0 };
  for (let i = 0; i <= 60; i++) {
    expect(walk.step(high, 1.4 + i / 60, room, S)!.doing).not.toBe("flying");
  }
});

/** A lift by 0.6 m from `deep` below the floor whose fastest moment is
 *  `mps`. */
const liftAt = (mps: number, deep: number) =>
  lead([
    [0, at(FLOOR, -deep)],
    [1, at(FLOOR, -deep)],
    [1 + (1.5 * 0.6) / mps, at(FLOOR, 0.6 - deep)],
  ]);

// From so deep that the hand is at its fastest while the figure still ducks.
it("jumps by the speed of the hand", () => {
  expect(kinds(liftAt(0.95 * S.jumpMps, 0.4))).not.toContain("flying");
  expect(kinds(liftAt(1.2 * S.jumpMps, 0.4))).toContain("flying");
});

it("does not jump without a duck before", () => {
  expect(kinds(liftAt(3, 0.4))).toContain("flying");
  expect(kinds(liftAt(3, 0.9 * S.duckM))).not.toContain("flying");
});

// The made room is cleaner than any that a phone builds: this one is made of
// depth with errors of 1.5 cm, in the framework's own cells, seen from above.
// Its surfaces are skins without a thickness.
function roomOfDepth(isOver: (x: number, z: number) => boolean) {
  const grid = new OccupancyGrid({ cellSizeM: 0.15 });
  let seed = 7;
  const error = () => {
    seed = (seed * 16807) % 2147483647;
    return 0.03 * (seed / 2147483647 - 0.5);
  };
  for (let sample = 0; sample < 6; sample++) {
    const seen: [number, number, number][] = [];
    for (let x = -1; x <= 1; x += 0.05) {
      for (let z = -0.7; z <= 1; z += 0.05) {
        seen.push([x, (isOver(x, z) ? SEAT : 0) + error(), z]);
      }
    }
    grid.addSample(makeWorldPointSample([0, 1.6, 0.3], seen));
  }
  return createRoomMesh(
    meshOccupiedCells(grid.getOccupiedCells(2), grid.cellSizeM, {
      mode: "smooth",
      getCellPoint: (cell) => grid.getCellPoint(cell),
    }),
  );
}
const ofDepth = roomOfDepth((x, z) => Math.abs(x) < 0.3 && z < -0.2);

it("leads over the floor and jumps in a mesh made of depth", () => {
  const way = wayThrough([
    [0, [-0.7, 0.1, 0.7]],
    [2, [0, 0.1, 0.3]],
    [2.4, [0, -0.12, 0.2]],
    [2.8, [0, -0.12, 0.2]],
    [3.2, [0, 0.75, -0.45]],
  ]);
  const run = leadThrough(way, 5, S, () => ofDepth);
  for (const { state } of run.slice(30, 120)) {
    expect(state.strayM).toBeLessThan(0.05);
    expect(Math.abs(state.feet[1])).toBeLessThan(0.05);
  }
  expect(kinds(run)).toContain("flying");
  expect(run.at(-1)!.state.doing).toBe("standing");
  expect(Math.abs(run.at(-1)!.state.feet[1] - SEAT)).toBeLessThan(0.05);
});

it("gets onto a chair whose skin appears around it", () => {
  const way = wayThrough([[0, [0, 0.1, -0.45]]]);
  const run = leadThrough(way, 3, S, (timeS) =>
    timeS < 1 ? EMPTY_ROOM : ofDepth,
  );
  expect(Math.abs(run.at(-1)!.state.feet[1] - SEAT)).toBeLessThan(0.05);
});

// Found by the property tests: a hand exactly at the side of a block.
it("does not slip into a block along its side", () => {
  const block = createRoomMesh(
    boxesOf([
      { from: [-3, -0.5, -3], to: [3, 0, 3] },
      { from: [-0.9, -0.5, -0.9], to: [-0.3, 0.7, 0] },
    ]),
  );
  const way = wayThrough([
    [0, [0, 0, 0]],
    [1.5, [-1.2, 0, 0]],
  ]);
  for (const { state } of leadThrough(way, 2.5, S, () => block)) {
    const top = block.topAt(state.feet[0], state.feet[2], 9)!;
    expect(state.feet[1]).toBeGreaterThan(top - 2e-3);
  }
});
