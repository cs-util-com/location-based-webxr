/**
 * Why these tests matter: a mesh from a phone comes late, changes every
 * second and has holes, and hands do anything. Whatever both do, the figure
 * must not sink into the room, must not leap, and must not depend on how fast
 * the phone draws.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { leadThrough, wayThrough } from "../../test-support/puppet-hands";
import { boxesOf, madeRoom } from "./made-room";
import { DEFAULT_SETTINGS } from "./puppet-settings";
import { FASTEST_MPS } from "./puppet-walk";
import { createRoomMesh, EMPTY_ROOM, type Point, type Room } from "./room-mesh";

const made = createRoomMesh(madeRoom());
/** Blocks that stand on a floor: there is no below, so each height in them is
 *  inside of something. */
const BLOCKS = [
  { from: [-3, -0.5, -3], to: [3, 0, 3] },
  { from: [0.2, -0.5, -0.8], to: [0.8, 0.45, -0.2] },
  { from: [-0.9, -0.5, -0.9], to: [-0.3, 0.7, 0] },
  { from: [-0.2, -0.5, 0.4], to: [0.5, 0.08, 0.9] },
] as const;
const blocks = createRoomMesh(boxesOf(BLOCKS));

const between = (min: number, max: number) =>
  fc.double({ min, max, noNaN: true });
const anySettings = fc.record({
  ...{ aheadM: between(0.4, 1), duckM: between(0.03, 0.1) },
  ...{ fullM: between(0.12, 0.25), jumpMps: between(0.6, 1.8) },
  ...{ softS: between(0, 0.15), isFree: fc.boolean() },
});
/** Where the hand goes, slow and fast. */
const anyWay = (lowest: number) =>
  fc
    .array(
      fc.tuple(
        between(0.12, 0.9),
        fc.tuple(between(-1.2, 1.2), between(lowest, 1.3), between(-1.2, 1.2)),
      ),
      { minLength: 3, maxLength: 12, size: "max" },
    )
    .map((legs) => {
      let atS = 0;
      const start: Point = [0, 0.6, 1.1];
      return [
        [0, start] as const,
        ...legs.map(([lasts, at]) => [(atS += lasts), at as Point] as const),
      ];
    });

const lastOf = (stops: readonly (readonly [number, Point])[]): number =>
  stops.at(-1)![0] + 0.5;

/** The highest top at a place of the blocks. */
const topOfBlocks = ([x, , z]: Point): number =>
  blocks.topAt(x, z, 9) ?? -Infinity;

/** Each of them walks up to 14 s frame by frame. */
const RUNS = { numRuns: 25 };

describe("whatever the hand does", () => {
  it("never is below a known surface", () => {
    fc.assert(
      fc.property(anyWay(-0.6), anySettings, (stops, settings) => {
        const run = leadThrough(
          wayThrough(stops),
          lastOf(stops),
          settings,
          () => blocks,
        );
        for (const { state } of run) {
          expect(state.feet[1]).toBeGreaterThan(topOfBlocks(state.feet) - 2e-3);
        }
      }),
      RUNS,
    );
  });

  it("never goes further in a frame than its speed, whatever the mesh does", () => {
    const anyRooms = fc.array(fc.constantFrom<Room>(made, blocks, EMPTY_ROOM), {
      minLength: 2,
      maxLength: 30,
      size: "max",
    });
    fc.assert(
      fc.property(
        anyWay(-0.6),
        anySettings,
        anyRooms,
        fc.constantFrom(30, 60),
        (stops, settings, rooms, fps) => {
          const run = leadThrough(
            wayThrough(stops),
            lastOf(stops),
            settings,
            (timeS) => rooms[Math.floor(timeS * 5) % rooms.length]!,
            fps,
          );
          for (let i = 1; i < run.length; i++) {
            const [a, b] = [run[i - 1]!.state.feet, run[i]!.state.feet];
            const across = Math.hypot(b[0] - a[0], b[2] - a[2]) * fps;
            expect(across).toBeLessThan(FASTEST_MPS * 1.01);
            // A jump leaves the ground a bit faster than a hand carries.
            const up = Math.abs(b[1] - a[1]) * fps;
            expect(up).toBeLessThan(FASTEST_MPS * 1.2);
          }
        },
      ),
      RUNS,
    );
  });

  it("gets out on top when the mesh appears around it", () => {
    fc.assert(
      fc.property(
        ...[between(-0.8, 0.8), between(-0.8, 0.8), between(-0.3, 0.6)],
        (x, z, y) => {
          const run = leadThrough(
            wayThrough([[0, [x, y, z]]]),
            2,
            DEFAULT_SETTINGS,
            (timeS) => (timeS < 0.5 ? EMPTY_ROOM : blocks),
          );
          const { feet } = run.at(-1)!.state;
          expect(feet[1]).toBeGreaterThan(topOfBlocks(feet) - 2e-3);
        },
      ),
      RUNS,
    );
  });

  it("never flies after a hand that is slower than the jump", () => {
    fc.assert(
      fc.property(anyWay(-0.6), anySettings, (stops, settings) => {
        // The fastest moment of a way that is soft at both ends is 1.5 times
        // its mean.
        let atS = 0;
        const slow = stops.map(([, at], i) => {
          const rise = Math.max(0, at[1] - (stops[i - 1]?.[1][1] ?? at[1]));
          if (i > 0) atS += 0.2 + (1.5 * rise) / (0.98 * settings.jumpMps);
          return [atS, at] as const;
        });
        const run = leadThrough(
          wayThrough(slow),
          lastOf(slow),
          settings,
          () => blocks,
        );
        expect(run.some(({ state }) => state.doing === "flying")).toBe(false);
      }),
      RUNS,
    );
  });
});

/** Where two frame rates may differ by, metres: about what the hand itself
 *  goes between two frames of the slower one. */
const SAME_M = 0.04;

it("leads to the same way at 30 and at 60 frames a second", () => {
  const anySwing = fc.record({
    ...{
      deep: between(0.09, 0.3),
      high: between(0.65, 1),
      over: between(0.3, 0.5),
    },
    settings: anySettings,
  });
  fc.assert(
    fc.property(anySwing, ({ deep, high, over, settings }) => {
      const way = wayThrough([
        [0, [-0.1, 0.1, 1.1]],
        [0.8, [0.5, 0.1, 0.2]],
        [1.2, [0.5, -deep, 0.2]],
        [1.5, [0.5, -deep, 0.2]],
        [1.5 + over, [0.5, high, -0.5]],
      ]);
      // A swing right at the threshold may go either way.
      const fastest = (1.5 * (deep + high)) / over;
      fc.pre(Math.abs(fastest / settings.jumpMps - 1) > 0.25);
      fc.pre(deep > settings.duckM * 1.1);
      const [slow, fast] = [30, 60].map((fps) =>
        leadThrough(way, 3.5, settings, () => blocks, fps),
      ) as [ReturnType<typeof leadThrough>, ReturnType<typeof leadThrough>];
      const flew = (run: typeof slow) =>
        run.some(({ state }) => state.doing === "flying");
      expect(flew(slow)).toBe(flew(fast));
      for (const [i, { state }] of slow.entries()) {
        const other = fast[2 * i]!.state.feet;
        const apart = Math.hypot(...state.feet.map((v, k) => v - other[k]!));
        expect(apart).toBeLessThan(SAME_M * 2);
      }
      const ends = [slow, fast].map((run) => run.at(-1)!.state.feet);
      const apart = Math.hypot(...ends[0]!.map((v, k) => v - ends[1]![k]!));
      expect(apart).toBeLessThan(0.01);
    }),
    RUNS,
  );
});
