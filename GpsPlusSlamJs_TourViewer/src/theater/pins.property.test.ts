/**
 * Why these tests matter: the creator puts pins anywhere, on any take. Each
 * has to hold to the centimetre, and between them nothing may flicker, slide
 * or leave the table.
 */
import fc from "fast-check";
import { Euler, Quaternion } from "three";
import { describe, expect, it } from "vitest";
import type { Pin } from "../theater-document";
import type { PlacedFigure } from "./figure-place";
import {
  correctTake,
  HEIGHT_M,
  heldNear,
  JUMP_S,
  RADIUS_M,
  WALK_K,
} from "./pins";

const FRAME_S = 1 / 30;
const END_S = 12;
const nobody = () => null;
/** Evenly between the two: `fc.double` gives mostly numbers next to 0. */
const n = (min: number, max: number) =>
  fc.integer({ min: 0, max: 1e6 }).map((i) => min + ((max - min) * i) / 1e6);

/** A way over the ground with halts, turns and a bench, frame by frame. */
const wayOf = (fastest: number) =>
  fc
    .array(
      fc.record({
        lasts: fc.integer({ min: 5, max: 60 }),
        speed: fc.oneof(fc.constant(0), n(0, fastest)),
        yaw: n(-3.1, 3.1),
        y: fc.constantFrom(0, 0, 0.4),
      }),
      { minLength: 1, maxLength: 20, size: "max" },
    )
    .map((parts) => {
      const frames: PlacedFigure[] = [];
      let [x, z] = [0, 0];
      for (const { lasts, speed, yaw, y } of parts) {
        for (let i = 0; i < lasts; i++) {
          x -= Math.sin(yaw) * speed * FRAME_S;
          z -= Math.cos(yaw) * speed * FRAME_S;
          frames.push({
            feet: [x, y, z],
            head: {
              position: [0, 1.3, 0],
              rotation: [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)],
            },
          });
        }
      }
      return (t: number): PlacedFigure =>
        frames[
          Math.min(frames.length - 1, Math.max(0, Math.round(t / FRAME_S)))
        ]!;
    });
const way = wayOf(1.5);

/** Often it is only turned, or put to one side. */
const some = (most: number) => fc.oneof(fc.constant(0), n(-most, most));
const aside = some(3);
const pin = (lift: fc.Arbitrary<number>): fc.Arbitrary<Pin> =>
  fc.record({
    atS: n(-1, END_S + 1),
    shift: fc.tuple(aside, lift, aside),
    turn: some(3.1),
    size: n(0.5, 2),
    nod: n(-0.5, 0.5),
    roll: n(-0.5, 0.5),
    lookAt: fc.constant(null),
  });
const pins = fc.uniqueArray(pin(fc.oneof(fc.constant(0), n(-0.5, 1))), {
  minLength: 1,
  maxLength: 5,
  // Without it most of them are one alone.
  size: "max",
  comparator: (a, b) => Math.abs(a.atS - b.atS) < 0.05,
});

const turned = (nod: number, turn: number, roll: number): Quaternion =>
  new Quaternion().setFromEuler(new Euler(nod, turn, roll, "YXZ"));
const groundStep = (a: PlacedFigure, b: PlacedFigure): number =>
  Math.hypot(b.feet[0] - a.feet[0], b.feet[2] - a.feet[2]);
const times = Array.from({ length: END_S / FRAME_S }, (_, i) => i * FRAME_S);

describe("whatever is pinned", () => {
  it("the figure is at each pin exactly where it was put", () => {
    fc.assert(
      fc.property(way, pins, (recorded, some) => {
        const at = correctTake(recorded, {
          takeId: "a",
          pins: some,
          base: null,
        })!;
        for (const { atS, shift, size, turn, nod, roll } of some) {
          const { feet, head } = recorded(atS);
          const put = at(atS, nobody);
          const wanted = turned(0, turn, 0)
            .multiply(new Quaternion(...head.rotation))
            .multiply(turned(nod, 0, roll));
          const off = wanted.angleTo(new Quaternion(...put.head.rotation));
          expect(off).toBeLessThan(1e-6);
          expect(put.feet[0]).toBeCloseTo(feet[0] + shift[0], 6);
          expect(put.feet[1]).toBeCloseTo(Math.max(0, feet[1] + shift[1]), 6);
          expect(put.feet[2]).toBeCloseTo(feet[2] + shift[2], 6);
          expect(put.size).toBeCloseTo(size, 6);
        }
      }),
    );
  });

  it("no figure is ever below the floor, and always a whole figure", () => {
    fc.assert(
      fc.property(way, pins, (recorded, some) => {
        const at = correctTake(recorded, {
          takeId: "a",
          pins: some,
          base: null,
        })!;
        for (const t of times) {
          const { feet, head, size } = at(t, nobody);
          expect(feet[1]).toBeGreaterThanOrEqual(-1e-9);
          expect(Math.hypot(...head.rotation)).toBeCloseTo(1, 6);
          expect([...feet, size!].every(Number.isFinite)).toBe(true);
          expect(size).toBeGreaterThan(0);
        }
      }),
      { numRuns: 40 },
    );
  });
});

