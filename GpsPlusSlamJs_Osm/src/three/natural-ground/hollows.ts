/**
 * Where water gathers: how far each post of the ground's grid lies under its
 * surroundings. Grass is lush in a hollow and dry on a crest.
 *
 * @see hollows.ts.md
 */

/** A square grid of heights as the ground is drawn from it. */
export interface HollowGrid {
  readonly side: number;
  /** The distance of each grid line from the middle, ascending, metres. */
  readonly lines: ArrayLike<number>;
  /** Row by row. Which side is first does not matter. */
  readonly heights: ArrayLike<number>;
}

/** The surroundings are the ground this far away on four sides, metres. */
const REACH_M = 48;
/** So much lower than they are on average is a full hollow, metres. */
const FULL_M = 3;
/** Posts to either side at most: a fine grid needs no more to see 48 m. */
const MOST_POSTS = 6;

/** -127 a crest, 0 level, 127 a hollow; one byte a post, in the grid's order. */
export function groundHollows({ side, lines, heights }: HollowGrid): Int8Array {
  const out = new Int8Array(side * side);
  // Per line: how many posts away the surroundings are, and their distance.
  const steps = Array.from({ length: side }, (_, i) => {
    const gap = (lines[i + 1] ?? lines[i]!) - lines[i]! || REACH_M;
    const posts = Math.max(1, Math.min(MOST_POSTS, Math.round(REACH_M / gap)));
    return { posts, fits: i >= posts && i + posts < side };
  });
  const away = (i: number, k: number) => Math.abs(lines[i + k]! - lines[i]!);
  for (let r = 0; r < side; r++) {
    const down = steps[r]!;
    if (!down.fits) continue;
    for (let c = 0; c < side; c++) {
      const across = steps[c]!;
      if (!across.fits) continue;
      const i = r * side + c;
      const here = heights[i]!;
      // Each axis by itself, scaled as if its posts stood at the reach.
      const ew =
        ((heights[i - across.posts]! + heights[i + across.posts]!) / 2 - here) *
        (REACH_M / away(c, across.posts)) ** 2;
      const ns =
        ((heights[i - down.posts * side]! + heights[i + down.posts * side]!) /
          2 -
          here) *
        (REACH_M / away(r, down.posts)) ** 2;
      const share = (ew + ns) / 2 / FULL_M;
      out[i] = Math.round(127 * Math.max(-1, Math.min(1, share)));
    }
  }
  return out;
}
