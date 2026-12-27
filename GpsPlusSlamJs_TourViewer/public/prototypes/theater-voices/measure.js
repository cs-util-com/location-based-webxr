// What a changed voice really does, measured without the code that made it.
// Used by the tests and by `sweep.js`, never by the page.

/** The pitch around `centre`, Hz: the first strong peak of the sound's
 *  likeness to itself, looked for from half to about twice `expected`. */
export function pitchAround(x, rate, centre, expected) {
  const half = Math.round(0.04 * rate);
  const from = Math.floor(rate / (expected * 2.3));
  const to = Math.ceil(rate / (expected * 0.42));
  const like = new Float64Array(to + 2);
  for (let lag = from - 1; lag <= to + 1; lag++) {
    let ab = 0;
    let aa = 0;
    let bb = 0;
    const start = centre - half - (lag >> 1);
    for (let n = start; n < start + 2 * half; n += 3) {
      ab += x[n] * x[n + lag];
      aa += x[n] * x[n];
      bb += x[n + lag] * x[n + lag];
    }
    like[lag] = ab / Math.sqrt(aa * bb + 1e-20);
  }
  const best = Math.max(...like.subarray(from, to + 1));
  for (let lag = from; lag <= to; lag++) {
    if (like[lag] < 0.9 * best || like[lag] < like[lag - 1] || like[lag] < like[lag + 1]) continue;
    const [l, m, r] = [like[lag - 1], like[lag], like[lag + 1]];
    return rate / (lag + (0.5 * (l - r)) / (l - 2 * m + r || 1));
  }
  return NaN;
}

/** By how many semitones the resonances `curve` (dB over Hz) were moved in the
 *  sound around `centre`: each overtone's strength is read, and the curve is
 *  slid until it fits them best. */
export function resonanceShift(x, rate, centre, pitch, curve, expected) {
  const half = Math.round(0.05 * rate);
  const top = 4200 * 2 ** (expected / 12);
  const tones = [];
  for (let k = 1; k * pitch < Math.min(top, rate * 0.4); k++) {
    let re = 0;
    let im = 0;
    for (let n = -half; n < half; n++) {
      const w = x[centre + n] * (0.5 + 0.5 * Math.cos((Math.PI * n) / half));
      const at = (2 * Math.PI * k * pitch * n) / rate;
      re += w * Math.cos(at);
      im += w * Math.sin(at);
    }
    tones.push({ hz: k * pitch, db: 20 * Math.log10(Math.hypot(re, im) + 1e-12) });
  }
  const loudest = Math.max(...tones.map((t) => t.db));
  for (const t of tones) t.weight = Math.max(0.02, 1 - (loudest - t.db) / 45);
  const weights = tones.reduce((sum, t) => sum + t.weight, 0);
  let best = { misfit: Infinity, semitones: NaN };
  for (let semitones = -14; semitones <= 14; semitones += 0.1) {
    const factor = 2 ** (semitones / 12);
    const off = tones.map((t) => t.db - curve(t.hz / factor));
    const mean = off.reduce((sum, d, i) => sum + d * tones[i].weight, 0) / weights;
    const misfit = off.reduce((sum, d, i) => sum + tones[i].weight * (d - mean) ** 2, 0) / weights;
    if (misfit < best.misfit) best = { misfit, semitones };
  }
  return best.semitones;
}

/** When the sound that begins near `from` begins, in samples: the first 1 ms
 *  that is a third as loud as its loudest within `reach`. */
export function onsetNear(x, rate, from, length, reachS = 0.06) {
  const step = Math.round(rate / 1000);
  const loud = [];
  const start = Math.max(0, from - Math.round(reachS * rate));
  for (let n = start; n + step < Math.min(x.length, from + length); n += step >> 2) {
    let sum = 0;
    for (let i = 0; i < step; i++) sum += x[n + i] ** 2;
    loud.push(Math.sqrt(sum / step));
  }
  const limit = Math.max(...loud) / 3;
  return start + loud.findIndex((v) => v >= limit) * (step >> 2);
}

export function rms(x, from = 0, to = x.length) {
  let sum = 0;
  for (let n = from; n < to; n++) sum += x[n] ** 2;
  return Math.sqrt(sum / Math.max(1, to - from));
}

/** The largest step between two samples, against the sound's loudness. */
export function largestStep(x) {
  let most = 0;
  for (let n = 1; n < x.length; n++) most = Math.max(most, Math.abs(x[n] - x[n - 1]));
  return most / rms(x);
}

export function peak(x) {
  let most = 0;
  for (const v of x) most = Math.max(most, Math.abs(v));
  return most;
}
