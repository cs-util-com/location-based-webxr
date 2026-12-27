/**
 * Why these tests matter: an actor who shifts the weight in a short rest must
 * not wade through a long one in slow motion, and nobody may see where moving
 * ends and standing begins.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { restAt, stretched } from "./rest-motion";

const n = (min: number, max: number) => fc.double({ min, max, noNaN: true });

describe("a rest that lasts another time", () => {
  it("is stretched evenly up to twice its length", () => {
    expect(stretched(1, 2, 1)).toEqual({ takeS: 0.5, still: 0 });
    expect(stretched(0.25, 0.5, 1)).toEqual({ takeS: 0.5, still: 0 });
  });

  it("lets the figure stand in the middle of a longer one", () => {
    expect(stretched(5, 10, 1)).toEqual({ takeS: 0.5, still: 1 });
    expect(stretched(2, 10, 1).still).toBe(1);
    expect(stretched(0.2, 10, 1)).toEqual({ takeS: 0.1, still: 0 });
  });

  it("is found by the second of the recording", () => {
    const pauses = [
      { fromS: 1, toS: 2, lengthS: 1.5 },
      { fromS: 3, toS: 4, lengthS: 12 },
    ];
    expect(restAt(undefined, 1)).toBeNull();
    expect(restAt(pauses, 1)).toBeNull();
    expect(restAt(pauses, 2.5)).toBeNull();
    expect(restAt(pauses, 1.3)).toEqual({ takeS: 1.3, still: 0 });
    expect(restAt(pauses, 3.5)).toEqual({ takeS: 3.5, still: 1 });
    expect(restAt(pauses, 3.01)!.takeS).toBeCloseTo(3.06, 9);
  });

  // Why this test matters: a pin says where the figure is at a second of its
  // recording. It has to be seen exactly then.
  it("shows exactly the second of each mark, and stands between them", () => {
    const pauses = [{ fromS: 3, toS: 4, lengthS: 12 }];
    const marks = [3.8, 1, 3.2];
    for (const t of [3.2, 3.8]) {
      const { takeS, still } = restAt(pauses, t, marks)!;
      expect(takeS).toBeCloseTo(t, 9);
      expect(still).toBe(0);
    }
    expect(restAt(pauses, 3.5, marks)!.still).toBe(1);
    expect(restAt(pauses, 3.45, marks)!.takeS).toBeCloseTo(3.5, 9);
  });

  // The public prototype that this was tried on is the measure.
  it("says the same as the prototype", async () => {
    const url = new URL(
      "../../public/prototypes/theater-pauses/pauses.js",
      import.meta.url,
    );
    const was = (await import(/* @vite-ignore */ url.href)) as {
      stretched: (
        s: number,
        now: number,
        was: number,
      ) => { rec: number; still: number };
    };
    fc.assert(
      fc.property(n(0, 1), n(0.01, 30), n(0.01, 9), (part, nowS, wasS) => {
        const s = part * nowS;
        const here = stretched(s, nowS, wasS);
        const { rec, still } = was.stretched(s, nowS, wasS);
        expect(here.takeS).toBeCloseTo(rec, 9);
        expect(here.still).toBeCloseTo(still, 9);
      }),
    );
  });

  it("never goes back, never jumps, and begins and ends as recorded", () => {
    fc.assert(
      fc.property(n(0.05, 30), n(0.05, 9), (nowS, wasS) => {
        expect(stretched(0, nowS, wasS).takeS).toBeCloseTo(0, 9);
        expect(stretched(nowS, nowS, wasS).takeS).toBeCloseTo(wasS, 9);
        const fastest = Math.max(0.5, wasS / nowS);
        const settleS = Math.min(nowS - 2 * wasS, 2 * wasS, 1);
        let last = stretched(0, nowS, wasS);
        for (let i = 1; i <= 200; i++) {
          const stepS = nowS / 200;
          const now = stretched(i * stepS, nowS, wasS);
          expect(now.takeS - last.takeS).toBeGreaterThanOrEqual(-1e-9);
          expect(now.takeS - last.takeS).toBeLessThan(stepS * fastest + 1e-9);
          const most =
            settleS > 0 ? (Math.PI / 2) * (stepS / settleS) + 1e-9 : 1e-9;
          expect(Math.abs(now.still - last.still)).toBeLessThan(most);
          last = now;
        }
      }),
    );
  });
});
