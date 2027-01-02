/**
 * The lines and areas measured in a recording as a splat package carries them:
 * their type and the check of what a file holds.
 *
 * @see package-measurements.ts.md
 */

import type { RecordedMeasurements } from "gps-plus-slam-app-framework/state/recording-measurements";
import {
  isFiniteTuple,
  isJsonObject,
} from "gps-plus-slam-app-framework/utils/json-guards";

type Recorded = RecordedMeasurements<"webxr">["measurements"][number];
type Segment = Recorded["segments"][number];
/** Without the time, which nobody needs who looks at it. */
type Point = Omit<Recorded["points"][number], "capturedAt">;

/** One line or area, its places in the frame of the splat. */
export interface SplatMeasurement extends Omit<Recorded, "points"> {
  readonly points: readonly Point[];
}

/** More than anybody measures in one walk: each length is a picture of its own
 *  on the graphics card, and a file may claim any number. */
const MOST_POINTS = 2000;

const isText = (v: unknown): v is string => typeof v === "string";
const isFlag = (v: unknown): v is boolean => typeof v === "boolean";
const isSize = (v: unknown): v is number =>
  Number.isFinite(v) && Number(v) >= 0;

class Damaged extends Error {}
function check<T>(value: unknown, ok: (v: unknown) => v is T): T {
  if (!ok(value)) throw new Damaged();
  return value;
}
const listOf = <T>(
  value: unknown,
  one: (v: Record<string, unknown>) => T,
): T[] => check(value, Array.isArray).map((v) => one(check(v, isJsonObject)));
const isPlace = (v: unknown): v is Point["position"] => isFiniteTuple(v, 3);

const pointOf = (p: Record<string, unknown>): Point => ({
  id: check(p["id"], isText),
  position: check(p["position"], isPlace),
  errorM: check(p["errorM"], isSize),
  isWeak: check(p["isWeak"], isFlag),
});

function measurementOf(m: Record<string, unknown>): SplatMeasurement {
  const points = listOf(m["points"], pointOf);
  const ids = new Set(points.map((p) => p.id));
  const isEnd = (v: unknown): v is string => isText(v) && ids.has(v);
  const segmentOf = (s: Record<string, unknown>): Segment => ({
    fromId: check(s["fromId"], isEnd),
    toId: check(s["toId"], isEnd),
    lengthM: check(s["lengthM"], isSize),
    errorM: check(s["errorM"], isSize),
    ...(s["isUncertain"] === true ? { isUncertain: true } : {}),
  });
  const segments = listOf(m["segments"], segmentOf);
  // As many as an area has sides.
  if (segments.length > points.length) throw new Damaged();
  return {
    id: check(m["id"], isText),
    isClosed: check(m["isClosed"], isFlag),
    ...{ points, segments },
    ...(m["areaM2"] === undefined
      ? {}
      : { areaM2: check(m["areaM2"], isSize) }),
  };
}

/** The measurements in `value`, field by field; null for anything else. */
export function measurementsIn(
  value: unknown,
): readonly SplatMeasurement[] | null {
  try {
    const found = listOf(value, measurementOf);
    const points = found.reduce((sum, m) => sum + m.points.length, 0);
    return points > MOST_POINTS ? null : found;
  } catch (err) {
    if (err instanceof Damaged) return null;
    throw err;
  }
}
