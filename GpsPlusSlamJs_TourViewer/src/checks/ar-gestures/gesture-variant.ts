/**
 * What the address of `ar-gestures.html` sets: which gestures are compared,
 * the thresholds, and whether the scene is shown without AR.
 *
 * Sidecar: `gesture-variant.ts.md`.
 */
import {
  DEFAULT_GESTURE_PARAMS,
  type GestureParams,
} from "../../ar-edit/ar-gesture";

export interface GestureVariant {
  readonly params: GestureParams;
  /** Shown in the page, without AR. */
  readonly desk: boolean;
  /** What the address says and the page does not know, as written there. */
  readonly ignored: readonly string[];
}

export function parseVariant(search: string): GestureVariant {
  const query = new URLSearchParams(search);
  const ignored: string[] = [];
  const choice = <T extends string>(
    key: string,
    known: readonly T[],
    fallback: T,
  ): T => {
    const value = query.get(key);
    const found = known.find((k) => k === value);
    if (value !== null && found === undefined) ignored.push(`${key}=${value}`);
    return found ?? fallback;
  };
  /** A number over 0; past `most` the gesture could not be made at all. */
  const number = (key: string, fallback: number, most: number): number => {
    const text = query.get(key);
    if (text === null) return fallback;
    const value = Number(text);
    if (value > 0 && value <= most) return value;
    ignored.push(`${key}=${text}`);
    return fallback;
  };
  const d = DEFAULT_GESTURE_PARAMS;
  return {
    params: {
      ...d,
      pan: choice("pan", ["height", "move", "none"], d.pan),
      twist: choice("twist", ["half", "soft", "full"], d.twist),
      lock: {
        pinchShare: number("lockpinch", d.lock.pinchShare * 100, 100) / 100,
        twistDeg: number("locktwist", d.lock.twistDeg, 90),
        shiftPx: number("lockpan", d.lock.shiftPx, 200),
      },
      graceMs: number("grace", d.graceMs, 2000),
    },
    desk: choice("view", ["ar", "desk"], "ar") === "desk",
    ignored,
  };
}
