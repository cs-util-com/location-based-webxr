/**
 * Contrast-limited adaptive histogram equalisation (CLAHE) of an 8-bit
 * grey image. Per tile of a `tiles x tiles` grid (fewer on an axis
 * shorter than `tiles` pixels): a 256-bin histogram clipped at
 * `clipLimit` times its mean bin count (the excess spread evenly over all
 * bins, one pass) and its map `255 * (cdf - cdfMin) / (N - cdfMin)`.
 * Per pixel: the bilinear blend of the maps of the four nearest tile
 * centres, positions taken from pixel and tile centres. The results
 * differ slightly from OpenCV's `createCLAHE(2, (8, 8))`, whose map and
 * clip redistribution are not the same.
 * The front end of the engine SIFT arms that try it in low light.
 *
 * @see clahe.ts.md
 */

/** A CLAHE setting: tiles per axis and the clip as a multiple of the mean bin count. */
export interface ClaheSpec {
  readonly tiles: number;
  /** At least 1; `Infinity` clips nothing (plain equalisation per tile). */
  readonly clipLimit: number;
}

/** Tiles 8, clip 2: the setting the engine SIFT arms use. */
export const CLAHE_T8C2: ClaheSpec = { tiles: 8, clipLimit: 2 };

/** The setting's short name, e.g. `t8c2`. */
export const claheName = (s: ClaheSpec): string =>
  `t${String(s.tiles)}c${String(s.clipLimit)}`;

/**
 * The equalising map of a histogram: the cumulative count from the first
 * used bin, scaled to 0-255. A histogram with one used bin (or none) maps
 * every value to itself.
 */
function equalisingLut(hist: Float64Array): Float64Array {
  const lut = new Float64Array(256);
  let total = 0;
  for (let v = 0; v < 256; v++) {
    total += hist[v]!;
  }
  let cdf = 0;
  let cdfMin = -1;
  for (let v = 0; v < 256; v++) {
    cdf += hist[v]!;
    if (cdfMin < 0 && hist[v]! > 0) {
      cdfMin = cdf;
    }
    lut[v] =
      cdfMin >= 0 && total - cdfMin > 0
        ? (255 * Math.max(0, cdf - cdfMin)) / (total - cdfMin)
        : v;
  }
  return lut;
}

/**
 * Where each pixel column (or row) sits between tile centres: the lower
 * tile, the upper tile and the weight of the upper one, clamped at the
 * border tiles.
 */
function axisBlend(
  n: number,
  tiles: number,
): { lo: Int32Array; hi: Int32Array; f: Float64Array } {
  const lo = new Int32Array(n);
  const hi = new Int32Array(n);
  const f = new Float64Array(n);
  const step = n / tiles;
  for (let p = 0; p < n; p++) {
    const g = Math.min(tiles - 1, Math.max(0, (p + 0.5) / step - 0.5));
    const g0 = Math.floor(g);
    lo[p] = g0;
    hi[p] = Math.min(tiles - 1, g0 + 1);
    f[p] = g - g0;
  }
  return { lo, hi, f };
}

/**
 * CLAHE of a row-major 8-bit grey image; returns a new image of the same
 * size, rounded to whole grey levels. The input is not changed.
 *
 * @throws RangeError for a size that is not a positive integer pair, a
 *   buffer that is not `width x height` long, fewer than one tile or a
 *   clip limit below 1.
 */
export function claheGrey(
  grey: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  spec: ClaheSpec,
): Uint8Array {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1
  ) {
    throw new RangeError(
      `clahe: size ${String(width)}x${String(height)} must be positive integers`,
    );
  }
  if (grey.length !== width * height) {
    throw new RangeError(
      `clahe: ${String(grey.length)} pixels for ${String(width)}x${String(height)}`,
    );
  }
  const { tiles, clipLimit } = spec;
  if (!(Number.isInteger(tiles) && tiles >= 1) || !(clipLimit >= 1)) {
    throw new RangeError(
      `clahe: tiles ${String(tiles)} must be a whole number from 1 and clip ${String(clipLimit)} at least 1`,
    );
  }
  // An axis shorter than the tile count gets one tile per pixel: an empty
  // tile has no histogram, and its identity map would put a tile pattern
  // into a uniform frame.
  const tilesX = Math.min(tiles, width);
  const tilesY = Math.min(tiles, height);
  const tw = width / tilesX;
  const th = height / tilesY;
  const luts: Float64Array[] = [];
  const hist = new Float64Array(256);
  for (let ty = 0; ty < tilesY; ty++) {
    for (let tx = 0; tx < tilesX; tx++) {
      hist.fill(0);
      const x0 = Math.floor(tx * tw);
      const x1 = Math.floor((tx + 1) * tw);
      const y0 = Math.floor(ty * th);
      const y1 = Math.floor((ty + 1) * th);
      for (let y = y0; y < y1; y++) {
        const row = y * width;
        for (let x = x0; x < x1; x++) {
          hist[grey[row + x]!]!++;
        }
      }
      if (Number.isFinite(clipLimit)) {
        const cap = (clipLimit * (x1 - x0) * (y1 - y0)) / 256;
        let excess = 0;
        for (let v = 0; v < 256; v++) {
          if (hist[v]! > cap) {
            excess += hist[v]! - cap;
            hist[v] = cap;
          }
        }
        const share = excess / 256;
        for (let v = 0; v < 256; v++) {
          hist[v]! += share;
        }
      }
      luts.push(equalisingLut(hist));
    }
  }
  const cols = axisBlend(width, tilesX);
  const rows = axisBlend(height, tilesY);
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const ry0 = rows.lo[y]! * tilesX;
    const ry1 = rows.hi[y]! * tilesX;
    const fy = rows.f[y]!;
    for (let x = 0; x < width; x++) {
      const v = grey[y * width + x]!;
      const cx0 = cols.lo[x]!;
      const cx1 = cols.hi[x]!;
      const fx = cols.f[x]!;
      const top = luts[ry0 + cx0]![v]! * (1 - fx) + luts[ry0 + cx1]![v]! * fx;
      const bottom =
        luts[ry1 + cx0]![v]! * (1 - fx) + luts[ry1 + cx1]![v]! * fx;
      const blended = top * (1 - fy) + bottom * fy;
      out[y * width + x] = Math.min(255, Math.max(0, Math.round(blended)));
    }
  }
  return out;
}
