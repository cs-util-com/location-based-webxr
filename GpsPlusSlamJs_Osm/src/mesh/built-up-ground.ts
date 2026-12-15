/**
 * Which ground is built up: the share of a square around each point that
 * building footprints cover, against one threshold. The ground tint uses it
 * to tell a city block with no mapped land use from open country with none.
 *
 * COARSE IN, SMOOTH OUT. The footprints arrive as a 0/1 raster of
 * `BUILT_UP_CELL_M` cells; the share is taken per cell over a summed-area
 * table and interpolated between cell centres, so the town's edge is a
 * smooth line and not a staircase of cells.
 *
 * @see built-up-ground.ts.md
 */

/** The side of a footprint cell, metres: under a small house's width. */
export const BUILT_UP_CELL_M = 8;

/** The share is taken over a square of this half width, metres. */
export const BUILT_UP_REACH_M = 60;

/** Ground is built up from this share of covered ground on. */
export const BUILT_UP_MIN_SHARE = 0.1;

/**
 * The share of covered cells in the square of `reach` cells to every side of
 * each cell, cut to the raster (so the window's edge is not read as open
 * ground). `covered` is row-major, 1 for a cell under a building, else 0.
 */
export function coveredShares(
  covered: Uint8Array,
  width: number,
  height: number,
  reach: number,
): Float32Array {
  const stride = width + 1;
  const sums = new Float64Array(stride * (height + 1));
  for (let r = 0; r < height; r++) {
    let row = 0;
    for (let c = 0; c < width; c++) {
      row += covered[r * width + c] as number;
      sums[(r + 1) * stride + c + 1] =
        (sums[r * stride + c + 1] as number) + row;
    }
  }
  const shares = new Float32Array(width * height);
  for (let r = 0; r < height; r++) {
    const r0 = Math.max(0, r - reach);
    const r1 = Math.min(height, r + reach + 1);
    for (let c = 0; c < width; c++) {
      const c0 = Math.max(0, c - reach);
      const c1 = Math.min(width, c + reach + 1);
      const sum =
        (sums[r1 * stride + c1] as number) -
        (sums[r0 * stride + c1] as number) -
        (sums[r1 * stride + c0] as number) +
        (sums[r0 * stride + c0] as number);
      shares[r * width + c] = sum / ((r1 - r0) * (c1 - c0));
    }
  }
  return shares;
}

/** A raster's size and texel over the shared window. */
interface RasterSize {
  readonly width: number;
  readonly height: number;
  readonly texelM: number;
}

/**
 * Writes `value` into every 0 texel of `classes` whose ground is built up:
 * the share around it, interpolated between the cells of `covered`, is at
 * least `BUILT_UP_MIN_SHARE`. Both rasters start at the same corner. A texel
 * with a class already keeps it.
 */
export function paintBuiltUpGround(
  classes: Uint8Array,
  plan: RasterSize,
  covered: Uint8Array,
  cells: RasterSize,
  value: number,
): void {
  const reach = Math.max(1, Math.round(BUILT_UP_REACH_M / cells.texelM));
  const shares = coveredShares(covered, cells.width, cells.height, reach);
  const scale = plan.texelM / cells.texelM;
  const lastC = cells.width - 1;
  const lastR = cells.height - 1;
  for (let r = 0; r < plan.height; r++) {
    const y = Math.min(lastR, Math.max(0, (r + 0.5) * scale - 0.5));
    const r0 = Math.floor(y);
    const fy = y - r0;
    const below = r0 * cells.width;
    const above = Math.min(lastR, r0 + 1) * cells.width;
    for (let c = 0; c < plan.width; c++) {
      const at = r * plan.width + c;
      if (classes[at] !== 0) continue;
      const x = Math.min(lastC, Math.max(0, (c + 0.5) * scale - 0.5));
      const c0 = Math.floor(x);
      const c1 = Math.min(lastC, c0 + 1);
      const fx = x - c0;
      const low =
        (shares[below + c0] as number) * (1 - fx) +
        (shares[below + c1] as number) * fx;
      const high =
        (shares[above + c0] as number) * (1 - fx) +
        (shares[above + c1] as number) * fx;
      if (low * (1 - fy) + high * fy >= BUILT_UP_MIN_SHARE) classes[at] = value;
    }
  }
}
