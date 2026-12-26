// The made-up recording: three takes, one after the other, of a machine's
// voices, with the noise of a room, and the king leaking out of the
// loudspeaker into the jester's take. Where every speech really begins and
// ends is known, so what finds them can be measured.
import { noise } from "../theater-voices/made-speech.js";
import { decode } from "./adpcm.js";
import { LINES, WHOS } from "./play-text.js";
import { PARTS, RATE } from "./voices.js";

/** What follows the last word, seconds. */
const TAIL_S = 1.4;
/** From the loudspeaker into the microphone, seconds. */
const LEAK_LATE_S = 0.06;

/** Every spoken part: `{ who, line, text, from, to }`, seconds. */
export const TRUTH = Object.freeze(
  (() => {
    let part = 0;
    return LINES.flatMap(({ who, at, parts }, line) => {
      let t = at;
      const said = [];
      for (const text of parts) {
        const s = typeof text === "number" ? text : PARTS[part] / RATE;
        if (typeof text === "string") {
          said.push({ who, line, text, from: t, to: t + s });
          part += 1;
        }
        t += s;
      }
      return said;
    });
  })(),
);
export const LENGTH_S = Math.max(...TRUTH.map(({ to }) => to)) + TAIL_S;

/** A room: noise without its high tones, `rms` loud. */
function room(length, rms, seed) {
  const roll = noise(seed);
  const out = new Float32Array(length);
  let low = 0;
  let sum = 0;
  for (let n = 0; n < length; n++) {
    low += 0.18 * (roll() - low);
    out[n] = low;
    sum += low * low;
  }
  const k = rms / Math.sqrt(sum / length);
  return out.map((v) => v * k);
}

/**
 * @param {Uint8Array} bytes `voices.bin`
 * @param {{ noiseRms?: number, leak?: number, seed?: number }} how `leak` is
 *   the part of the king's voice that gets into the jester's take
 * @returns {Record<string, { samples: Float32Array, rate: number }>}
 */
export function makeTakes(bytes, { noiseRms = 0.004, leak = 0.1, seed = 5 } = {}) {
  const said = decode(bytes);
  const length = Math.round(LENGTH_S * RATE);
  const voices = Object.fromEntries(WHOS.map((who) => [who, new Float32Array(length)]));
  let from = 0;
  TRUTH.forEach((part, i) => {
    voices[part.who].set(said.subarray(from, from + PARTS[i]), Math.round(part.from * RATE));
    from += PARTS[i];
  });
  const takes = {};
  WHOS.forEach((who, i) => {
    const samples = room(length, noiseRms, seed + 31 * i);
    for (let n = 0; n < length; n++) samples[n] += voices[who][n];
    if (who === "jester") {
      const late = Math.round(LEAK_LATE_S * RATE);
      let dull = 0;
      for (let n = late; n < length; n++) {
        dull += 0.6 * (voices.king[n - late] - dull);
        samples[n] += leak * dull;
      }
    }
    takes[who] = { samples, rate: RATE };
  });
  return takes;
}
