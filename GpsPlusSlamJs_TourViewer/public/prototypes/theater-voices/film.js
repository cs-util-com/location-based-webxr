// The film chipmunk's way: play the recording faster, which moves pitch and
// size together, then stretch it back to its old length. The stretching sets
// down overlapping pieces, each taken where it carries on best from the last.
import { createReader } from "./resample.js";

const PIECE_S = 0.03;
/** How far a piece may be taken from its proper time, in the sped-up sound. */
const SEEK_S = 0.009;
/** The coarse search looks at every this many samples. */
const COARSE = 4;

function stretch(sound, length, rate) {
  const half = Math.max(4, Math.round((PIECE_S * rate) / 2));
  const seek = Math.round(SEEK_S * rate);
  const speed = sound.length / length;
  const out = new Float32Array(length);
  // Silence around it, so that no piece needs to ask where the sound ends.
  const lead = 4 * half + 2 * seek + COARSE;
  const y = new Float32Array(sound.length + 2 * lead);
  y.set(sound, lead);
  let last = null;
  for (let start = -half; start < length; start += half) {
    const proper = lead + Math.round((start + half) * speed) - half;
    let from = proper;
    if (last !== null) {
      const wanted = last + half;
      const likeAt = (d, stride) => {
        let ab = 0;
        let bb = 0;
        for (let i = 0; i < 2 * half; i += stride) {
          const v = y[proper + d + i];
          ab += y[wanted + i] * v;
          bb += v * v;
        }
        return ab / Math.sqrt(bb + 1e-9);
      };
      let best = 1e-6;
      let shift = 0;
      for (let d = -seek; d <= seek; d += COARSE) {
        const like = likeAt(d, COARSE);
        if (like > best) [best, shift] = [like, d];
      }
      const middle = shift;
      best = 1e-6;
      for (let d = middle - COARSE + 1; d < middle + COARSE; d++) {
        const like = likeAt(d, 1);
        if (like > best) [best, shift] = [like, d];
      }
      from = proper + shift;
    }
    for (let i = Math.max(0, -start); i < 2 * half && start + i < length; i++) {
      out[start + i] += (0.5 - 0.5 * Math.cos((Math.PI * (i + 0.5)) / half)) * y[from + i];
    }
    last = from;
  }
  return out;
}

/** `x` with its pitch and its resonances both times `factor`, as long as before. */
export function speedAndStretch(x, rate, factor) {
  const read = createReader(x, factor);
  const fast = new Float32Array(Math.max(1, Math.round(x.length / factor)));
  for (let n = 0; n < fast.length; n++) fast[n] = read(n * factor);
  return stretch(fast, x.length, rate);
}
