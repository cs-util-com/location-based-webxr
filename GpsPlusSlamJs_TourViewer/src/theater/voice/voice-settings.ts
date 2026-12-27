/**
 * How the voice of a character differs from the one that was recorded: the
 * settings, their ranges, the ready voices, and what is read from a file.
 *
 * Sidecar: `voice-settings.ts.md`.
 */

import {
  isFiniteNumber,
  isJsonObject,
} from "gps-plus-slam-app-framework/utils/json-guards";

export interface VoiceSettings {
  /** Semitones; above 0 is higher. */
  readonly pitch: number;
  /** Semitones on the resonances of the throat; above 0 is a smaller body. */
  readonly size: number;
  /** 0 to 1. */
  readonly rough: number;
  /** An unsteady loudness, 0 to 1. */
  readonly tremble: number;
  /** The person has chosen the size: it no longer goes along with the pitch. */
  readonly sizeTouched: boolean;
}

/** Two ways to change a voice, to be compared by ear (`stretch.ts`). */
export type VoiceWay = "A" | "B";
/** A voice as the workshop is asked for it. The way is none of the settings:
 *  no scene holds it. `B` unless given. */
export type WishedVoice = VoiceSettings & { readonly way?: VoiceWay };

type Amount = Exclude<keyof VoiceSettings, "sizeTouched">;

export const VOICE_RANGES: Readonly<
  Record<Amount, { readonly min: number; readonly max: number }>
> = {
  pitch: { min: -8, max: 12 },
  size: { min: -6, max: 7 },
  rough: { min: 0, max: 1 },
  tremble: { min: 0, max: 1 },
};
const AMOUNTS = ["pitch", "size", "rough", "tremble"] as const;

/** How far the size goes along with the pitch: a high voice from a grown
 *  throat sounds wrong. */
const ALONG = 0.5;

const voice = (
  pitch: number,
  size: number,
  rough = 0,
  tremble = 0,
): VoiceSettings => ({ pitch, size, rough, tremble, sizeTouched: false });

/** The voice as it was recorded. */
export const UNCHANGED = voice(0, 0);

interface ReadyVoice {
  readonly id: string;
  readonly name: string;
  readonly settings: VoiceSettings;
}

export const READY_VOICES: readonly ReadyVoice[] = [
  { id: "unchanged", name: "Unchanged", settings: UNCHANGED },
  { id: "high", name: "Small and high", settings: voice(6, 3) },
  { id: "tiny", name: "Tiny squeak", settings: voice(10, 5) },
  { id: "big", name: "Big and deep", settings: voice(-5, -4) },
  { id: "rough", name: "Rough", settings: voice(-2, -1.5, 0.65) },
  { id: "old", name: "Old", settings: voice(1, 0, 0.2, 0.7) },
];

const hasAmountsOf = (a: VoiceSettings, b: VoiceSettings): boolean =>
  AMOUNTS.every((key) => a[key] === b[key]);

export const soundsLike = (a: WishedVoice, b: WishedVoice): boolean =>
  hasAmountsOf(a, b) && (a.way ?? "B") === (b.way ?? "B");

/** In whatever way nothing would be changed. */
export const isUnchanged = (settings: VoiceSettings): boolean =>
  hasAmountsOf(settings, UNCHANGED);

/** The id of the ready voice that sounds like this, or `null`. */
export const readyVoiceOf = (settings: VoiceSettings): string | null =>
  READY_VOICES.find((r) => soundsLike(r.settings, settings))?.id ?? null;

/** `value` moved into the range; what is no number becomes `instead`. */
function within(key: Amount, value: number, instead: number): number {
  if (Number.isNaN(value)) return instead;
  const { min, max } = VOICE_RANGES[key];
  return Math.min(max, Math.max(min, value));
}

/** The size goes along by half, from where it is, until it was touched. */
export function withPitch(v: VoiceSettings, value: number): VoiceSettings {
  const pitch = within("pitch", value, v.pitch);
  const along = v.sizeTouched ? 0 : ALONG * (pitch - v.pitch);
  return { ...v, pitch, size: within("size", v.size + along, v.size) };
}

export const withSize = (v: VoiceSettings, value: number): VoiceSettings => ({
  ...v,
  size: within("size", value, v.size),
  sizeTouched: true,
});

export const withRough = (v: VoiceSettings, value: number): VoiceSettings => ({
  ...v,
  rough: within("rough", value, v.rough),
});

const isWithin = (key: Amount, value: unknown): value is number =>
  isFiniteNumber(value) &&
  value >= VOICE_RANGES[key].min &&
  value <= VOICE_RANGES[key].max;

/**
 * The settings in a stored value, unchanged where it has none. Never throws:
 * a part that is broken or beyond its range is left out, and `leftOut` hears
 * its name ("voice": nothing of it could be read).
 */
export function voiceSettingsIn(
  value: unknown,
  leftOut: (what: string) => void,
): VoiceSettings {
  if (value === undefined) return UNCHANGED;
  if (!isJsonObject(value)) {
    leftOut("voice");
    return UNCHANGED;
  }
  const amounts = { ...UNCHANGED };
  for (const key of AMOUNTS) {
    const stored = value[key];
    if (stored === undefined) continue;
    if (isWithin(key, stored)) amounts[key] = stored;
    else leftOut(key);
  }
  const { sizeTouched = false } = value;
  if (typeof sizeTouched === "boolean") return { ...amounts, sizeTouched };
  leftOut("sizeTouched");
  return amounts;
}
