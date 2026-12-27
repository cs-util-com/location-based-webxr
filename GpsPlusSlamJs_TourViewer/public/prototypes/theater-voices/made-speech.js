// Speech-like sound made in code: vowels as pulse trains through known
// resonances, hissing consonants, and pauses of digital silence. The tests
// measure on it, because everything about it is known exactly.

/** Resonances of a man's vowels, Hz, and their widths. */
export const VOWELS = Object.freeze({
  a: { at: [730, 1090, 2440, 3400], wide: [80, 90, 120, 180] },
  e: { at: [530, 1840, 2480, 3500], wide: [60, 90, 120, 180] },
  i: { at: [300, 2200, 2900, 3600], wide: [50, 90, 130, 180] },
});
/** The voice's own fall towards high tones: one pole at this frequency. */
const TILT_HZ = 500;

/** Two poles that make one resonance: y = a x + b y' + c y''. */
function resonance(at, wide, rate) {
  const c = -Math.exp((-2 * Math.PI * wide) / rate);
  const b = 2 * Math.exp((-Math.PI * wide) / rate) * Math.cos((2 * Math.PI * at) / rate);
  return { a: 1 - b - c, b, c };
}

/** How strongly a vowel lets a frequency through, dB, any constant apart. */
export function vowelCurve(vowel, rate) {
  const { at, wide } = VOWELS[vowel];
  const poles = at.map((f, i) => resonance(f, wide[i], rate));
  const tilt = Math.exp((-2 * Math.PI * TILT_HZ) / rate);
  return (hz) => {
    const w = (2 * Math.PI * hz) / rate;
    const size = (b, c) => Math.hypot(1 - b * Math.cos(w) - c * Math.cos(2 * w), b * Math.sin(w) + c * Math.sin(2 * w));
    let db = -20 * Math.log10(size(tilt, 0));
    for (const { a, b, c } of poles) db += 20 * Math.log10(a / size(b, c));
    return db;
  };
}

/** A repeatable stand-in for Math.random, -1 to 1. */
export function noise(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 31 - 1;
  };
}

/** What is said: hiss, vowel, pause, a short burst, vowel, pause, hiss, vowel. */
const PLAN = [
  { kind: "pause", s: 0.3 },
  { kind: "hiss", s: 0.13 },
  { kind: "vowel", s: 0.6, vowel: "a" },
  { kind: "pause", s: 0.25 },
  { kind: "burst", s: 0.012 },
  { kind: "pause", s: 0.03, short: true },
  { kind: "vowel", s: 0.6, vowel: "e" },
  { kind: "pause", s: 0.25 },
  { kind: "hiss", s: 0.1 },
  { kind: "vowel", s: 0.5, vowel: "i" },
  { kind: "pause", s: 0.35 },
];

/**
 * @param {{ f0?: number, rate?: number, fall?: number, seed?: number }} what
 *   `fall` is the part of its pitch that each vowel loses from start to end
 * @returns {{ samples: Float32Array, rate: number,
 *   parts: { kind: string, vowel?: string, from: number, to: number, pitchAt?: (sample: number) => number }[] }}
 *   `from` and `to` are samples
 */
export function makeSpeech({ f0 = 120, rate = 48000, fall = 0, seed = 7 } = {}) {
  const roll = noise(seed);
  const total = PLAN.reduce((sum, p) => sum + Math.round(p.s * rate), 0);
  const samples = new Float32Array(total);
  const parts = [];
  let from = 0;
  for (const { kind, s, vowel, short } of PLAN) {
    const length = Math.round(s * rate);
    const part = { kind: short ? "gap" : kind, from, to: from + length };
    if (kind === "vowel") {
      part.vowel = vowel;
      const start = from;
      part.pitchAt = (n) => f0 * (1 - (fall * (n - start)) / length);
      const { at, wide } = VOWELS[vowel];
      const poles = at.map((f, i) => ({ ...resonance(f, wide[i], rate), y1: 0, y2: 0 }));
      const tilt = Math.exp((-2 * Math.PI * TILT_HZ) / rate);
      const pulses = new Float64Array(length + 1);
      for (let t = 1; t < length - 1; t += rate / part.pitchAt(from + t)) {
        const n = Math.floor(t);
        pulses[n] += 1 - (t - n);
        pulses[n + 1] += t - n;
      }
      let source = 0;
      const ramp = 0.03 * rate;
      const made = new Float64Array(length);
      let peak = 0;
      for (let n = 0; n < length; n++) {
        source = pulses[n] + tilt * source;
        let y = source;
        for (const p of poles) {
          const out = p.a * y + p.b * p.y1 + p.c * p.y2;
          p.y2 = p.y1;
          p.y1 = out;
          y = out;
        }
        made[n] = y * Math.min(1, n / ramp, (length - n) / ramp);
        peak = Math.max(peak, Math.abs(made[n]));
      }
      for (let n = 0; n < length; n++) samples[from + n] = (0.5 * made[n]) / peak;
    } else if (kind !== "pause") {
      // Hiss: the difference of white noise, so that little is left below.
      const ramp = (kind === "burst" ? 0.001 : 0.01) * rate;
      let last = 0;
      for (let n = 0; n < length; n++) {
        const now = roll();
        samples[from + n] = 0.07 * (now - last) * Math.min(1, n / ramp, (length - n) / ramp);
        last = now;
      }
    }
    parts.push(part);
    from += length;
  }
  return { samples, rate, parts };
}
