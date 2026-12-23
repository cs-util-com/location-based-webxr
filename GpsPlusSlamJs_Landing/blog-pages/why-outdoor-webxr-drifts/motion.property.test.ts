import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { createMover, linear, out, soft } from "./motion";

// Why these tests matter: readers jump between places while the scene still
// moves, in any order and at any moment. Whatever they interrupt, the scene has
// to come to rest exactly where the last move sent it, and has to come to rest
// at all, or it would be drawn for ever.

const value = fc.double({ min: -100, max: 100, noNaN: true });
const move = fc.record({
  to: fc.dictionary(fc.constantFrom("x", "y", "z"), value, { minKeys: 1 }),
  ms: fc.integer({ min: 1, max: 2000 }),
  ease: fc.constantFrom(soft, out, linear),
  /** Time until the next move, with a picture drawn at its end. */
  wait: fc.integer({ min: 0, max: 1500 }),
});

describe("createMover, for any chain of moves", () => {
  it("comes to rest exactly at the last target of every number", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(move, { minLength: 1, maxLength: 12 }),
        async (moves) => {
          const state: Record<string, number> = { x: 0, y: 5, z: -1 };
          const goal = { ...state };
          const mover = createMover(state, {
            wake: () => undefined,
            still: () => false,
          });
          const over: Promise<void>[] = [];
          let now = 0;
          for (const { to, ms, ease, wait } of moves) {
            over.push(mover.move(to, ms, ease));
            Object.assign(goal, to);
            mover.step(now);
            now += wait;
            mover.step(now);
          }

          expect(mover.step(now + 2000)).toBe(false);
          expect(state).toEqual(goal);
          await Promise.all(over);
        },
      ),
    );
  });
});
