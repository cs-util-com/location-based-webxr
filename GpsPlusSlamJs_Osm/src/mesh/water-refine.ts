/**
 * Makes the triangles of the water finer where something changes quickly: at
 * banks, in wakes, and nowhere longer than the wind patches allow.
 *
 * AN EDGE IS CUT BY WHAT IS KNOWN AT ITS TWO ENDS, never by its triangle: both
 * triangles beside it do the same, and no gap opens.
 *
 * @see water-refine.ts.md
 */

/**
 * The longest edge in open water, metres: wind is worked out at the corners.
 * Just over the diagonal of four squares of the height grid.
 */
const OPEN_EDGE_M = 35;
/**
 * The longest near a bank, just over the diagonal of one square of the grid,
 * and in a wake.
 */
const BANK_EDGE_M = 18;
const WAKE_EDGE_M = 5.5;
/** Nearer to a bank than this is near it, metres. */
const NEAR_BANK_M = 6;
/** Two corners this near a bank can have open water between them, metres. */
const AT_BANK_M = 2;
/** Narrower water shows no difference between bank and middle, metres. */
const LEAST_ACROSS_M = 1;
/** Times all is cut; each halves the edges, and squares are 100 m at most. */
const ROUNDS = 4;

/** One entry per corner, in lists that grow. */
export interface WaterCorners {
  /** East, up, minus north, three numbers each. */
  readonly positions: number[];
  /** Metres to the bank. */
  readonly shoreM: number[];
  /** A corner between two others, with everything but its bank. */
  readonly middle: (a: number, b: number) => number;
}

export interface RefineRules {
  readonly shoreAt: (x: number, y: number) => number;
  readonly isWake: (x: number, y: number) => boolean;
}

/** The new triangles. */
export function refineWater(
  corners: WaterCorners,
  indices: readonly number[],
  { shoreAt, isWake }: RefineRules,
): number[] {
  const { positions, shoreM } = corners;
  const wet = new Map<number, boolean>();
  const inWake = (i: number): boolean => {
    let known = wet.get(i);
    if (known === undefined) {
      known = isWake(positions[i * 3]!, -positions[i * 3 + 2]!);
      wet.set(i, known);
    }
    return known;
  };
  /** A wake is narrow: a long edge can cross one with both ends outside. */
  const isWakeBetween = (a: number, b: number): boolean =>
    isWake(
      (positions[a * 3]! + positions[b * 3]!) / 2,
      -(positions[a * 3 + 2]! + positions[b * 3 + 2]!) / 2,
    );
  /** Whether an edge is too long for where it lies. */
  const isTooLong = (a: number, b: number, length: number): boolean => {
    const isNear = Math.min(shoreM[a]!, shoreM[b]!) < NEAR_BANK_M;
    return (
      length > (isNear ? BANK_EDGE_M : OPEN_EDGE_M) ||
      (length > WAKE_EDGE_M && (inWake(a) || inWake(b) || isWakeBetween(a, b)))
    );
  };
  let middles = new Map<number, number>();
  /** The corner in the middle of an edge that is cut; -1 for one that is not. */
  const middleOf = (a: number, b: number): number => {
    const dx = positions[a * 3]! - positions[b * 3]!;
    const dz = positions[a * 3 + 2]! - positions[b * 3 + 2]!;
    const length = Math.sqrt(dx * dx + dz * dz);
    const isCut = isTooLong(a, b, length);
    // FROM BANK TO BANK, across a canal: all of it would seem to be bank.
    const isAcross =
      length > LEAST_ACROSS_M && Math.max(shoreM[a]!, shoreM[b]!) < AT_BANK_M;
    if (!isCut && !isAcross) return -1;
    // ONLY NOW THE LOOK-UP: nearly every edge is left whole.
    const key = a < b ? a * 2 ** 26 + b : b * 2 ** 26 + a;
    let middle = middles.get(key);
    if (middle === undefined) {
      middle = middleIn(a, b, isCut);
      middles.set(key, middle);
    }
    return middle;
  };
  /** A new corner between two; -1 where it tells no more than they do. */
  const middleIn = (a: number, b: number, isCut: boolean): number => {
    const x = (positions[a * 3]! + positions[b * 3]!) / 2;
    const y = -(positions[a * 3 + 2]! + positions[b * 3 + 2]!) / 2;
    const shore = shoreAt(x, y);
    if (!isCut && shore - (shoreM[a]! + shoreM[b]!) / 2 <= AT_BANK_M / 4) {
      return -1;
    }
    const middle = corners.middle(a, b);
    shoreM[middle] = shore;
    return middle;
  };
  const done: number[] = [];
  let left: readonly number[] = indices;
  for (let round = 0; round < ROUNDS && left.length > 0; round += 1) {
    middles = new Map();
    const next: number[] = [];
    for (let i = 0; i < left.length; i += 3) {
      const [a, b, c] = [left[i]!, left[i + 1]!, left[i + 2]!];
      const [ab, bc, ca] = [middleOf(a, b), middleOf(b, c), middleOf(c, a)];
      // A TRIANGLE LEFT WHOLE stays so: the answer hangs on its edges alone.
      if (ab < 0 && bc < 0 && ca < 0) done.push(a, b, c);
      else addCut(next, [a, b, c], [ab, bc, ca]);
    }
    left = next;
  }
  for (const corner of left) done.push(corner);
  return done;
}

type Three = readonly [number, number, number];

/** A triangle cut at the middles of one edge or more; -1 is one left whole. */
function addCut(out: number[], corners: Three, middles: Three): void {
  let [a, b, c] = corners;
  let [ab, bc, ca] = middles;
  const count = middles.filter((middle) => middle >= 0).length;
  if (count === 3) {
    out.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  } else {
    // Turned until the first edge is cut and, with two cuts, the last is not.
    while (ab < 0 || (count === 2 && ca >= 0)) {
      [a, b, c, ab, bc, ca] = [b, c, a, bc, ca, ab];
    }
    if (count === 1) out.push(a, ab, c, ab, b, c);
    else out.push(ab, b, bc, a, ab, bc, a, bc, c);
  }
}
