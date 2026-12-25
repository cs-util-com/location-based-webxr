/**
 * How the movement of a character is corrected: the settings, and what is
 * read from a file.
 *
 * Sidecar: `movement-settings.ts.md`.
 */

import {
  isFiniteNumber,
  isJsonObject,
} from "gps-plus-slam-app-framework/utils/json-guards";

export interface MovementSettings {
  /** What the phone was held tilted by all the time is taken out. */
  readonly upright: boolean;
  /** 0 as it was acted, to 1. */
  readonly smooth: number;
}

/** That of a character nobody has changed. */
export const USUAL_MOVEMENT: MovementSettings = { upright: true, smooth: 0 };

export const movesAlike = (a: MovementSettings, b: MovementSettings): boolean =>
  a.upright === b.upright && a.smooth === b.smooth;

/**
 * The settings in a stored value, the usual ones where it has none. Never
 * throws: a part that is broken or beyond its range is left out, and `leftOut`
 * hears its name ("movement": nothing of it could be read).
 */
export function movementSettingsIn(
  value: unknown,
  leftOut: (what: string) => void,
): MovementSettings {
  if (value === undefined) return USUAL_MOVEMENT;
  if (!isJsonObject(value)) {
    leftOut("movement");
    return USUAL_MOVEMENT;
  }
  let { upright, smooth } = USUAL_MOVEMENT;
  if (typeof value["upright"] === "boolean") upright = value["upright"];
  else if (value["upright"] !== undefined) leftOut("upright");
  const stored = value["smooth"];
  if (isFiniteNumber(stored) && stored >= 0 && stored <= 1) smooth = stored;
  else if (stored !== undefined) leftOut("smooth");
  return { upright, smooth };
}
