/**
 * How much each point of the ground lies in a hollow or on a ridge: the
 * height against the mean height around it. Light reaches a hollow from less
 * of the sky than a ridge, which a light without bounces leaves out, so a
 * page can darken the one and lift the other (`three/noon-light.ts`).
 *
 * @see ground-hollows.ts.md
 */
import { gridOffsets, type HeightfieldData } from "../elevation/heightfield.js";

/**
 * The neighbourhoods, metres to each side, and what a point as far under its
 * mean as the neighbourhood is wide would count: a ditch and a valley.
 */
const AROUND = [
  { reachM: 36, weight: 5 },
  { reachM: 120, weight: 3.2 },
] as const;

/** The depth that counts as a whole hollow (1). */
const FULL = 0.4;

/** Where the two ends of each post's neighbourhood fall between the posts. */
interface Ends {
  readonly post: Uint32Array;
  readonly part: Float64Array;
}

/**
 * -1 (a ridge) over 0 (an even slope or flat ground) to 1 (a hollow) as
 * signed bytes (times 127), one for each post, in the order of the ground's
 * mesh: row by row from the north. It falls to 0 toward the edge, where
 * nothing is known of the land outside.
 *
 * @throws RangeError when the heights do not fill the grid.
 */
export function groundHollows(
  field: Pick<HeightfieldData, "heights" | "side" | "extentM" | "fine">,
): Int8Array {
  const { heights, side } = field;
  const out = new Int8Array(side * side);
  if (heights.length !== out.length) {
    throw new RangeError(
      `${heights.length} heights do not fill a grid of ${side} posts per side`,
    );
  }
  if (side < 2) return out;
  const lines = gridOffsets(field);
  const depth = new Float32Array(out.length);
  for (const { reachM, weight } of AROUND) {
    const mean = meanAround(heights, lines, reachM);
    for (let i = 0; i < depth.length; i += 1) {
      depth[i]! += ((mean[i]! - heights[i]!) / reachM) * weight;
    }
  }
  // The widest neighbourhood has to fit, or the value fades toward the edge.
  const widest = Math.max(...AROUND.map((around) => around.reachM));
  const inside = lines.map((at) =>
    Math.min(1, (at - lines[0]!) / widest, (lines[side - 1]! - at) / widest),
  );
  for (let row = 0; row < side; row += 1) {
    const from = (side - 1 - row) * side;
    for (let col = 0; col < side; col += 1) {
      const share =
        (depth[from + col]! / FULL) *
        Math.min(inside[col]!, inside[side - 1 - row]!);
      // A height that is not a number gives even ground, not a black spot.
      if (!Number.isFinite(share)) continue;
      out[row * side + col] = Math.round(
        127 * Math.min(1, Math.max(-1, share)),
      );
    }
  }
  return out;
}

/** The mean over a square `reachM` to each side, smaller near the edge. */
function meanAround(
  heights: Float32Array,
  lines: Float64Array,
  reachM: number,
): Float32Array {
  const side = lines.length;
  const half = lines.map((at) =>
    Math.max(0, Math.min(reachM, at - lines[0]!, lines[side - 1]! - at)),
  );
  const low = endsOf(lines, half, -1);
  const high = endsOf(lines, half, 1);
  const along = meanAlong(heights, lines, half, low, high, side, 1);
  return meanAlong(along, lines, half, low, high, 1, side);
}

function endsOf(lines: Float64Array, half: Float64Array, sign: 1 | -1): Ends {
  const last = lines.length - 1;
  const post = new Uint32Array(lines.length);
  const part = new Float64Array(lines.length);
  let k = 0;
  lines.forEach((at, i) => {
    const end = at + sign * half[i]!;
    while (k < last - 1 && lines[k + 1]! <= end) k += 1;
    // The ends of the last posts come back toward the edge's own post.
    while (k > 0 && lines[k]! > end) k -= 1;
    post[i] = k;
    part[i] = (end - lines[k]!) / (lines[k + 1]! - lines[k]!);
  });
  return { post, part };
}

/**
 * The mean along one axis, from the running integral of the heights with
 * straight lines between the posts. So it is the same on both sides where the
 * spacing changes, and an even slope is exactly its own mean.
 */
function meanAlong(
  from: Float32Array,
  lines: Float64Array,
  half: Float64Array,
  low: Ends,
  high: Ends,
  rowStep: number,
  step: number,
): Float32Array {
  const side = lines.length;
  const out = new Float32Array(from.length);
  const sum = new Float64Array(side);
  const gap = lines.map((at, i) => (lines[i + 1] ?? at) - at);
  for (let row = 0; row < side; row += 1) {
    const start = row * rowStep;
    for (let i = 1; i < side; i += 1) {
      const at = start + i * step;
      sum[i] = sum[i - 1]! + (gap[i - 1]! * (from[at - step]! + from[at]!)) / 2;
    }
    for (let i = 0; i < side; i += 1) {
      const width = half[i]! * 2;
      const at = start + i * step;
      if (width <= 0) {
        out[at] = from[at]!;
        continue;
      }
      const a = high.post[i]!;
      const b = low.post[i]!;
      const s = high.part[i]!;
      const t = low.part[i]!;
      const a0 = from[start + a * step]!;
      const b0 = from[start + b * step]!;
      const upTo =
        sum[a]! +
        gap[a]! * s * (a0 + (s * (from[start + (a + 1) * step]! - a0)) / 2);
      const before =
        sum[b]! +
        gap[b]! * t * (b0 + (t * (from[start + (b + 1) * step]! - b0)) / 2);
      out[at] = (upTo - before) / width;
    }
  }
  return out;
}
