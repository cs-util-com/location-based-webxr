/**
 * What a page's address sets of the fingers' gestures: which ones are
 * compared, and the thresholds. Read by the creator's page and by the page
 * that tries the gestures alone, so a link means the same on both.
 *
 * @see ar-gesture-address.ts.md
 */
import { DEFAULT_GESTURE_PARAMS, type GestureParams } from "./ar-gesture.js";

/** Reads one address, keeping what it did not know. */
export interface AddressReader {
  readonly choice: <T extends string>(
    key: string,
    known: readonly T[],
    fallback: T,
  ) => T;
  /** What the address says and nobody knows, as written there. */
  readonly ignored: readonly string[];
}

/** The gestures' numbers of `search`, and a reader for what else a page
 *  takes from it. */
export function gestureAddress(search: string): AddressReader & {
  readonly params: GestureParams;
} {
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
  const params: GestureParams = {
    ...d,
    pan: choice("pan", ["height", "move", "none"], d.pan),
    twist: choice("twist", ["half", "soft", "full"], d.twist),
    lock: {
      pinchShare: number("lockpinch", d.lock.pinchShare * 100, 100) / 100,
      twistDeg: number("locktwist", d.lock.twistDeg, 90),
      shiftPx: number("lockpan", d.lock.shiftPx, 200),
    },
    graceMs: number("grace", d.graceMs, 2000),
  };
  return { params, choice, ignored };
}
