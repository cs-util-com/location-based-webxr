// What follows every method: roughness, trembling, equal loudness, a limiter.

/** All voices are brought to this loudness, LUFS. */
export const LOUDNESS = -18;
/** More than this is never added, or a silent room would roar, dB. */
const MOST_GAIN_DB = 30;
const CEILING = 0.9;
const LIMIT_S = 0.004;
/** The ear hears a flutter near this rate as rough; faster is a tone. */
const ROUGH_HZ = 70;
const DEEPEST = 0.85;
export const TREMBLE_HZ = 5.2;

/** Makes the voiced stretches flutter at a whole fraction of their pitch,
 *  which is `factor` times that of the recording. */
export function roughen(x, rate, stretches, factor, amount) {
  for (const { marks } of stretches) {
    const first = marks[0];
    const last = marks.at(-1);
    const usual = (rate * factor * (marks.length - 1)) / (last - first);
    const every = Math.max(2, Math.round(usual / ROUGH_HZ));
    const fade = Math.min(0.02 * rate, (last - first) / 3);
    let turn = 0;
    let k = 1;
    for (let n = Math.ceil(first); n < last; n++) {
      while (n >= marks[k]) k += 1;
      turn += factor / every / (marks[k] - marks[k - 1]);
      const w = Math.min(1, (n - first) / fade, (last - n) / fade);
      x[n] *= 1 - amount * DEEPEST * w * (0.5 - 0.5 * Math.cos(2 * Math.PI * turn));
    }
  }
}

/** An unsteady loudness, as an old voice has it. */
export function tremble(x, rate, amount) {
  for (let n = 0; n < x.length; n++) {
    x[n] *= 1 - 0.3 * amount * (0.5 - 0.5 * Math.cos((2 * Math.PI * TREMBLE_HZ * n) / rate));
  }
}

function filtered(x, [b0, b1, b2, a1, a2]) {
  const y = new Float64Array(x.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let n = 0; n < x.length; n++) {
    const now = b0 * x[n] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    y[n] = now;
    x2 = x1;
    x1 = x[n];
    y2 = y1;
    y1 = now;
  }
  return y;
}

/** Loudness as the ear weighs it and without the pauses (ITU-R BS.1770),
 *  LUFS; -Infinity for silence. */
export function loudnessOf(x, rate) {
  const shelf = () => {
    const k = Math.tan((Math.PI * Math.min(1681.97, 0.45 * rate)) / rate);
    const vh = 10 ** (3.99984 / 20);
    const vb = vh ** 0.499667;
    const q = 0.707175;
    const a0 = 1 + k / q + k * k;
    return [(vh + (vb * k) / q + k * k) / a0, (2 * (k * k - vh)) / a0, (vh - (vb * k) / q + k * k) / a0, (2 * (k * k - 1)) / a0, (1 - k / q + k * k) / a0];
  };
  const bottom = () => {
    const k = Math.tan((Math.PI * 38.1355) / rate);
    const q = 0.500327;
    const a0 = 1 + k / q + k * k;
    return [1 / a0, -2 / a0, 1 / a0, (2 * (k * k - 1)) / a0, (1 - k / q + k * k) / a0];
  };
  const y = filtered(filtered(x, shelf()), bottom());
  const block = Math.min(x.length, Math.round(0.4 * rate));
  const step = Math.max(1, Math.round(0.1 * rate));
  const sums = new Float64Array(y.length + 1);
  for (let n = 0; n < y.length; n++) sums[n + 1] = sums[n] + y[n] * y[n];
  let powers = [];
  for (let n = 0; n + block <= y.length && block > 0; n += step) powers.push((sums[n + block] - sums[n]) / block);
  const level = (list) => -0.691 + 10 * Math.log10(list.reduce((a, b) => a + b, 0) / list.length);
  powers = powers.filter((p) => level([p]) > -70);
  if (powers.length === 0) return -Infinity;
  const gate = level(powers) - 10;
  return level(powers.filter((p) => level([p]) > gate));
}

/** Turns down, ahead of time and softly, wherever `x` would pass the ceiling.
 *  @returns {boolean} whether it had to */
function limit(x, rate) {
  const reach = Math.max(1, Math.round(LIMIT_S * rate));
  const need = new Float32Array(x.length);
  let any = false;
  for (let n = 0; n < x.length; n++) {
    const size = Math.abs(x[n]);
    need[n] = size > CEILING ? CEILING / size : 1;
    any ||= size > CEILING;
  }
  if (!any) return false;
  // The least gain within reach, then its mean over the same reach: at every
  // sample all the gains averaged are low enough for it.
  const least = new Float32Array(x.length);
  const line = new Int32Array(x.length);
  let head = 0;
  let tail = 0;
  for (let n = 0; n < x.length + reach; n++) {
    if (n < x.length) {
      while (tail > head && need[line[tail - 1]] >= need[n]) tail -= 1;
      line[tail++] = n;
    }
    const at = n - reach;
    if (at < 0) continue;
    while (line[head] < at - reach) head += 1;
    least[at] = need[line[head]];
  }
  let sum = 0;
  let count = 0;
  for (let n = 0; n < x.length + reach; n++) {
    if (n < x.length) {
      sum += least[n];
      count += 1;
    }
    const gone = n - 2 * reach - 1;
    if (gone >= 0) {
      sum -= least[gone];
      count -= 1;
    }
    const at = n - reach;
    if (at >= 0) x[at] *= Math.min(1, sum / count);
  }
  for (let n = 0; n < x.length; n++) x[n] = Math.max(-CEILING, Math.min(CEILING, x[n]));
  return true;
}

/** Brings `x` to the common loudness, in place. */
export function level(x, rate) {
  // Twice, because the limiter takes some loudness away again.
  for (let i = 0; i < 2; i++) {
    const loud = loudnessOf(x, rate);
    if (loud === -Infinity) break;
    const gain = 10 ** (Math.min(MOST_GAIN_DB, LOUDNESS - loud) / 20);
    for (let n = 0; n < x.length; n++) x[n] *= gain;
    if (!limit(x, rate)) return;
  }
  limit(x, rate);
}
