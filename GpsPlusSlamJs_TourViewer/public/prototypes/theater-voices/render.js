// From a recording to a character's voice. `analyse` runs once a recording,
// `render` once a change; neither touches the recording.
import { changeVoice } from "./psola.js";
import { speedAndStretch } from "./film.js";
import { level, roughen, tremble, TREMBLE_HZ } from "./finish.js";
import { markPeriods, trackPitch } from "./pitch.js";
import { stretchVoice } from "./signalsmith.js";

export { LOUDNESS, loudnessOf } from "./finish.js";

/** The ways to change a voice; "none" only evens the loudness. */
export const METHODS = Object.freeze({
  own: "Our own: moves each period of the voice",
  stretch: "Signalsmith Stretch: works on the sound's tones",
  film: "The film chipmunk's way: faster, then stretched",
  finer: "Signalsmith Stretch, looking at the resonances more finely",
});

const LOUDEST_IN = 4;
/** How far a trembling voice's pitch goes up and down, semitones. */
const TREMBLE_PITCH = 0.7;
const factorOf = (semitones) => 2 ** (semitones / 12);

/** The recording with sane values, and the same without rumble or a constant
 *  part: those would beat in every cut-out. */
function cleaned(samples, rate) {
  const x = new Float32Array(samples.length);
  const calm = new Float32Array(samples.length);
  const keep = Math.exp((-2 * Math.PI * 20) / rate);
  let before = 0;
  let out = 0;
  for (let n = 0; n < x.length; n++) {
    x[n] = Number.isFinite(samples[n]) ? Math.max(-LOUDEST_IN, Math.min(LOUDEST_IN, samples[n])) : 0;
    if (n === 0) before = x[0];
    out = keep * (out + x[n] - before);
    before = x[n];
    if (Math.abs(out) < 1e-9) out = 0;
    calm[n] = out;
  }
  return { x, calm };
}

/** What a recording's changes are made from; it is never written to. */
export function analyse(samples, rate) {
  const { x, calm } = cleaned(samples, rate);
  const track = trackPitch(calm, rate);
  const stretches = markPeriods(track);
  const voiced = Array.from(track.f0)
    .filter((f) => f > 0)
    .sort((a, b) => a - b);
  return { x, calm, rate, stretches, voiceHz: voiced[voiced.length >> 1] ?? 0 };
}

/**
 * @param {"none" | "own" | "stretch" | "film" | "finer"} method
 * @param {{ pitch: number, size: number, rough: number, tremble: number }} voice
 *   `pitch` and `size` in semitones, where a size above 0 is a smaller throat;
 *   `rough` and `tremble` 0 to 1. The film's way has one control and takes
 *   the pitch for both.
 * @returns {Promise<Float32Array>} as long as the recording
 */
export async function render(method, { x, calm, rate, stretches, voiceHz }, voice) {
  const factor = factorOf(method === "none" ? 0 : voice.pitch);
  let out;
  if (x.length === 0 || method === "none") {
    out = x.slice();
  } else if (method === "own") {
    const wave = (n) => factorOf(TREMBLE_PITCH * voice.tremble * Math.sin((2 * Math.PI * TREMBLE_HZ * n) / rate));
    const pitchAt = voice.tremble > 0 ? (n) => factor * wave(n) : () => factor;
    const same = voice.pitch === 0 && voice.size === 0 && voice.tremble === 0;
    out = same ? x.slice() : changeVoice(x, calm, rate, stretches, pitchAt, factorOf(voice.size));
  } else if (method === "stretch" || method === "finer") {
    // Half the pitch keeps the resonances apart: on made speech they are then
    // 0.4 semitones off in the mean, 0.9 with the whole pitch.
    out = await stretchVoice(calm, rate, voice.pitch, voice.size, method === "finer" ? voiceHz / 2 : voiceHz);
  } else {
    out = speedAndStretch(calm, rate, factor);
  }
  if (method !== "none") {
    if (voice.rough > 0) roughen(out, rate, stretches, factor, voice.rough);
    if (voice.tremble > 0) tremble(out, rate, voice.tremble);
  }
  level(out, rate);
  return out;
}

/** Where the first word begins and the last one ends, with a little room
 *  around them, in samples; the whole sound when nothing stands out. */
export function speechSpan(samples, rate, room = 0.15) {
  const step = Math.max(1, Math.round(0.01 * rate));
  const loud = [];
  for (let n = 0; n < samples.length; n += step) {
    let sum = 0;
    const to = Math.min(samples.length, n + step);
    for (let i = n; i < to; i++) sum += samples[i] ** 2;
    loud.push(Math.sqrt(sum / (to - n)));
  }
  const limit = 0.05 * ([...loud].sort((a, b) => a - b)[Math.floor(0.98 * (loud.length - 1))] ?? 0);
  const heard = (v) => v > limit && v > 1e-4;
  const first = loud.findIndex(heard);
  if (first < 0) return { from: 0, to: samples.length };
  const last = loud.findLastIndex(heard);
  const around = Math.round(room * rate);
  return { from: Math.max(0, first * step - around), to: Math.min(samples.length, (last + 1) * step + around) };
}
