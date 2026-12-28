/**
 * What cuts a walk into pieces (`walk-windows.ts`), and the values every app
 * uses. The length of a piece is measured; every other value is PROVISIONAL.
 *
 * @see walk-window-settings.ts.md
 */

/** The settings `planWindows` reads. */
export interface WalkWindowSettings {
  /** Speed above which two consecutive captures are a tracking jump, not
   *  a walk (m/s). Swept 2 / 3 / 5. A walk is about 1.4 m/s; lower
   *  would split brisk walks, higher would let a relocalisation through. */
  readonly jumpSpeedMPerS: number;
  /** Every n-th capture is held out for evaluation, never trained on.
   *  Swept 4 / 8 / 16: fewer hold-outs starve the score, more starve the
   *  training. */
  readonly holdoutEvery: number;
  /** Below this many hold-outs a window borrows its neighbours'.
   *  Swept 3 / 5 / 8. */
  readonly minHoldouts: number;
  /** A window's length along the walk (m): {@link PIECE_M}. */
  readonly windowM: number;
  /** Fewest training captures a window keeps (a shorter one is merged
   *  into its neighbour). */
  readonly minFrames: number;
  /** Most training captures a window trains on: of more, this many spread
   *  evenly. A window is never cut for the number of its photos. */
  readonly maxFrames: number;
  /** How far, as a fraction of `windowM`, a window also trains on its
   *  neighbours' captures: {@link PIECE_REACH_M}. */
  readonly overlapFraction: number;
}

/**
 * How much of the walk one training covers (m), on any device: THE length of
 * a piece, and the only place it is written. One training over up to 90 m
 * showed photos it never saw 0.55 dB better than its parts of 30 m, with a
 * third of the steps in all and fewer holes. A whole walk of about 370 m scored
 * higher still, but looked softer than its parts of 90 m: all its photos share
 * the same memory, so each is trained smaller, and its splats are spread thinner.
 */
export const PIECE_M = 90;

/** How far a piece also trains on its neighbours' photos (m), so that no seam
 *  shows. A length on the ground: it does not grow with the piece. */
export const PIECE_REACH_M = 7.5;

/** The values every app cuts a walk with. */
export const WALK_WINDOW_DEFAULTS: WalkWindowSettings = Object.freeze({
  jumpSpeedMPerS: 3,
  holdoutEvery: 8,
  minHoldouts: 5,
  windowM: PIECE_M,
  minFrames: 20,
  maxFrames: 300,
  overlapFraction: PIECE_REACH_M / PIECE_M,
});
