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
 * Ground is a dense town from this share on: between the closed blocks of a
 * city, where the ground is paved, and houses with gardens, where it is not.
 */
export const DENSE_TOWN_MIN_SHARE = 0.3;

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
export interface RasterSize {
  readonly width: number;
  readonly height: number;
  readonly texelM: number;
}

/** The footprints around each cell, as the two paints read them. */
export interface BuiltShares {
  readonly cells: RasterSize;
  readonly shares: Float32Array;
}

/** `coveredShares` of a footprint raster at the reach of `BUILT_UP_REACH_M`. */
export function builtShares(
  covered: Uint8Array,
  cells: RasterSize,
): BuiltShares {
  const reach = Math.max(1, Math.round(BUILT_UP_REACH_M / cells.texelM));
  return {
    cells,
    shares: coveredShares(covered, cells.width, cells.height, reach),
  };
}

/** The two cells a place lies between along one axis, and how far it is. */
function between(
  metres: number,
  texelM: number,
  count: number,
): readonly [low: number, high: number, share: number] {
  const cell = Math.min(count - 1, Math.max(0, metres / texelM - 0.5));
  const low = Math.floor(cell);
  return [low, Math.min(count - 1, low + 1), cell - low];
}

/** The share at a point `x` east and `y` north of the raster's corner, metres. */
export function builtShareAt(built: BuiltShares, x: number, y: number): number {
  const { cells, shares } = built;
  const [c0, c1, fx] = between(x, cells.texelM, cells.width);
  const [r0, r1, fy] = between(y, cells.texelM, cells.height);
  const row = (r: number): number =>
    (shares[r * cells.width + c0] as number) * (1 - fx) +
    (shares[r * cells.width + c1] as number) * fx;
  return row(r0) * (1 - fy) + row(r1) * fy;
}

/** What `paintBuiltGround` writes where. */
export interface BuiltPaint {
  /** The byte written. */
  readonly value: number;
  /** Written from this interpolated share on. */
  readonly minShare: number;
  /** 1 for each byte that may be painted over; any other texel is kept. */
  readonly over: Uint8Array;
}

/**
 * Writes `paint.value` into every texel of `classes` that may be painted over
 * and whose ground is built up to `paint.minShare`. Both rasters start at the
 * same corner.
 */
export function paintBuiltGround(
  classes: Uint8Array,
  plan: RasterSize,
  built: BuiltShares,
  paint: BuiltPaint,
): void {
  const { cells, shares } = built;
  // ONE LINE OF CELLS PER ROW: a raster has four million texels.
  const line = new Float32Array(cells.width);
  for (let r = 0; r < plan.height; r++) {
    const y = (r + 0.5) * plan.texelM;
    const [r0, r1, fy] = between(y, cells.texelM, cells.height);
    for (let c = 0; c < cells.width; c++) {
      line[c] =
        (shares[r0 * cells.width + c] as number) * (1 - fy) +
        (shares[r1 * cells.width + c] as number) * fy;
    }
    for (let c = 0; c < plan.width; c++) {
      const at = r * plan.width + c;
      if (paint.over[classes[at] as number] !== 1) continue;
      const x = ((c + 0.5) * plan.texelM) / cells.texelM - 0.5;
      const cell = Math.min(cells.width - 1, Math.max(0, x));
      const low = Math.floor(cell);
      const high = Math.min(cells.width - 1, low + 1);
      const share =
        (line[low] as number) * (1 - (cell - low)) +
        (line[high] as number) * (cell - low);
      if (share >= paint.minShare) classes[at] = paint.value;
    }
  }
}
