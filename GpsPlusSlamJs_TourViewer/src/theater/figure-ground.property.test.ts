/**
 * Why these tests matter: the guess, the mesh and its seams all rest on these
 * ways. One that is a little wrong only shifts a guess or a seam, which no
 * test of a whole figure notices.
 */
import fc from "fast-check";
import { expect, it } from "vitest";
import { cellAt, spread, toSpot } from "./figure-ground";

const grid = fc
  .record({
    w: fc.integer({ min: 1, max: 9 }),
    h: fc.integer({ min: 1, max: 9 }),
  })
  .chain(({ w, h }) =>
    fc.record({
      w: fc.constant(w),
      h: fc.constant(h),
      open: fc.array(fc.boolean(), { minLength: w * h, maxLength: w * h }),
      seeds: fc.uniqueArray(fc.nat(w * h - 1), { maxLength: 4 }),
    }),
  );

/** The same ways without any order: again and again until nothing changes. */
function plainWays(
  w: number,
  open: readonly boolean[],
  seeds: readonly number[],
): number[] {
  const far = open.map((_, i) => (seeds.includes(i) ? 0 : Infinity));
  for (let isNew = true; isNew;) {
    isNew = false;
    for (let i = 0; i < far.length; i++) {
      for (let n = 0; n < far.length; n++) {
        const aside = Math.abs((i % w) - (n % w));
        const down = Math.abs(Math.floor(i / w) - Math.floor(n / w));
        if (!open[n] || Math.max(aside, down) !== 1) continue;
        const next = far[i]! + Math.hypot(aside, down);
        if (next >= far[n]! - 1e-9) continue;
        far[n] = next;
        isNew = true;
      }
    }
  }
  return far;
}

it("finds the shortest ways, and the seed at which each one began", () => {
  fc.assert(
    fc.property(grid, ({ w, h, open, seeds }) => {
      const { far, from } = spread({ w, h }, seeds, (i) => open[i]!);
      const own = seeds.map((seed) => plainWays(w, open, [seed]));
      const plain = plainWays(w, open, seeds);
      const isNear = (a: number, b: number): boolean =>
        a === b || Math.abs(a - b) < 1e-4;
      const wrong = plain.filter((d, i) => {
        const seed = own[seeds.indexOf(from[i]!)];
        const isFrom = d === Infinity ? from[i] === -1 : isNear(seed![i]!, d);
        return !isNear(far[i]!, d) || !isFrom;
      });
      expect(wrong).toEqual([]);
    }),
  );
});

it("gives a cell back for the spot in its middle", () => {
  fc.assert(
    fc.property(grid, fc.nat(80), ({ w, h }, n) => {
      const cell = n % (w * h);
      const ground = { w, h, solid: new Uint8Array(w * h) };
      const [x, y] = [cell % w, Math.floor(cell / w)];
      expect(cellAt(ground, toSpot(ground, x + 0.5, y + 0.5))).toBe(cell);
    }),
  );
});
