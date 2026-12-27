/**
 * Test-only: speech-like sound made in code, vowels as pulse trains through
 * known resonances, hissing consonants, and pauses of digital silence.
 * Everything about it is known exactly.
 */
import { mulberry32 } from "gps-plus-slam-app-framework/utils/mulberry32";

/** Resonances of a man's vowels, Hz, and their widths. */
const VOWELS = {
  a: { at: [730, 1090, 2440, 3400], wide: [80, 90, 120, 180] },
  e: { at: [530, 1840, 2480, 3500], wide: [60, 90, 120, 180] },
  i: { at: [300, 2200, 2900, 3600], wide: [50, 90, 130, 180] },
} as const;
export type Vowel = keyof typeof VOWELS;
/** The voice's own fall towards high tones: one pole at this frequency. */
const TILT_HZ = 500;

export const factorOf = (semitones: number): number => 2 ** (semitones / 12);

/** Two poles that make one resonance: y = a x + b y' + c y''. */
function resonance(at: number, wide: number, rate: number) {
  const c = -Math.exp((-2 * Math.PI * wide) / rate);
  const b =
    2 *
    Math.exp((-Math.PI * wide) / rate) *
    Math.cos((2 * Math.PI * at) / rate);
  return { a: 1 - b - c, b, c };
}

const polesOf = (vowel: Vowel, rate: number, size: number) =>
  VOWELS[vowel].at.map((f, i) =>
    resonance(f * factorOf(size), VOWELS[vowel].wide[i]!, rate),
  );
const tiltAt = (rate: number): number =>
  Math.exp((-2 * Math.PI * TILT_HZ) / rate);

/** How strongly a vowel lets a frequency through, dB, any constant apart. */
export function vowelCurve(vowel: Vowel, rate: number): (hz: number) => number {
  const poles = polesOf(vowel, rate, 0);
  const tilt = tiltAt(rate);
  return (hz) => {
    const w = (2 * Math.PI * hz) / rate;
    const dbOf = (b: number, c: number): number =>
      -20 *
      Math.log10(
        Math.hypot(
          1 - b * Math.cos(w) - c * Math.cos(2 * w),
          b * Math.sin(w) + c * Math.sin(2 * w),
        ),
      );
    return poles.reduce((db, { b, c }) => db + dbOf(b, c), dbOf(tilt, 0));
  };
}

const VOICE_LEVEL = 0.5;
const HISS_LEVEL = 0.07;

/** What is said: hiss, vowel, pause, a short burst, vowel, pause, hiss,
 *  vowel. */
const PLAN: readonly {
  readonly kind: "pause" | "gap" | "hiss" | "burst" | Vowel;
  readonly s: number;
}[] = [
  { kind: "pause", s: 0.3 },
  { kind: "hiss", s: 0.13 },
  { kind: "a", s: 0.6 },
  { kind: "pause", s: 0.25 },
  { kind: "burst", s: 0.012 },
  { kind: "gap", s: 0.03 },
  { kind: "e", s: 0.6 },
  { kind: "pause", s: 0.25 },
  { kind: "hiss", s: 0.1 },
  { kind: "i", s: 0.5 },
  { kind: "pause", s: 0.35 },
];

/** From sample `from` up to `to`. */
interface Span {
  readonly from: number;
  readonly to: number;
}
interface SpokenVowel extends Span {
  readonly vowel: Vowel;
  readonly pitchAt: (sample: number) => number;
}
export interface MadeSpeech {
  readonly samples: Float32Array;
  readonly rate: number;
  readonly vowels: readonly SpokenVowel[];
  /** Hisses and bursts. */
  readonly consonants: readonly Span[];
  readonly pauses: readonly Span[];
}

function sing(
  part: Float32Array,
  rate: number,
  vowel: Vowel,
  size: number,
  pitchAt: (n: number) => number,
): void {
  const { length } = part;
  const poles = polesOf(vowel, rate, size).map((p) => ({ ...p, y1: 0, y2: 0 }));
  const tilt = tiltAt(rate);
  const pulses = new Float64Array(length + 1);
  for (let t = 1; t < length - 1; t += rate / pitchAt(t)) {
    const n = Math.floor(t);
    pulses[n]! += 1 - (t - n);
    pulses[n + 1]! += t - n;
  }
  const ramp = 0.03 * rate;
  let source = 0;
  let peak = 0;
  for (let n = 0; n < length; n++) {
    source = pulses[n]! + tilt * source;
    let y = source;
    for (const p of poles) {
      y = p.a * y + p.b * p.y1 + p.c * p.y2;
      [p.y2, p.y1] = [p.y1, y];
    }
    part[n] = y * Math.min(1, n / ramp, (length - n) / ramp);
    peak = Math.max(peak, Math.abs(part[n]!));
  }
  for (let n = 0; n < length; n++) part[n]! *= VOICE_LEVEL / peak;
}

function hiss(
  part: Float32Array,
  rate: number,
  rampS: number,
  random: () => number,
): void {
  const ramp = rampS * rate;
  let last = 0;
  part.forEach((_, n) => {
    const now = 2 * random() - 1;
    // The difference of white noise, so that little is left below.
    part[n] =
      HISS_LEVEL *
      (now - last) *
      Math.min(1, n / ramp, (part.length - n) / ramp);
    last = now;
  });
}

/**
 * `fall` is the part of its pitch that each vowel loses from start to end;
 * `size` moves the resonances, semitones: what a perfect change of size would
 * give.
 */
export function makeSpeech({
  f0 = 120,
  rate = 48000,
  fall = 0,
  size = 0,
} = {}): MadeSpeech {
  const random = mulberry32(7);
  const lengths = PLAN.map(({ s }) => Math.round(s * rate));
  const samples = new Float32Array(lengths.reduce((a, b) => a + b, 0));
  const vowels: SpokenVowel[] = [];
  const consonants: Span[] = [];
  const pauses: Span[] = [];
  let from = 0;
  PLAN.forEach(({ kind }, i) => {
    const length = lengths[i]!;
    const span = { from, to: from + length };
    const part = samples.subarray(span.from, span.to);
    if (kind === "pause") {
      pauses.push(span);
    } else if (kind === "hiss" || kind === "burst") {
      hiss(part, rate, kind === "burst" ? 0.001 : 0.01, random);
      consonants.push(span);
    } else if (kind !== "gap") {
      const pitchAt = (n: number): number => f0 * (1 - (fall * n) / length);
      sing(part, rate, kind, size, pitchAt);
      const start = from;
      vowels.push({ ...span, vowel: kind, pitchAt: (n) => pitchAt(n - start) });
    }
    from = span.to;
  });
  return { samples, rate, vowels, consonants, pauses };
}
