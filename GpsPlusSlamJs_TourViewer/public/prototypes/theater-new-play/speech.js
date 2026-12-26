// The made-up sentence that the figures move to, and its loudness. Nobody's
// voice: vowels and hisses made in code.
import { makeSpeech } from "../theater-voices/made-speech.js";

const RATE = 16000;
const STEP_S = 0.02;

/** The loudness of a sound, 0 to 1, one value for each `STEP_S`: up at once,
 *  down a little slower, as a jaw does. */
export function loudnessOf(samples, rate) {
  const step = Math.round(rate * STEP_S);
  const loud = [];
  for (let from = 0; from < samples.length; from += step) {
    const part = samples.subarray(from, from + step);
    loud.push(Math.sqrt(part.reduce((sum, s) => sum + s * s, 0) / part.length));
  }
  const top = Math.max(...loud, 1e-6);
  let last = 0;
  return loud.map((l) => (last = Math.max(Math.sqrt(l / top), last * 0.72)));
}

let made;
function sentence() {
  if (!made) {
    const { samples } = makeSpeech({ f0: 150, rate: RATE, fall: 0.2 });
    made = { samples, loud: loudnessOf(samples, RATE), seconds: samples.length / RATE };
  }
  return made;
}
export const sentenceSeconds = () => sentence().seconds;

/** How loud the sentence is `t` seconds after its start; it begins again
 *  until `seconds` are over. */
export function loudAt(t, seconds = sentenceSeconds()) {
  if (t < 0 || t >= seconds) return 0;
  const { loud, seconds: once } = sentence();
  return loud[Math.floor((t % once) / STEP_S)] ?? 0;
}

let audio;
let playing;
/** Lets the sentence be heard once. Call it from a tap, or it stays silent. */
export function hear() {
  audio ??= new AudioContext();
  void audio.resume();
  hush();
  const { samples } = sentence();
  const buffer = audio.createBuffer(1, samples.length, RATE);
  buffer.copyToChannel(samples, 0);
  playing = audio.createBufferSource();
  playing.buffer = buffer;
  playing.connect(audio.destination);
  playing.start();
}
export function hush() {
  playing?.stop();
  playing = undefined;
}
