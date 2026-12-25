// Our own way to change a voice, in one pass. Each voiced period is cut out
// around its mark and set down again: closer together or further apart moves
// the pitch, and reading a cut-out faster or slower moves the resonances of
// throat and mouth, the size. The clock stays that of the recording, so
// periods are used twice or left out. Hiss and pauses are taken over as they
// are, so consonants stay exactly where they were.
import { createReader } from "./resample.js";

const EDGE_S = 0.006;
/** Loudness is held to the recording's in windows this long. */
const LEVEL_S = 0.02;
const LEVEL_STEP_S = 0.0025;
const MOST_GAIN = 2;

/** Holds `out` between `a` and `b` to the loudness curve of `x`. */
function followLevel(out, x, a, b, rate) {
  const half = Math.round((LEVEL_S * rate) / 2);
  const step = Math.max(1, Math.round(LEVEL_STEP_S * rate));
  const length = b - a;
  const sums = [new Float64Array(length + 1), new Float64Array(length + 1)];
  for (let n = 0; n < length; n++) {
    sums[0][n + 1] = sums[0][n] + x[a + n] ** 2;
    sums[1][n + 1] = sums[1][n] + out[n] ** 2;
  }
  const gains = [];
  for (let n = 0; n < length + step; n += step) {
    const from = Math.max(0, Math.min(length, n) - half);
    const to = Math.min(length, n + half);
    const gain = Math.sqrt((sums[0][to] - sums[0][from] + 1e-12) / (sums[1][to] - sums[1][from] + 1e-12));
    gains.push(Math.min(MOST_GAIN, Math.max(1 / MOST_GAIN, gain)));
  }
  for (let n = 0; n < length; n++) {
    const at = n / step;
    const i = Math.floor(at);
    out[n] *= gains[i] + ((gains[i + 1] ?? gains[i]) - gains[i]) * (at - i);
  }
}

/**
 * @param {Float32Array} x the recording
 * @param {Float32Array} calm the same without rumble, for the cut-outs
 * @param {{ marks: Float64Array }[]} stretches from `markPeriods`
 * @param {(sample: number) => number} pitchAt the pitch factor over time
 * @param {number} size factor on the resonances: above 1 is a smaller throat
 * @returns {Float32Array} as long as `x`
 */
export function changeVoice(x, calm, rate, stretches, pitchAt, size) {
  const result = x.slice();
  const read = createReader(calm, size);
  for (const { marks } of stretches) {
    const start = marks[0];
    const end = marks.at(-1);
    const a = Math.ceil(start);
    const b = Math.floor(end) + 1;
    const out = new Float32Array(b - a);
    const periodAt = (i) => marks[Math.min(marks.length - 1, i + 1)] - marks[Math.min(marks.length - 2, i)];
    let k = 0;
    let t = start;
    let before = periodAt(0) / pitchAt(start);
    while (t <= end + before) {
      while (k < marks.length - 1 && marks[k + 1] - t < t - marks[k]) k += 1;
      // The period here, sliding from one mark's to the next one's.
      const seat = t < marks[k] && k > 0 ? k - 1 : k;
      const period = periodAt(seat);
      const after = period / pitchAt(t);
      // A cut-out never reaches its neighbours' middles, so any two overlap to
      // exactly one, and it never holds more than its own two periods.
      const longest = period / size;
      const left = Math.min(before, longest);
      const right = Math.min(after, longest);
      const mark = marks[k];
      const from = Math.max(a, Math.ceil(t - left));
      const to = Math.min(b - 1, Math.floor(t + right));
      for (let n = from; n <= to; n++) {
        const d = n - t;
        const w = 0.5 + 0.5 * Math.cos((Math.PI * d) / (d < 0 ? left : right));
        out[n - a] += w * read(mark + d * size);
      }
      t += after;
      before = after;
    }
    followLevel(out, calm, a, b, rate);
    const edge = Math.max(1, Math.min(EDGE_S * rate, (end - start) / 3));
    for (let n = 0; n < out.length; n++) {
      const w = Math.min(1, n / edge, (out.length - n) / edge);
      result[a + n] = x[a + n] + (out[n] - x[a + n]) * w;
    }
  }
  return result;
}
