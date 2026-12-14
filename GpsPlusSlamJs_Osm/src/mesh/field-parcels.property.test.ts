import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { EnuPoint } from "./enu.js";
import { paintParcelSpan, parcelAt, parcelLayout } from "./field-parcels.js";

/** A random field: a convex-ish ring of 3 to 8 points around a centre. */
const ring = fc
  .record({
    cx: fc.double({ min: -300, max: 300, noNaN: true }),
    cy: fc.double({ min: -300, max: 300, noNaN: true }),
    radii: fc.array(fc.double({ min: 20, max: 900, noNaN: true }), {
      minLength: 3,
      maxLength: 8,
    }),
    turn: fc.double({ min: 0, max: 2 * Math.PI, noNaN: true }),
  })
  .map(({ cx, cy, radii, turn }) =>
    radii.map((r, i) => {
      const a = turn + (2 * Math.PI * i) / radii.length;
      return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
    }),
  );

const WINDOW: EnuPoint[] = [
  { x: -1200, y: -1200 },
  { x: 1200, y: 1200 },
];

describe("paintParcelSpan, properties", () => {
  // Why this test matters: the span painter keeps its strip and parcel from
  // texel to texel and searches again only when u or v leaves them; a missed
  // re-search (a row leaving a strip backwards, a parcel past the table's
  // end) would paint a run of texels in the wrong tone. For any field, row,
  // texel size and half width, every byte must equal the direct lookup.
  it("paints every texel as the direct lookup at its centre", () => {
    fc.assert(
      fc.property(
        ring,
        fc.string({ minLength: 1, maxLength: 8 }),
        fc.double({ min: -1200, max: 1200, noNaN: true }),
        fc.double({ min: -1200, max: 0, noNaN: true }),
        fc.double({ min: 0.5, max: 4, noNaN: true }),
        fc.double({ min: 0, max: 3, noNaN: true }),
        (points, key, y, x0, step, hw) => {
          const layout = parcelLayout(key, 0, points, WINDOW);
          if (layout === undefined) return;
          const count = Math.ceil(2400 / step);
          const out = new Uint8Array(count);
          paintParcelSpan(
            out,
            0,
            0,
            count - 1,
            x0,
            y,
            step,
            layout,
            26,
            40,
            hw,
          );
          let wrong = 0;
          for (let i = 0; i < count; i++) {
            const x = x0 + (i + 0.5) * step;
            const hit = parcelAt(layout, x, y, hw);
            if (out[i] !== (hit.onEdge ? 40 : 26 + hit.tone)) wrong++;
          }
          expect(wrong).toBe(0);
        },
      ),
      { numRuns: 200 },
    );
  });

  // Why this test matters: the cut must cover the tabled part of the field
  // with strips and parcels of the look's sizes, with no gap or overlap
  // between them, whatever the field's shape and angle.
  it("tables contiguous strips and parcels of the look's sizes", () => {
    fc.assert(
      fc.property(
        ring,
        fc.string({ minLength: 1, maxLength: 8 }),
        (points, key) => {
          const layout = parcelLayout(key, 0, points, WINDOW);
          if (layout === undefined) return;
          const { stripEdges, parcelStart, parcelEdges, tones } = layout;
          for (let s = 0; s + 1 < stripEdges.length; s++) {
            const w = (stripEdges[s + 1] as number) - (stripEdges[s] as number);
            expect(w).toBeGreaterThanOrEqual(30);
            expect(w).toBeLessThan(120);
            const first = (parcelStart[s] as number) + s;
            const last = (parcelStart[s + 1] as number) + s;
            expect(last).toBeGreaterThan(first);
            for (let p = first; p < last; p++) {
              const l =
                (parcelEdges[p + 1] as number) - (parcelEdges[p] as number);
              expect(l).toBeGreaterThanOrEqual(120);
              expect(l).toBeLessThan(440);
            }
          }
          expect(tones.length).toBe(parcelStart[stripEdges.length - 1]);
          expect(tones.every((t) => t < 10)).toBe(true);
        },
      ),
      { numRuns: 200 },
    );
  });
});
