/**
 * Why these tests matter: the creator puts pins anywhere, on any take. Each
 * has to hold to the centimetre, and between them the change is even and what
 * was acted stays as large as it was.
 */
import fc from "fast-check";
import { Euler, Quaternion } from "three";
import { describe, expect, it } from "vitest";
import type { Pin } from "../theater-document";
import type { PlacedFigure } from "./figure-place";
import { correctTake } from "./pins";

const FRAME_S = 1 / 30;
const END_S = 12;
const nobody = () => null;
/** Evenly between the two: `fc.double` gives mostly numbers next to 0. */
const n = (min: number, max: number) =>
  fc.integer({ min: 0, max: 1e6 }).map((i) => min + ((max - min) * i) / 1e6);

/** A way over the ground with halts, turns and a bench, frame by frame. */
const way = fc
  .array(
    fc.record({
      lasts: fc.integer({ min: 5, max: 60 }),
      speed: fc.oneof(fc.constant(0), n(0, 1.5)),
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

/** Often it is only turned, or put to one side. */
const some = (most: number) => fc.oneof(fc.constant(0), n(-most, most));
const aside = some(3);
const pin: fc.Arbitrary<Pin> = fc.record({
  atS: n(-1, END_S + 1),
  // Also below the floor.
  shift: fc.tuple(aside, some(1), aside),
  turn: some(3.1),
  size: n(0.5, 2),
  nod: n(-0.5, 0.5),
  roll: n(-0.5, 0.5),
  lookAt: fc.constant(null),
});
const PLAIN: Pin = {
  ...{ atS: 0, shift: [0, 0, 0], turn: 0, size: 1, nod: 0, roll: 0 },
  lookAt: null,
};
const pins = fc.uniqueArray(pin, {
  minLength: 1,
  maxLength: 5,
  // Without it most of them are one alone.
  size: "max",
  comparator: (a, b) => Math.abs(a.atS - b.atS) < 0.05,
});

const turned = (nod: number, turn: number, roll: number): Quaternion =>
  new Quaternion().setFromEuler(new Euler(nod, turn, roll, "YXZ"));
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
          expect(put.feet[1]).toBeCloseTo(feet[1] + shift[1], 6);
          expect(put.feet[2]).toBeCloseTo(feet[2] + shift[2], 6);
          expect(put.size).toBeCloseTo(size, 6);
        }
      }),
    );
  });

  // Why this test matters: this is what a keyframe is. Whoever sets two knows
  // where the figure is in the middle, and finds all of its steps again.
  it("between two pins all changes evenly, and no step changes its length", () => {
    fc.assert(
      fc.property(way, pins, (recorded, some) => {
        const at = correctTake(recorded, {
          takeId: "a",
          pins: some,
          base: null,
        })!;
        const inOrder = [...some].sort((a, b) => a.atS - b.atS);
        for (const frameS of times) {
          // A pin holds within a microsecond of its moment, as `correctTake` says.
          const t =
            some.find(({ atS }) => Math.abs(atS - frameS) < 1e-6)?.atS ??
            frameS;
          const after = inOrder.findIndex(({ atS }) => atS > t);
          const b = inOrder.at(after)!;
          const a = inOrder[Math.max(0, after - 1)] ?? b;
          const [from, to] = after === -1 ? [b, b] : [a, b];
          const k = from === to ? 0 : (t - from.atS) / (to.atS - from.atS);
          const even = (one: number, other: number) =>
            one + (other - one) * Math.max(0, k);
          // Where the two pins were set, and where they put the figure.
          const [on, there] = [from, to].map((one) => recorded(one.atS).feet);
          const middle = [0, 2].map((axis) => even(on![axis]!, there![axis]!));
          const put = [0, 2].map((axis) =>
            even(
              on![axis]! + from.shift[axis]!,
              there![axis]! + to.shift[axis]!,
            ),
          );
          const acted = recorded(t).feet;
          const { feet, size, head } = at(t, nobody);
          expect(Math.hypot(feet[0] - put[0]!, feet[2] - put[1]!)).toBeCloseTo(
            Math.hypot(acted[0] - middle[0]!, acted[2] - middle[1]!),
            6,
          );
          expect(feet[1] - acted[1]).toBeCloseTo(
            even(from.shift[1], to.shift[1]),
            6,
          );
          expect(Math.log(size!)).toBeCloseTo(
            even(Math.log(from.size), Math.log(to.size)),
            6,
          );
          expect(Math.hypot(...head.rotation)).toBeCloseTo(1, 6);
        }
      }),
      {
        numRuns: 60,
        // A pin less than a microsecond before a frame.
        examples: [
          [
            () => ({
              feet: [0, 0, 0],
              head: { position: [0, 1.3, 0], rotation: [0, 0, 0, 1] },
            }),
            [
              { ...PLAIN, atS: 8.766666, shift: [-3, 0, 0] },
              { ...PLAIN, atS: 8.816674 },
            ],
          ],
        ],
      },
    );
  });
});