describe("one raising pin", () => {
  it("keeps the figure near it, and makes no step longer", () => {
    // Why this test matters: off the edge of a table a figure walks through
    // the air, and a hard edge would stop it dead.
    fc.assert(
      fc.property(way, pin(n(HEIGHT_M + 0.001, 1)), (recorded, one) => {
        const at = correctTake(recorded, {
          takeId: "a",
          pins: [one],
          base: null,
        })!;
        const put = at(one.atS, nobody);
        let last = 0;
        for (const t of times) {
          expect(groundStep(put, at(t, nobody))).toBeLessThanOrEqual(
            RADIUS_M + 1e-9,
          );
          const step = groundStep(at(last, nobody), at(t, nobody));
          expect(step).toBeLessThanOrEqual(
            groundStep(recorded(last), recorded(t)) + 1e-9,
          );
          last = t;
        }
      }),
      { numRuns: 60 },
    );
  });

  it("leaves small steps near it as they are", () => {
    fc.assert(
      fc.property(n(-0.02, 0.02), n(-0.02, 0.02), (x, z) => {
        const [a, b] = heldNear([x, z], RADIUS_M);
        expect(Math.hypot(a - x, b - z)).toBeLessThan(0.0002);
      }),
    );
  });
});

describe("two pins on the ground", () => {
  const two = fc
    .tuple(way, pin(fc.constant(0)), pin(fc.constant(0)))
    .filter(([, a, b]) => Math.abs(a.atS - b.atS) > 0.05);

  it("make no step longer than a walk or a jump makes it", () => {
    fc.assert(
      fc.property(two, ([recorded, a, b]) => {
        const at = correctTake(recorded, {
          takeId: "a",
          pins: [a, b],
          base: null,
        })!;
        const [byA, byB] = [a, b].map((one) =>
          correctTake(recorded, { takeId: "a", pins: [one], base: null })!,
        );
        /** How far apart the two put the figure: turned about two places it
         *  is another change at every moment. */
        const changeM = (t: number) =>
          groundStep(byA!(t, nobody), byB!(t, nobody));
        // A jump that has no room is as quick as the pins are near.
        const airS = Math.min(JUMP_S, Math.abs(a.atS - b.atS));
        let last = 0;
        for (const t of times) {
          const step = groundStep(at(last, nobody), at(t, nobody));
          const acted = groundStep(recorded(last), recorded(t));
          const isInAir = at(t, nobody).feet[1] > recorded(t).feet[1] + 1e-9;
          const wasInAir =
            at(last, nobody).feet[1] > recorded(last).feet[1] + 1e-9;
          const share = (FRAME_S + 1e-6) / airS;
          const more =
            isInAir || wasInAir
              ? Math.max(changeM(last), changeM(t)) * share
              : // The change is spread over steps between looks at the way;
                // one of less than a centimetre needs none.
                Math.max((3 * 1.5 * FRAME_S) / WALK_K, 0.011 * share);
          expect(step).toBeLessThanOrEqual(acted + more + 1e-6);
          last = t;
        }
      }),
      { numRuns: 60 },
    );
  });

  it("let no figure slide that stands", () => {
    fc.assert(
      fc.property(
        n(0.02, 0.06),
        n(1, 4),
        n(0, 0.005),
        pins,
        fc.boolean(),
        (swayM, quick, drift, some, isOnlyTurned) => {
          const recorded = (t: number): PlacedFigure => ({
            feet: [swayM * Math.sin(quick * t), 0, drift * t],
            head: { position: [0, 1.3, 0], rotation: [0, 0, 0, 1] },
          });
          const inOrder = [...some].sort((a, b) => a.atS - b.atS);
          const flat = inOrder.map((one, i) => ({
            ...one,
            turn: isOnlyTurned ? (i % 2) * 2 : one.turn,
            shift: isOnlyTurned
              ? ([0, 0, 0] as const)
              : ([one.shift[0], 0, one.shift[2]] as const),
          }));
          const at = correctTake(recorded, {
            takeId: "a",
            pins: flat,
            base: null,
          })!;
          let slidM = 0;
          let last = 0;
          for (const t of times) {
            const [a, b] = [at(last, nobody), at(t, nobody)];
            const isOnGround = a.feet[1] < 1e-9 && b.feet[1] < 1e-9;
            const acted = groundStep(recorded(last), recorded(t));
            if (isOnGround) slidM += Math.max(0, groundStep(a, b) - acted);
            // On its way to each pin it changes places in the air, but for
            // less than a centimetre.
            expect(slidM).toBeLessThanOrEqual(0.011);
            if (some.some(({ atS }) => last < atS && atS <= t)) slidM = 0;
            last = t;
          }
        },
      ),
      { numRuns: 60 },
    );
  });
});
