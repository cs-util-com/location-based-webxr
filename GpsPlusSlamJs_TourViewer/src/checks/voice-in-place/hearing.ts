/**
 * How loud and how bright a voice is heard, from the distance, from the side
 * of its speaker on which the ears are, and from where they are turned.
 *
 * Sidecar: `hearing.ts.md`.
 */

import { MathUtils } from "three";
import { clamp01 } from "../../landing/clamp01";

/** A low-pass filter up here takes nothing away. */
export const OPEN_HZ = 20_000;
/** A voice cut lower than this is lost on a phone's own speaker. */
const FLOOR_HZ = 800;

/** What an angle does: nothing up to `fromDeg`, all of it from `toDeg` on. */
interface Turn {
  readonly fromDeg: number;
  readonly toDeg: number;
  /** All of it: this part of the loudness is left ... */
  readonly gain: number;
  /** ... and the tones below this. */
  readonly hz: number;
}

export interface SoundSetting {
  /** Closer than this it gets no louder, metres. */
  readonly nearestM: number;
  /** 1: half as loud at twice the distance, as in the open air. */
  readonly falloff: number;
  /** Closer than this the angles count less and less, metres. */
  readonly closeM: number;
  /** The ears go round to the back of the figure. */
  readonly behind: Turn;
  /** The ears turn away from the figure. */
  readonly away: Turn;
  /** How much the far ear loses when the voice is at one side, 0 to 1. */
  readonly side: number;
}

/** Chosen from the sweep in the sidecar; `a` is the baseline. */
export const SOUND_SETTINGS = {
  a: {
    nearestM: 1,
    falloff: 1,
    closeM: 0,
    behind: { fromDeg: 45, toDeg: 120, gain: 0.25, hz: OPEN_HZ },
    away: { fromDeg: 0, toDeg: 180, gain: 1, hz: OPEN_HZ },
    side: 0,
  },
  b: {
    nearestM: 0.5,
    falloff: 1,
    closeM: 0.5,
    behind: { fromDeg: 30, toDeg: 150, gain: 0.2, hz: 1500 },
    away: { fromDeg: 15, toDeg: 120, gain: 0.5, hz: 2000 },
    side: 0.6,
  },
  c: {
    nearestM: 0.5,
    falloff: 1.2,
    closeM: 0.5,
    behind: { fromDeg: 30, toDeg: 150, gain: 0.15, hz: 1000 },
    away: { fromDeg: 15, toDeg: 120, gain: 0.35, hz: 1200 },
    side: 0.8,
  },
} as const satisfies Record<string, SoundSetting>;

/** The one an address asks for with `?sound=`, else `b`. */
export function soundSettingOf(search: string): SoundSetting {
  const name = new URLSearchParams(search).get("sound") ?? "";
  return Object.hasOwn(SOUND_SETTINGS, name)
    ? SOUND_SETTINGS[name as keyof typeof SOUND_SETTINGS]
    : SOUND_SETTINGS.b;
}

export interface Spot {
  readonly distanceM: number;
  /** Between where the voice speaks to and the ears. */
  readonly offVoiceDeg: number;
  /** Between where the listener faces and the voice. */
  readonly turnedDeg: number;
}

/** 0 within the figure, where a centimetre changes the side; then 1. */
export const closeness = ({ closeM }: SoundSetting, distanceM: number) =>
  closeM > 0 ? clamp01(distanceM / closeM) : 1;

export function hearingOf(
  setting: SoundSetting,
  { distanceM, offVoiceDeg, turnedDeg }: Spot,
): { readonly gain: number; readonly cutoffHz: number } {
  const { nearestM, falloff } = setting;
  let gain = (nearestM / Math.max(nearestM, distanceM)) ** falloff;
  let octaves = 0;
  for (const [turn, deg] of [
    [setting.behind, offVoiceDeg],
    [setting.away, turnedDeg],
  ] as const) {
    const part =
      clamp01((deg - turn.fromDeg) / (turn.toDeg - turn.fromDeg)) *
      closeness(setting, distanceM);
    gain *= MathUtils.lerp(1, turn.gain, part);
    octaves += part * Math.log2(OPEN_HZ / turn.hz);
  }
  return { gain, cutoffHz: Math.max(FLOOR_HZ, OPEN_HZ / 2 ** octaves) };
}
