/**
 * The rim of the ground beside the globe: its border posts take the globe's
 * heights, and a band inside them leads from the ground's own heights to
 * those, so the two surfaces meet at the hole's edge without a step. The
 * ground is drawn on a flat plane that touches the Earth at the frame's
 * origin, so the globe's heights are lowered by the Earth's curve first.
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
import { smoothstep } from "../easing.js";

/**
 * How far in from the rim the ground leads to the globe's heights, metres.
 * Measured at the two demo places, the steps at the rim are 0.1 to 0.3 m at
 * the median, 1.1 to 3.4 m at the 95th percentile and 14.3 m at most; over
 * 300 m that adds a slope of 7 % at most, 24 % for a 48 m step in steep
 * country, and the city cells around the user end more than 500 m inside.
 * That holds beside one side and where the two sides of a corner step alike.
 * Where they step by the same amount in opposite directions it is up to 4.9
 * times the step over the band half a band from the corner: 23 % for 14.3 m.
 */
export const RIM_BAND_M = 300;

/**
 * The Earth's mean radius, metres: a post d metres from the frame's origin is
 * drawn d^2/2R above the ellipsoid point of the same height. Against the
 * page's own placement on WGS84 this is within 1.2 cm at the ring's corners.
 */
const EARTH_RADIUS_M = 6_371_000;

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
 * The globe's heights at {@link rimPoints}, each lowered by the Earth's curve
 * at its distance from the frame's origin, so the rim is drawn where the
 * globe is: 2.4 m mid-side and 4.9 m at the corners of the ring. `undefined`
 * when one is missing or the read failed: the rim then stays as it is.
 */
export async function readRimHeights(
  provider: ElevationProvider,
  frame: EnuFrame,
  near: NearSquare,
  ring: OuterRing,
  signal?: AbortSignal,
): Promise<readonly number[] | undefined> {
  const points = rimPoints(near, ring);
  const heights = await provider
    .elevationAt(
      points.map((point) => frame.toLatLng(point)),
      signal,
    )
    .catch(() => []);
  const rim: number[] = [];
  for (const [i, { x, y }] of points.entries()) {
    const height = heights[i];
    if (height === undefined || !Number.isFinite(height)) return undefined;
    rim.push(height - (x * x + y * y) / (2 * EARTH_RADIUS_M));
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
  const inBand = linesInBand(lines, bandM);
  for (let row = 0; row < field.side; row++) {
    for (let col = 0; col < field.side; col++) {
      if (inBand[row] !== true && inBand[col] !== true) continue;
      const move = blendedMove(sidesAt(offsets, lines, row, col), bandM);
      const i = row * field.side + col;
      if (move !== 0) heights[i] = (own[i] ?? NaN) + move;
    }
  }
  return { ...field, heights, reliefM: peakToTrough(heights) };
}

/** Whether each grid line lies less than `bandM` from either end line. */
function linesInBand(lines: ArrayLike<number>, bandM: number): boolean[] {
  const from = lines[0] ?? NaN;
  const to = lines[lines.length - 1] ?? NaN;
  return Array.from(lines, (line) => Math.min(line - from, to - line) < bandM);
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
 * distance, each fading out at the band's end, and what a post keeps of its
 * own height is the product of what each side alone would leave it. A fade by
 * the nearest side alone would crease where the nearer side changes.
 */
function blendedMove(
  sides: readonly (readonly [distanceM: number, offsetM: number])[],
  bandM: number,
): number {
  let kept = 1;
  let weights = 0;
  let sum = 0;
  for (const [distanceM, offsetM] of sides) {
    if (distanceM >= bandM) continue;
    if (distanceM <= 0) return offsetM;
    const fade = smoothstep(1 - distanceM / bandM);
    kept *= 1 - fade;
    const weight = fade / distanceM ** 2;
    weights += weight;
    sum += weight * offsetM;
  }
  if (weights === 0) return 0;
  return (1 - kept) * (sum / weights);
}
