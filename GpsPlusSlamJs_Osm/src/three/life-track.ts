/**
 * Where something on a path is at a second of the clock.
 *
 * THE CLOCK ALONE SAYS IT: nothing is stored from frame to frame, so nothing
 * drifts and two pages at the same second show the same.
 *
 * @see life-track.ts.md
 */

import { LIFE_PATH_FIELDS, type LifePath } from "../mesh/life-paths.js";
import { lifeRandom } from "../mesh/life-random.js";

/** From one stop to the next: when it leaves, and how long it takes. */
interface Leg {
  readonly from: number;
  readonly to: number;
  readonly leavesS: number;
  readonly takesS: number;
}

/** A path with its lengths, and a sphere round it. */
export interface LifeTrack {
  readonly path: LifePath;
  /** Metres from the start to each point. */
  readonly along: Float32Array;
  readonly lengthM: number;
  readonly middle: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
  };
  readonly radiusM: number;
  /** How long one run from end to end takes, seconds, the stops included. */
  readonly runS: number;
  readonly legs: readonly Leg[];
}

/** How long a traveller waits at a stop, seconds. */
const WAIT_S = 14;
/** How it gains and loses speed there, metres a second squared. */
const GAIN = 0.9;
/** So near to an end of the path a stop is left out, metres. */
const END_M = 5;

export function lifeTrack(path: LifePath): LifeTrack {
  const { points, speed } = path;
  const count = points.length / LIFE_PATH_FIELDS;
  const along = new Float32Array(count);
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < count; i += 1) {
    const o = i * LIFE_PATH_FIELDS;
    for (let k = 0; k < 3; k += 1) {
      low[k] = Math.min(low[k]!, points[o + k]!);
      high[k] = Math.max(high[k]!, points[o + k]!);
    }
    if (i === 0) continue;
    const before = o - LIFE_PATH_FIELDS;
    along[i] =
      along[i - 1]! +
      Math.hypot(
        points[o]! - points[before]!,
        points[o + 2]! - points[before + 2]!,
      );
  }
  const lengthM = along[count - 1]!;
  const [x, y, z] = low.map((from, k) => (from + high[k]!) / 2) as [
    number,
    number,
    number,
  ];
  const stops = path.stops.filter((s) => s > END_M && s < lengthM - END_M);
  const marks = [0, ...stops, lengthM];
  let clock = 0;
  // WITHOUT STOPS it passes its ends at full speed: nobody waits there.
  const slowsS = stops.length === 0 ? 0 : speed / GAIN;
  const legs = marks.slice(1).map((to, i): Leg => {
    const from = marks[i]!;
    const takesS = (to - from) / Math.max(speed, 0.01) + slowsS;
    const leavesS = clock;
    clock += takesS + (i < marks.length - 2 ? WAIT_S : 0);
    return { from, to, leavesS, takesS };
  });
  return {
    path,
    along,
    lengthM,
    middle: { x, y, z },
    radiusM: Math.hypot(high[0]! - x, high[1]! - y, high[2]! - z),
    runS: clock,
    legs,
  };
}

/** How far along something is that left the start `seconds` ago, metres. */
export function metresAfter(
  { legs, path, lengthM }: LifeTrack,
  seconds: number,
): number {
  const leg = legs.filter(({ leavesS }) => seconds >= leavesS).at(-1);
  if (leg === undefined) return 0;
  const { from, to, leavesS, takesS } = leg;
  const t = Math.min(seconds - leavesS, takesS);
  if (legs.length === 1) return Math.min(lengthM, t * path.speed);
  // Faster and faster, steadily, slower and slower.
  const rampS = Math.min(path.speed / GAIN, takesS / 2);
  const speed = (to - from) / (takesS - rampS);
  if (t < rampS) return from + (speed * t * t) / (2 * rampS);
  if (t > takesS - rampS) return to - (speed * (takesS - t) ** 2) / (2 * rampS);
  return from + speed * (t - rampS / 2);
}

