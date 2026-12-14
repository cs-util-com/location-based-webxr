/**
 * Thick lines for a byte raster: paints every texel whose centre lies in a
 * segment's band. The ground tint draws field boundaries with it; hedges and
 * tree rows can use it the same way.
 *
 * THE BAND, EXACTLY. For a segment a-b of length L, unit direction d and
 * left normal n, a point p is in the band when
 * `-w <= d.(p - a) < L + w` and `-w <= n.(p - a) < w`, w the half width:
 * a rectangle with square caps, so the bands of a polyline's segments
 * overlap at every vertex and a corner shows no notch. Each candidate texel
 * centre is tested against that predicate, so the paint is exact at texel
 * centres, with no scanline rounding.
 *
 * @see raster-band.ts.md
 */

import type { EnuPoint } from "./enu.js";

/** A byte raster over ENU metres: row 0 the south edge, row-major. */
export interface ByteRaster {
  readonly data: Uint8Array;
  readonly width: number;
  readonly height: number;
  readonly texelM: number;
  /** ENU metres of texel 0's south-west corner. */
  readonly originX: number;
  readonly originY: number;
}

/**
 * Paints `value` into every texel of `raster` whose centre lies in the band
 * of half width `halfWidthM` around segment a-b (see the module comment). A
 * segment of length 0, or a half width that is not above 0, paints nothing.
 */
export function fillSegmentBand(
  raster: ByteRaster,
  a: EnuPoint,
  b: EnuPoint,
  halfWidthM: number,
  value: number,
): void {
  const ex = b.x - a.x;
  const ey = b.y - a.y;
  const length = Math.hypot(ex, ey);
  if (!(length > 0) || !(halfWidthM > 0)) return;
  const dx = ex / length;
  const dy = ey / length;
  const w = halfWidthM;
  const { data, width, height, texelM, originX, originY } = raster;
  // The band's corners bound the rows and columns to test.
  const corners = [
    [a.x - dx * w - dy * w, a.y - dy * w + dx * w],
    [a.x - dx * w + dy * w, a.y - dy * w - dx * w],
    [b.x + dx * w - dy * w, b.y + dy * w + dx * w],
    [b.x + dx * w + dy * w, b.y + dy * w - dx * w],
  ] as const;
  const xs = corners.map((c) => c[0]);
  const ys = corners.map((c) => c[1]);
  const r0 = Math.max(0, Math.floor((Math.min(...ys) - originY) / texelM));
  const r1 = Math.min(
    height - 1,
    Math.floor((Math.max(...ys) - originY) / texelM),
  );
  const cMin = Math.max(0, Math.floor((Math.min(...xs) - originX) / texelM));
  const cMax = Math.min(
    width - 1,
    Math.floor((Math.max(...xs) - originX) / texelM),
  );
  for (let r = r0; r <= r1; r++) {
    const py = originY + (r + 0.5) * texelM - a.y;
    const [c0, c1] = rowColumns(py, dx, dy, length, w, a.x - originX, texelM);
    const lo = Math.max(cMin, c0);
    const hi = Math.min(cMax, c1);
    for (let c = lo; c <= hi; c++) {
      const px = originX + (c + 0.5) * texelM - a.x;
      const t = px * dx + py * dy;
      const s = py * dx - px * dy;
      if (t >= -w && t < length + w && s >= -w && s < w) {
        data[r * width + c] = value;
      }
    }
  }
}

/**
 * The columns of one row (its centre `py` metres north of a) that can hold
 * band texels: the band's x interval on that line, widened by a column each
 * side, so the exact test above decides the edges.
 */
function rowColumns(
  py: number,
  dx: number,
  dy: number,
  length: number,
  w: number,
  ax: number,
  texelM: number,
): [number, number] {
  // t = px*dx + py*dy in [-w, L + w); s = py*dx - px*dy in [-w, w).
  let lo = -Infinity;
  let hi = Infinity;
  const slab = (k: number, c: number, from: number, to: number): void => {
    if (k === 0) {
      if (c < from || c >= to) {
        lo = Infinity;
        hi = -Infinity;
      }
      return;
    }
    const x0 = (from - c) / k;
    const x1 = (to - c) / k;
    lo = Math.max(lo, Math.min(x0, x1));
    hi = Math.min(hi, Math.max(x0, x1));
  };
  slab(dx, py * dy, -w, length + w);
  slab(-dy, py * dx, -w, w);
  if (!(lo <= hi)) return [1, 0];
  return [
    Math.floor((lo + ax) / texelM - 0.5) - 1,
    Math.ceil((hi + ax) / texelM - 0.5) + 1,
  ];
}

/**
 * `fillSegmentBand` over each segment of `points`, and from the last point
 * back to the first when `closed`.
 */
export function fillPolylineBand(
  raster: ByteRaster,
  points: readonly EnuPoint[],
  closed: boolean,
  halfWidthM: number,
  value: number,
): void {
  const n = points.length;
  const segments = closed && n > 2 ? n : n - 1;
  for (let i = 0; i < segments; i++) {
    fillSegmentBand(
      raster,
      points[i] as EnuPoint,
      points[(i + 1) % n] as EnuPoint,
      halfWidthM,
      value,
    );
  }
}
