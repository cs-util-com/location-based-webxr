import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { fillSegmentBand, type ByteRaster } from "./raster-band.js";

const coord = fc.double({ min: -20, max: 80, noNaN: true });

describe("fillSegmentBand, properties", () => {
  // Why this test matters: the fill narrows each row to a column interval
  // before testing texels; if that interval were ever too narrow, a band
  // would lose texels at some angle. The paint must match an independent
  // point-in-band test at every texel centre, for any segment and width,
  // except centres within a hair of the band's edge, where either is right.
  it("paints exactly the texel centres in the band", () => {
    fc.assert(
      fc.property(
        coord,
        coord,
        coord,
        coord,
        fc.double({ min: 0.2, max: 6, noNaN: true }),
        fc.double({ min: 0.5, max: 3, noNaN: true }),
        (ax, ay, bx, by, w, texelM) => {
          const n = 40;
          const r: ByteRaster = {
            data: new Uint8Array(n * n),
            width: n,
            height: n,
            texelM,
            originX: -3,
            originY: 2,
          };
          fillSegmentBand(r, { x: ax, y: ay }, { x: bx, y: by }, w, 1);
          const length = Math.hypot(bx - ax, by - ay);
          let wrong = 0;
          for (let row = 0; row < n; row++) {
            for (let c = 0; c < n; c++) {
              const x = r.originX + (c + 0.5) * texelM;
              const y = r.originY + (row + 0.5) * texelM;
              let want = 0;
              let margin = Infinity;
              if (length > 0) {
                const dx = (bx - ax) / length;
                const dy = (by - ay) / length;
                const t = (x - ax) * dx + (y - ay) * dy;
                const s = (y - ay) * dx - (x - ax) * dy;
                const inT = t >= -w && t < length + w;
                const inS = s >= -w && s < w;
                want = inT && inS ? 1 : 0;
                margin = Math.min(
                  Math.abs(t + w),
                  Math.abs(t - length - w),
                  Math.abs(s + w),
                  Math.abs(s - w),
                );
              }
              const got = r.data[row * n + c];
              if (got !== want && margin > 1e-9) wrong++;
            }
          }
          expect(wrong).toBe(0);
        },
      ),
      { numRuns: 300 },
    );
  });
});
