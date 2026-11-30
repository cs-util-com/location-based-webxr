import { describe, expect, it } from "vitest";
import fc from "fast-check";

import { pairsAboveScore, ratioMatches } from "./engine-sift-arms";

const DIM = 4;

/** The ratio test spelled out pair by pair, as the reference. */
function reference(
  a: Uint8Array,
  nA: number,
  b: Uint8Array,
  nB: number,
  ratio: number,
) {
  const d = (ia: number, ib: number) => {
    let s = 0;
    for (let k = 0; k < DIM; k++) {
      s += (a[ia * DIM + k]! - b[ib * DIM + k]!) ** 2;
    }
    return s;
  };
  // The same compare as the implementation: sqrt(d1) < ratio * sqrt(d2).
  const passes = (dists: number[]) => {
    const sorted = [...dists].sort((x, y) => x - y);
    return (
      sorted.length < 2 || Math.sqrt(sorted[0]!) < ratio * Math.sqrt(sorted[1]!)
    );
  };
  const out: number[] = [];
  for (let ia = 0; ia < nA; ia++) {
    const row = Array.from({ length: nB }, (_, ib) => d(ia, ib));
    if (row.length === 0) {
      continue;
    }
    const ib = row.indexOf(Math.min(...row));
    const col = Array.from({ length: nA }, (_, j) => d(j, ib));
    if (col.indexOf(Math.min(...col)) === ia && passes(row) && passes(col)) {
      out.push(ia, ib);
    }
  }
  return out;
}

const descriptors = fc.integer({ min: 0, max: 8 }).chain((n) =>
  fc.record({
    n: fc.constant(n),
    d: fc.uint8Array({ minLength: n * DIM, maxLength: n * DIM, max: 6 }),
  }),
);

describe("ratioMatches properties", () => {
  // Why: the one-pass best/second-best bookkeeping must equal the plain
  // definition (mutual nearest, ratio both ways), ties included: small
  // byte values make equal distances common.
  it("equals the pair-by-pair definition", () => {
    fc.assert(
      fc.property(
        descriptors,
        descriptors,
        fc.constantFrom(0.6, 0.8, 1),
        (A, B, ratio) => {
          expect(
            Array.from(ratioMatches(A.d, A.n, B.d, B.n, ratio, DIM)),
          ).toEqual(reference(A.d, A.n, B.d, B.n, ratio));
        },
      ),
    );
  });
});

describe("pairsAboveScore properties", () => {
  // Why: a higher bar never keeps a match a lower bar drops, and every
  // kept pair indexes real keypoints.
  it("is monotone in the bar and stays in range", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            m: fc.integer({ min: -1, max: 9 }),
            s: fc.double({ min: 0, max: 1, noNaN: true }),
          }),
          { maxLength: 12 },
        ),
        fc.integer({ min: 0, max: 12 }),
        fc.integer({ min: 0, max: 10 }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        (rows, nA, nB, x, y) => {
          const out = {
            matches0: rows.map((r) => r.m),
            mscores0: rows.map((r) => r.s),
          };
          const lo = pairsAboveScore(out, nA, nB, Math.min(x, y));
          const hi = pairsAboveScore(out, nA, nB, Math.max(x, y));
          const loSet = new Set(
            Array.from({ length: lo.length / 2 }, (_, i) => lo[2 * i]),
          );
          for (let i = 0; i < hi.length; i += 2) {
            expect(loSet.has(hi[i])).toBe(true);
          }
          for (let i = 0; i < lo.length; i += 2) {
            expect(lo[i]!).toBeLessThan(nA);
            expect(lo[i + 1]!).toBeGreaterThanOrEqual(0);
            expect(lo[i + 1]!).toBeLessThan(nB);
          }
        },
      ),
    );
  });
});
