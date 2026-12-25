/**
 * Reads a sound between its samples, and thinned out, without the false tones
 * that skipping samples makes.
 *
 * Sidecar: `read-between.ts.md`.
 */

/** Neighbours used on each side at normal speed. */
const REACH = 10;
/** Places between two samples that are told apart. */
const PLACES = 1024;

/** A row of weights for each place between two samples: a sinc under a Hann
 *  window. */
function weightsFor(pass: number, reach: number): Float32Array {
  const width = 2 * reach;
  const table = new Float32Array((PLACES + 1) * width);
  for (let p = 0; p <= PLACES; p++) {
    const row = table.subarray(p * width, (p + 1) * width);
    let sum = 0;
    for (let i = 0; i < width; i++) {
      const d = i - reach + 1 - p / PLACES;
      const angle = Math.PI * pass * d;
      const sinc = Math.abs(angle) < 1e-9 ? 1 : Math.sin(angle) / angle;
      const window =
        Math.abs(d) >= reach ? 0 : 0.5 + 0.5 * Math.cos((Math.PI * d) / reach);
      row[i] = sinc * window;
      sum += sinc * window;
    }
    for (let i = 0; i < width; i++) row[i]! /= sum;
  }
  return table;
}

/**
 * The sound at any place in `x`, 0 outside of it, for a reader that goes
 * `speed` samples of `x` a step: tones too high for that are taken out.
 */
export function readBetween(
  x: Float32Array,
  speed: number,
): (at: number) => number {
  const pass = Math.min(1, 1 / speed);
  const reach = Math.ceil(REACH / pass);
  const width = 2 * reach;
  const table = weightsFor(pass, reach);
  const last = x.length - 1;
  return (at) => {
    const base = Math.floor(at);
    const row = Math.round((at - base) * PLACES) * width;
    const first = base - reach + 1;
    const to = Math.min(width, last - first + 1);
    let sum = 0;
    for (let i = Math.max(0, -first); i < to; i++) {
      sum += x[first + i]! * table[row + i]!;
    }
    return sum;
  };
}
