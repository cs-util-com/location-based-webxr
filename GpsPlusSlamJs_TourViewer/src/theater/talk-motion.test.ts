/**
 * Why these tests matter: a drawing with a shut mouth speaks only by this. A
 * head that stretches too far or trembles is seen as broken, and one that
 * moves in silence speaks when nobody does.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { LOUDEST, SILENT, talkAt } from "./talk-motion";

describe("a head that speaks without a mouth", () => {
  it("is as it was drawn while nobody speaks", () => {
    expect(talkAt(() => 0, 0)).toEqual(SILENT);
    expect(talkAt(() => 0, 7.3).stretch).toBe(0);
  });

  it("is a tenth taller at the loudest, and never more", () => {
    expect(LOUDEST.stretch).toBe(0.1);
    fc.assert(
      fc.property(
        fc.array(fc.double({ min: -1, max: 3, noNaN: true }), { minLength: 1 }),
        fc.double({ min: 0, max: 200, noNaN: true }),
        (steps, t) => {
          const at = (s: number): number =>
            steps[Math.abs(Math.floor(s * 25)) % steps.length]!;
          const { stretch, lean, rise } = talkAt(at, t);
          expect(stretch).toBeGreaterThanOrEqual(0);
          expect(stretch).toBeLessThanOrEqual(LOUDEST.stretch);
          expect(rise).toBeLessThanOrEqual(LOUDEST.rise);
          expect(Math.abs(lean)).toBeLessThanOrEqual(LOUDEST.lean);
          expect(talkAt(at, t)).toEqual({ stretch, lean, rise });
        },
      ),
    );
    expect(talkAt(() => 1, 3).stretch).toBeCloseTo(LOUDEST.stretch, 9);
  });

  // Why this test matters: the loudness jumps from one moment to the next,
  // and a head that follows each jump down trembles.
  it("goes up at once and comes down a little later", () => {
    const shout = (t: number): number => (t >= 1 && t < 1.04 ? 1 : 0);
    const after = [0.99, 1.01, 1.05, 1.1, 1.2, 1.5].map(
      (t) => talkAt(shout, t).stretch,
    );
    expect(after[0]).toBe(0);
    expect(after[1]).toBeCloseTo(0.1, 9);
    const falling = after.slice(1);
    expect(falling).toEqual([...falling].sort((a, b) => b - a));
    expect(after[2]).toBeGreaterThan(0.03);
    expect(after[4]).toBeLessThan(0.01);
    expect(after[5]).toBe(0);
  });
});
