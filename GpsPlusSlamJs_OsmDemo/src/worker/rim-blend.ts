/**
 * The rim of the ground beside the globe: its border posts take the globe's
 * heights, and a band inside them leads from the ground's own heights to
 * those, so the two surfaces meet at the hole's edge without a step.
 *
 * Applied to the held grid itself, so the ground, the buildings, the roads and
 * the trees all read the same blended heights and nothing floats or sinks.
 *
 * @see rim-blend.ts.md
 */

import {
  gridOffsets,
  peakToTrough,
  type ElevationProvider,
  type EnuFrame,
  type EnuPoint,
  type HeightfieldData,
  type NearSquare,
  type OuterRing,
} from "osm-h3";

/**
 * How far in from the rim the ground leads to the globe's heights, metres.
 * Steps at the rim are 5 to 8 m mostly and up to 48 m in steep country; over
 * 300 m the steepest of them adds a slope of 24 % at most, and the city cells
 * around the user end more than 500 m inside.
 */
export const RIM_BAND_M = 300;

/**
 * The border posts of the grid that `near` with `ring` around it becomes, in
 * the scene's frame: the south row, the north row (west to east), the west
 * column, the east column (south to north). Corners come twice.
 *
 * Known before any height, so the globe's heights there can be asked for at
 * the same moment as the near ones.
 */
export function rimPoints(near: NearSquare, ring: OuterRing): EnuPoint[] {
  const pad = Math.round((ring.extentM - near.extentM) / ring.spacingM);
  const side = near.side + pad * 2;
  const lines = gridOffsets({
    side,
    extentM: ring.extentM,
    fine: { side: near.side, extentM: near.extentM },
  });
  const { x: cx, y: cy } = near.centreEnu;
  const first = lines[0] ?? NaN;
  const last = lines[side - 1] ?? NaN;
  const along = (make: (line: number) => EnuPoint): EnuPoint[] =>
    Array.from(lines, make);
  return [
    ...along((x) => ({ x: x + cx, y: first + cy })),
    ...along((x) => ({ x: x + cx, y: last + cy })),
    ...along((y) => ({ x: first + cx, y: y + cy })),
    ...along((y) => ({ x: last + cx, y: y + cy })),
  ];
}

/**
 * The globe's heights at {@link rimPoints}, or `undefined` when one is
 * missing or the read failed: the rim then stays as it is.
 */
export async function readRimHeights(
  provider: ElevationProvider,
  frame: EnuFrame,
  near: NearSquare,
  ring: OuterRing,
  signal?: AbortSignal,
): Promise<readonly number[] | undefined> {
  const points = rimPoints(near, ring).map((point) => frame.toLatLng(point));
  const heights = await provider.elevationAt(points, signal).catch(() => []);
  const rim: number[] = [];
  for (let i = 0; i < points.length; i++) {
    const height = heights[i];
    if (height === undefined || !Number.isFinite(height)) return undefined;
    rim.push(height);
  }
  return rim;
}

/**
 * `field` with its border posts at `rim` (one height per {@link rimPoints},
 * above the same zero as the field's) and the band of `bandM` inside them
 * blended. The field itself when there is no `rim`, or when `rim` was read for
 * another grid. Posts `bandM` or farther inside keep their heights exactly.
 */
export function withRim(
  field: HeightfieldData,
  rim: ArrayLike<number> | undefined,
  bandM: number,
): HeightfieldData {
  if (rim === undefined || !field.hasData || rim.length !== field.side * 4) {
    return field;
  }
  const offsets = rimOffsets(field, rim);
  const lines = gridOffsets(field);
  const own = field.heights;
  const heights = Float32Array.from(own);
  for (let row = 0; row < field.side; row++) {
    for (let col = 0; col < field.side; col++) {
      const move = blendedMove(sidesAt(offsets, lines, row, col), bandM);
      const i = row * field.side + col;
      if (move !== 0) heights[i] = (own[i] ?? NaN) + move;
    }
  }
  return { ...field, heights, reliefM: peakToTrough(heights) };
}

/** The globe's height minus the field's along each side, in rim order. */
interface RimOffsets {
  readonly south: Float64Array;
  readonly north: Float64Array;
  readonly west: Float64Array;
  readonly east: Float64Array;
}

function rimOffsets(
  field: HeightfieldData,
  rim: ArrayLike<number>,
): RimOffsets {
  const { side, heights } = field;
  const last = side - 1;
  const offsets = (sideAt: number, post: (k: number) => number): Float64Array =>
    Float64Array.from(
      { length: side },
      (_, k) => (rim[sideAt * side + k] ?? NaN) - (heights[post(k)] ?? NaN),
    );
  return {
    south: offsets(0, (k) => k),
    north: offsets(1, (k) => last * side + k),
    west: offsets(2, (k) => k * side),
    east: offsets(3, (k) => k * side + last),
  };
}

/** The post's distance to each side, with that side's offset facing it. */
function sidesAt(
  { south, north, west, east }: RimOffsets,
  lines: ArrayLike<number>,
  row: number,
  col: number,
): (readonly [distanceM: number, offsetM: number])[] {
  const from = lines[0] ?? NaN;
  const to = lines[lines.length - 1] ?? NaN;
  const x = lines[col] ?? NaN;
  const y = lines[row] ?? NaN;
  return [
    [x - from, west[row] ?? NaN],
    [to - x, east[row] ?? NaN],
    [y - from, south[col] ?? NaN],
    [to - y, north[col] ?? NaN],
  ];
}

/**
 * How far a post moves, from its distance to each side and that side's offset
 * there. On a side it is that side's offset; inward it fades out over the
 * band. Near a corner the sides are weighed by the inverse square of their
 * distance, each fading out at the band's end, so the move has no crease
 * where the nearer side changes.
 */
function blendedMove(
  sides: readonly (readonly [distanceM: number, offsetM: number])[],
  bandM: number,
): number {
  let nearestM = Infinity;
  let weights = 0;
  let sum = 0;
  for (const [distanceM, offsetM] of sides) {
    if (distanceM >= bandM) continue;
    if (distanceM <= 0) return offsetM;
    nearestM = Math.min(nearestM, distanceM);
    const weight = smoothstep(1 - distanceM / bandM) / distanceM ** 2;
    weights += weight;
    sum += weight * offsetM;
  }
  if (weights === 0) return 0;
  return smoothstep(1 - nearestM / bandM) * (sum / weights);
}

/** 0 at 0, 1 at 1, flat at both ends. */
function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}
