/**
 * What follows the change of pitch and size, all in place: roughness, a
 * trembling loudness, the common loudness and a limiter.
 *
 * Sidecar: `finish.ts.md`.
 */

/** Every changed voice is brought to this loudness, LUFS. */
export const LOUDNESS = -18;
/** The largest sample a changed voice may have. */
export const CEILING = 0.9;
/** More than this is never added, or a silent room would roar, dB. */
const MOST_GAIN_DB = 30;
/** The limiter turns down this long before a peak, and up again as slowly. */
const LIMIT_S = 0.004;
/** The ear hears a flutter near this rate as rough; faster is a tone. */
const ROUGH_HZ = 70;
const DEEPEST = 0.85;
/** The flutter begins and ends softly. */
const ROUGH_FADE_S = 0.02;
const TREMBLE_HZ = 5.2;
const TREMBLE_DEEPEST = 0.3;

/** 0 at the start of a turn, 1 at its middle, 0 at its end. */
const swell = (turns: number): number =>
  0.5 - 0.5 * Math.cos(2 * Math.PI * turns);

/** Makes the voiced stretches flutter at a whole fraction of their pitch,
 *  which is `factor` times the one the marks have; `amount` is 0 to 1. */
export function roughen(
  x: Float32Array,
  rate: number,
  stretches: readonly Float64Array[],
  factor: number,
  amount: number,
): void {
  for (const marks of stretches) {
    const first = marks[0]!;
    const last = marks.at(-1)!;
    const usualHz = (rate * factor * (marks.length - 1)) / (last - first);
    const every = Math.max(2, Math.round(usualHz / ROUGH_HZ));
    const fade = Math.min(ROUGH_FADE_S * rate, (last - first) / 3);
    let turns = 0;
    let k = 1;
    const beyond = Math.min(last, x.length);
    for (let n = Math.max(0, Math.ceil(first)); n < beyond; n++) {
      while (n >= marks[k]!) k += 1;
      turns += factor / every / (marks[k]! - marks[k - 1]!);
      const fades = Math.min(1, (n - first) / fade, (last - n) / fade);
      x[n]! *= 1 - amount * DEEPEST * fades * swell(turns);
    }
  }
}

/** An unsteady loudness, as an old voice has it; `amount` is 0 to 1. */
export function tremble(x: Float32Array, rate: number, amount: number): void {
  for (let n = 0; n < x.length; n++) {
    x[n]! *= 1 - TREMBLE_DEEPEST * amount * swell((TREMBLE_HZ * n) / rate);
  }
}

type Biquad = readonly [
  b0: number,
  b1: number,
  b2: number,
  a1: number,
  a2: number,
];

function filterBy([b0, b1, b2, a1, a2]: Biquad): (x: number) => number {
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  return (x) => {
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    [x2, x1, y2, y1] = [x1, x, y1, y];
    return y;
  };
}

/** The two filters of ITU-R BS.1770, for any rate: the head raises high
 *  tones, the ear leaves out the lowest. */
function headShelf(rate: number): Biquad {
  const k = Math.tan((Math.PI * Math.min(1681.97, 0.45 * rate)) / rate);
  const vh = 10 ** (3.99984 / 20);
  const vb = vh ** 0.499667;
  const q = 0.707175;
  const a0 = 1 + k / q + k * k;
  return [
    (vh + (vb * k) / q + k * k) / a0,
    (2 * (k * k - vh)) / a0,
    (vh - (vb * k) / q + k * k) / a0,
    (2 * (k * k - 1)) / a0,
    (1 - k / q + k * k) / a0,
  ];
}
function lowCut(rate: number): Biquad {
  const k = Math.tan((Math.PI * 38.1355) / rate);
  const q = 0.500327;
  const a0 = 1 + k / q + k * k;
  return [
    1 / a0,
    -2 / a0,
    1 / a0,
    (2 * (k * k - 1)) / a0,
    (1 - k / q + k * k) / a0,
  ];
}

