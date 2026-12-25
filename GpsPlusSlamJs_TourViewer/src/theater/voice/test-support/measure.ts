/**
 * Test-only: what a changed voice really does, measured without the code that
 * made it.
 */

import type { Sound } from "../../mic-recorder";
import {
  factorOf,
  makeSpeech,
  vowelCurve,
  type MadeSpeech,
} from "./made-speech";

/** The pitch around `centre`, Hz: the first strong peak of the sound's
 *  likeness to itself, looked for from half to about twice `expected`. */
export function pitchAround(
  { samples: x, rate }: Sound,
  centre: number,
  expected: number,
): number {
  const half = Math.round(0.04 * rate);
  const from = Math.floor(rate / (expected * 2.3));
  const to = Math.ceil(rate / (expected * 0.42));
  const like = new Float64Array(to + 2);
  for (let lag = from - 1; lag <= to + 1; lag++) {
    let [ab, aa, bb] = [0, 0, 0];
    const start = centre - half - (lag >> 1);
    for (let n = start; n < start + 2 * half; n += 3) {
      ab += x[n]! * x[n + lag]!;
      aa += x[n]! ** 2;
      bb += x[n + lag]! ** 2;
    }
    like[lag] = ab / Math.sqrt(aa * bb + 1e-20);
  }
  const best = Math.max(...like.subarray(from, to + 1));
  for (let lag = from; lag <= to; lag++) {
    const [l, m, r] = [like[lag - 1]!, like[lag]!, like[lag + 1]!];
    if (m < 0.9 * best || m < l || m < r) continue;
    return rate / (lag + (0.5 * (l - r)) / (l - 2 * m + r || 1));
  }
  return NaN;
}

/** By how many semitones the resonances `curve` (dB over Hz) were moved in the
 *  sound around `centre`: each overtone's strength is read, and the curve is
 *  slid until it fits them best. */
function resonanceShift(
  { samples: x, rate }: Sound,
  centre: number,
  pitch: number,
  curve: (hz: number) => number,
  expected: number,
): number {
  const half = Math.round(0.05 * rate);
  const top = Math.min(4200 * factorOf(expected), rate * 0.4);
  const tones: { hz: number; db: number }[] = [];
  for (let hz = pitch; hz < top; hz += pitch) {
    let [re, im] = [0, 0];
    for (let n = -half; n < half; n++) {
      const w = x[centre + n]! * (0.5 + 0.5 * Math.cos((Math.PI * n) / half));
      const at = (2 * Math.PI * hz * n) / rate;
      re += w * Math.cos(at);
      im += w * Math.sin(at);
    }
    tones.push({ hz, db: 20 * Math.log10(Math.hypot(re, im) + 1e-12) });
  }
  const loudest = Math.max(...tones.map((t) => t.db));
  const weights = tones.map((t) => Math.max(0.02, 1 - (loudest - t.db) / 45));
  const all = weights.reduce((a, b) => a + b, 0);
  const meanOf = (values: number[]): number =>
    values.reduce((sum, v, i) => sum + v * weights[i]!, 0) / all;
  let best = { misfit: Infinity, semitones: NaN };
  for (let step = -140; step <= 140; step++) {
    const semitones = step / 10;
    const off = tones.map((t) => t.db - curve(t.hz / factorOf(semitones)));
    const mean = meanOf(off);
    const misfit = meanOf(off.map((d) => (d - mean) ** 2));
    if (misfit < best.misfit) best = { misfit, semitones };
  }
  return best.semitones;
}

/** When the sound that begins near `from` begins, in samples: the first 1 ms
 *  that is a third as loud as its loudest within `reachS`. */
function onsetNear(
  { samples: x, rate }: Sound,
  from: number,
  length: number,
  reachS = 0.06,
): number {
  const width = Math.round(rate / 1000);
  const step = width >> 2;
  const start = Math.max(0, from - Math.round(reachS * rate));
  const loud: number[] = [];
  for (let n = start; n + width < Math.min(x.length, from + length); n += step)
    loud.push(rms(x, n, n + width));
  const limit = Math.max(...loud) / 3;
  return start + loud.findIndex((v) => v >= limit) * step;
}

export function rms(x: Float32Array, from = 0, to = x.length): number {
  let sum = 0;
  for (let n = from; n < to; n++) sum += x[n]! ** 2;
  return Math.sqrt(sum / Math.max(1, to - from));
}

export function peak(x: Float32Array): number {
  return x.reduce((most, v) => Math.max(most, Math.abs(v)), 0);
}

const middleOf = ({ from, to }: { from: number; to: number }): number =>
  (from + to) >> 1;

/** The largest part by which a vowel misses `pitch` semitones above the one
 *  that was spoken. */
export function pitchOff(
  spoken: MadeSpeech,
  changed: Float32Array,
  pitch: number,
): number {
  const sound = { samples: changed, rate: spoken.rate };
  const off = spoken.vowels.flatMap(({ from, to, pitchAt }) =>
    [0.25, 0.5, 0.75].map((part) => {
      const centre = Math.round(from + part * (to - from));
      const wanted = pitchAt(centre) * factorOf(pitch);
      return Math.abs(pitchAround(sound, centre, wanted) / wanted - 1);
    }),
  );
  return Math.max(...off);
}

/** How far the start of a consonant moved, at most, milliseconds. */
export function onsetOffMs(spoken: MadeSpeech, changed: Float32Array): number {
  const { rate, consonants } = spoken;
  const off = consonants.map(({ from, to }) => {
    // Not up to its end: what follows it may be louder.
    const length = Math.round((to - from) * 0.7);
    const is = onsetNear({ samples: changed, rate }, from, length);
    return Math.abs(is - onsetNear(spoken, from, length));
  });
  return (1000 * Math.max(...off)) / rate;
}

/** The loudest pause, away from its edges, as a mean of its samples. */
export function loudestPause(
  { pauses, rate }: MadeSpeech,
  changed: Float32Array,
): number {
  const edge = Math.round(0.06 * rate);
  return Math.max(
    ...pauses.map(({ from, to }) => rms(changed, from + edge, to - edge)),
  );
}

/** By how many semitones the resonances of "a" and "e" miss `size`, in speech
 *  spoken at the steady pitch `hz` by now. */
export function sizeOff(
  spoken: MadeSpeech,
  changed: Float32Array,
  hz: number,
  size: number,
): number[] {
  const sound = { samples: changed, rate: spoken.rate };
  return spoken.vowels
    .filter(({ vowel }) => vowel !== "i")
    .map((part) => {
      const curve = vowelCurve(part.vowel, spoken.rate);
      const at = middleOf(part);
      return Math.abs(resonanceShift(sound, at, hz, curve, size) - size);
    });
}

/** What the ruler itself is off, on speech made with the wanted resonances. */
export function rulerOff(hz: number, size: number): number[] {
  const wanted = makeSpeech({ f0: hz, size });
  return sizeOff(wanted, wanted.samples, hz, size);
}
