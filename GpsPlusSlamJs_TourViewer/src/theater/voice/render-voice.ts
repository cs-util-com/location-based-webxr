/**
 * From a recording to a character's voice: `calmed` and `findPitch` once for
 * each recording, `renderVoice` once for each change. None of them writes to
 * the recording.
 *
 * Sidecar: `render-voice.ts.md`.
 */

import { level, roughen, tremble } from "./finish";
import type { VoicePitch } from "./pitch";
import { stretchVoice, type GoOn } from "./stretch";
import type { VoiceSettings } from "./voice-settings";

/** Beyond any sound; a broken file may hold more. */
const LOUDEST_IN = 4;
const RUMBLE_HZ = 20;
/** Nothing is left of so little, and numbers near 0 are slow. */
const NOTHING = 1e-9;

/** A copy of the recording with sane values and without rumble or a constant
 *  part. */
export function calmed(samples: Float32Array, rate: number): Float32Array {
  const calm = new Float32Array(samples.length);
  const keep = Math.exp((-2 * Math.PI * RUMBLE_HZ) / rate);
  let before: number | null = null;
  let out = 0;
  for (let n = 0; n < calm.length; n++) {
    const value = samples[n]!;
    const now = Number.isFinite(value)
      ? Math.max(-LOUDEST_IN, Math.min(LOUDEST_IN, value))
      : 0;
    out = keep * (out + now - (before ?? now));
    before = now;
    if (Math.abs(out) < NOTHING) out = 0;
    calm[n] = out;
  }
  return calm;
}

/**
 * The voice changed, exactly as long as the recording, every sound at its
 * moment, no sample beyond 0.9. `calm` comes from `calmed`, `pitch` from
 * `findPitch` of it. `null` when `goOn` said no.
 */
export async function renderVoice(
  calm: Float32Array,
  rate: number,
  pitch: VoicePitch,
  settings: VoiceSettings,
  goOn?: GoOn,
): Promise<Float32Array | null> {
  const out = await stretchVoice(calm, rate, settings, pitch.hz, goOn);
  if (out === null) return null;
  const factor = 2 ** (settings.pitch / 12);
  if (settings.rough > 0) {
    roughen(out, rate, pitch.stretches, factor, settings.rough);
  }
  if (settings.tremble > 0) tremble(out, rate, settings.tremble);
  level(out, rate);
  return out;
}