const mean = (list: readonly number[]): number =>
  list.reduce((a, b) => a + b, 0) / list.length;
const lufsOf = (power: number): number => -0.691 + 10 * Math.log10(power);

/** Steps in one block of the measurement, 0.1 s each. */
const STEPS = 4;

/** The mean power of every block of 0.4 s, one each 0.1 s, as the ear weighs
 *  it; of all of a shorter sound. */
function blockPowers(x: Float32Array, rate: number): number[] {
  const step = Math.max(1, Math.round(0.1 * rate));
  const shelf = filterBy(headShelf(rate));
  const cut = filterBy(lowCut(rate));
  const sums: number[] = [];
  let sum = 0;
  for (let n = 0; n < x.length; n++) {
    sum += cut(shelf(x[n]!)) ** 2;
    if ((n + 1) % step !== 0) continue;
    sums.push(sum);
    sum = 0;
  }
  if (sums.length < STEPS) {
    const all = sums.reduce((a, b) => a + b, sum);
    return x.length === 0 ? [] : [all / x.length];
  }
  return sums
    .slice(STEPS - 1)
    .map((_, i) => mean(sums.slice(i, i + STEPS)) / step);
}

/** Loudness as the ear weighs it and without the pauses (ITU-R BS.1770),
 *  LUFS; `-Infinity` for silence. */
export function loudnessOf(x: Float32Array, rate: number): number {
  const heard = blockPowers(x, rate).filter((p) => lufsOf(p) > -70);
  if (heard.length === 0) return -Infinity;
  const gate = lufsOf(mean(heard)) - 10;
  return lufsOf(mean(heard.filter((p) => lufsOf(p) > gate)));
}

/** The least of the last `width` values, one value in and one out. */
function leastOfLast(width: number): (value: number) => number {
  // The candidates, rising in value and in age; `head` and `tail` only grow.
  const values = new Float64Array(width + 1);
  const ages = new Float64Array(width + 1);
  let [head, tail, now] = [0, 0, 0];
  return (value) => {
    while (tail > head && values[(tail - 1) % values.length]! >= value) {
      tail -= 1;
    }
    values[tail % values.length] = value;
    ages[tail % values.length] = now;
    tail += 1;
    if (ages[head % values.length]! <= now - width) head += 1;
    now += 1;
    return values[head % values.length]!;
  };
}

/** Turns down, ahead of time and softly, wherever `x` would pass the ceiling.
 *  Gives whether it had to. */
function limit(x: Float32Array, rate: number): boolean {
  if (!x.some((v) => Math.abs(v) > CEILING)) return false;
  // The least gain within reach, then its mean over the same reach: at every
  // sample all the gains averaged are low enough for it.
  const reach = Math.max(1, Math.round(LIMIT_S * rate));
  const width = 2 * reach + 1;
  const least = leastOfLast(width);
  const gains = new Float64Array(width).fill(1);
  let sum = width;
  for (let n = 0; n < x.length + 2 * reach; n++) {
    const size = Math.abs(x[n] ?? 0);
    const gain = least(size > CEILING ? CEILING / size : 1);
    sum += gain - gains[n % width]!;
    gains[n % width] = gain;
    const at = n - 2 * reach;
    if (at < 0) continue;
    const loud = x[at]! * Math.min(1, sum / width);
    x[at] = Math.max(-CEILING, Math.min(CEILING, loud));
  }
  return true;
}

/** Brings `x` to the common loudness, no sample beyond the ceiling. Silence
 *  stays silent. */
export function level(x: Float32Array, rate: number): void {
  // Twice, because the limiter takes some loudness away again.
  for (let i = 0; i < 2; i++) {
    const loud = loudnessOf(x, rate);
    if (loud === -Infinity) break;
    const gain = 10 ** (Math.min(MOST_GAIN_DB, LOUDNESS - loud) / 20);
    for (let n = 0; n < x.length; n++) x[n]! *= gain;
    if (!limit(x, rate)) return;
  }
  limit(x, rate);
}
