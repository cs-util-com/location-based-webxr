/**
 * Why these tests matter: the targets in a lane lie over each other, more so
 * the further away it is seen from. Chosen examples miss the pixel at which a
 * finger changes a speech it is not on.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Lane, SpeechId } from "./speech-lanes";
import { BESIDE_PX, isPulled, targetAt } from "./strip-targets";

/** Half of the least size of a target, px, and what rounding may add. */
const REACH_PX = 22 + 1e-6;

/** One take with speeches one after the other, tenths of a second long and
 *  apart. */
const anyLane = fc
  .array(
    fc.record({
      gap: fc.integer({ min: 0, max: 40 }),
      len: fc.integer({ min: 2, max: 60 }),
    }),
    { minLength: 1, maxLength: 8 },
  )
  .map((parts): Lane => {
    let s = 0;
    const speeches = parts.map(({ gap, len }, index) => {
      const at = s + gap / 10;
      s = at + len / 10;
      return {
        ...{ takeId: "k", index, at, len: len / 10 },
        ...{ from: at, cutA: 0, cutB: 0 },
      };
    });
    const take = { takeId: "k", at: 0, len: s, isRead: true };
    return { actorId: "king", speeches, takes: [take] };
  });
const anyView = fc.record({
  start: fc.integer({ min: 0, max: 200 }).map((n) => n / 10),
  perS: fc.integer({ min: 5, max: 200 }),
});
/** A finger around an end of a speech: anywhere else it hardly meets a grip. */
const anyAim = fc.record({
  nth: fc.nat({ max: 7 }),
  isEnd: fc.boolean(),
  off: fc.integer({ min: -60, max: 60 }),
});
const anyPick = fc.option(fc.nat({ max: 7 }), { nil: null });
const pickOf = (index: number | null): SpeechId | null =>
  index === null ? null : { takeId: "k", index };

describe("whatever a finger is on", () => {
  it("is a grip only near to where that is drawn, and a handle only of the speech that has some", () => {
    let grips = 0;
    fc.assert(
      fc.property(anyLane, anyView, anyAim, anyPick, (lane, view, aim, n) => {
        const near = lane.speeches[aim.nth % lane.speeches.length]!;
        const edge = near.at + (aim.isEnd ? near.len : 0);
        const x = (edge - view.start) * view.perS + aim.off;
        const target = targetAt(lane, pickOf(n), view, x);
        if (target.is !== "grip") return;
        grips += 1;
        const { index, end } = target.spot;
        expect(end !== undefined).toBe(index === n);
        const { at, len } = lane.speeches[index]!;
        const px = (s: number) => (s - view.start) * view.perS;
        const drawn =
          end === "end" ? px(at + len) + BESIDE_PX : px(at) - BESIDE_PX;
        expect(Math.abs(x - drawn)).toBeLessThanOrEqual(REACH_PX);
        expect(isPulled(target, view)).toBe(true);
      }),
    );
    expect(grips).toBeGreaterThan(0);
  });

  it("is the speech in whose middle it is, unless that is narrow", () => {
    fc.assert(
      fc.property(anyLane, anyView, anyPick, (lane, view, n) => {
        for (const { at, len, index } of lane.speeches) {
          // The handle of a neighbour is felt so far into it.
          if (len * view.perS <= 4 * BESIDE_PX) continue;
          const x = (at + len / 2 - view.start) * view.perS;
          expect(targetAt(lane, pickOf(n), view, x)).toEqual({
            ...{ is: "speech", spot: { takeId: "k", index } },
          });
        }
      }),
    );
  });
});