/** A place on a path. */
export interface LifePose {
  x: number;
  y: number;
  z: number;
  /** Radians, 0 is north, clockwise. */
  heading: number;
  /** Nose up, radians. */
  pitch: number;
  /** Metres a direction keeps from the line, and its lanes. */
  side: number;
  lanes: number;
}

export const lifePose = (): LifePose => ({
  ...{ x: 0, y: 0, z: 0, heading: 0, pitch: 0, side: 0, lanes: 1 },
});

/** The place `metres` along; past an end it goes straight on. */
export function onTrack(
  { along, path: { points } }: LifeTrack,
  metres: number,
  out: LifePose,
): LifePose {
  let low = 0;
  let high = along.length - 1;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (along[middle]! <= metres) low = middle;
    else high = middle;
  }
  const a = low * LIFE_PATH_FIELDS;
  const b = high * LIFE_PATH_FIELDS;
  const step = along[high]! - along[low]! || 1;
  const t = (metres - along[low]!) / step;
  const at = (k: number): number =>
    points[a + k]! + (points[b + k]! - points[a + k]!) * t;
  [out.x, out.y, out.z] = [at(0), at(1), at(2)];
  out.heading = Math.atan2(
    points[b]! - points[a]!,
    points[a + 2]! - points[b + 2]!,
  );
  out.pitch = Math.atan2(points[b + 1]! - points[a + 1]!, step);
  const inside = Math.min(1, Math.max(0, t));
  out.side = points[a + 3]! + (points[b + 3]! - points[a + 3]!) * inside;
  out.lanes = points[a + 4]!;
  return out;
}

/** A place beside one of the path: `rightM` to its right. */
export function besideTrack(pose: LifePose, rightM: number): LifePose {
  pose.x += Math.cos(pose.heading) * rightM;
  pose.z += Math.sin(pose.heading) * rightM;
  return pose;
}

/** One of those on a path, at one second. */
export interface Traveller {
  /** Its own seed. */
  readonly seed: number;
  /** Metres along the path, and which way it goes. */
  readonly metres: number;
  readonly way: 1 | -1;
  /** Metres it has gone since the clock began: what its legs follow. */
  readonly goneM: number;
  /** Metres to the nearer end of the path: where it comes and goes. */
  readonly toEndM: number;
}

/**
 * All who are on a path at a second. `share` of the path's number are out, at
 * night fewer. Who `turns` goes back at the end of the path, for one that ends
 * somewhere; who does not is gone there, for a street that leaves the city.
 */
export function forTravellers(
  track: LifeTrack,
  seconds: number,
  { share = 1, turns }: { readonly share?: number; readonly turns: boolean },
  each: (traveller: Traveller) => void,
): void {
  const { path, lengthM, runS } = track;
  const wanted = (path.perKm * lengthM) / 1000;
  const all = Math.floor(wanted) + (lifeRandom(path.seed) < wanted % 1 ? 1 : 0);
  const ways = path.bothWays ? ([1, -1] as const) : ([1] as const);
  for (const direction of ways) {
    for (let i = 0; i < all; i += 1) {
      const seed = path.seed + i * 101 + (direction > 0 ? 0 : 50);
      // THE OTHERS STAY where they are when fewer are out.
      if (lifeRandom(seed, 1) >= share) continue;
      // Evenly spread with some disorder: nobody runs into the one ahead.
      const slot = (i + 0.5 + (lifeRandom(seed, 2) - 0.5) * 0.7) / all;
      const elapsed = seconds + slot * runS;
      const runs = Math.floor(elapsed / runS);
      const gone = metresAfter(track, elapsed - runs * runS);
      const isBack = turns
        ? (runs + (direction > 0 ? 0 : 1)) % 2 === 1
        : direction < 0;
      each({
        seed,
        metres: isBack ? lengthM - gone : gone,
        way: isBack ? -1 : 1,
        goneM: runs * lengthM + gone,
        toEndM: Math.min(gone, lengthM - gone),
      });
    }
  }
}
