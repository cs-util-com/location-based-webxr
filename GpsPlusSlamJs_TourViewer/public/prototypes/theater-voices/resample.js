// Reads a sound between its samples, and faster or slower than it was
// recorded, without the false tones that skipping samples makes.

/** Neighbours used on each side at normal speed. */
const REACH = 10;
/** Places between two samples that are told apart. */
const PLACES = 1024;

/**
 * @param {Float32Array | Float64Array} x
 * @param {number} speed how many samples of `x` one step outside covers
 * @returns {(at: number) => number} the sound at a place in `x`; 0 outside it
 */
export function createReader(x, speed = 1) {
  const pass = Math.min(1, 1 / speed);
  const reach = Math.ceil(REACH / pass);
  const width = 2 * reach;
  const table = new Float32Array((PLACES + 1) * width);
  for (let p = 0; p <= PLACES; p++) {
    let sum = 0;
    for (let i = 0; i < width; i++) {
      const d = i - reach + 1 - p / PLACES;
      const angle = Math.PI * pass * d;
      const sinc = Math.abs(angle) < 1e-9 ? 1 : Math.sin(angle) / angle;
      const w = Math.abs(d) >= reach ? 0 : 0.5 + 0.5 * Math.cos((Math.PI * d) / reach);
      table[p * width + i] = sinc * w;
      sum += sinc * w;
    }
    for (let i = 0; i < width; i++) table[p * width + i] /= sum;
  }
  const last = x.length - 1;
  return (at) => {
    const base = Math.floor(at);
    const row = Math.round((at - base) * PLACES) * width;
    const first = base - reach + 1;
    const from = Math.max(0, -first);
    const to = Math.min(width, last - first + 1);
    let sum = 0;
    for (let i = from; i < to; i++) sum += x[first + i] * table[row + i];
    return sum;
  };
}
