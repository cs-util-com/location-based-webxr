// When a view is taken by itself, and where the next one is worth taking.
// Plain numbers in and out, so that `node --test` can check it.
import {
  angleDeg,
  cross,
  distance,
  dot,
  plus,
  size,
  sub,
  times,
  toDeg,
  toRad,
  unit,
} from '../measure-shared/vec.js';

/** All provisional until real hands have tried them. */
export const HOLD = {
  /** The first view of a point has nothing to compare with, so it takes longer. */
  firstMs: 1300,
  nextMs: 900,
  /** So still must the last moment be for the circle to start. */
  startDeg: 1,
  startM: 0.03,
  /** Further than this from the middle of the hold, the circle opens again. */
  leaveDeg: 1.6,
  leaveM: 0.05,
  /** After waiting this long the angles ease, by half after twice as long. */
  patienceMs: 3000,
  /** A new view must differ this much from every earlier one. */
  newDeg: 14,
  /** So far may the crosshair be from the spot of the earlier views. */
  onSpotDeg: 4,
};
/** One place of the arc to the next, and how many there are to each side. */
export const PLACE_DEG = 20;
export const PLACES_PER_SIDE = 3;
/** Until a second view tells how far away the spot is. */
const GUESS_M = 2;

/** The closing circle: gives how far it has closed, 1 means "take it now". */
export function createHold(limits = HOLD) {
  /** Since when a view could be taken, and since when the circle closes. */
  let waitsFromMs = null;
  let start = null;
  const reset = () => (waitsFromMs = start = null);
  return {
    reset,
    update({ ray, steadiness, isAllowed, holdMs }) {
      if (!ray || !isAllowed) {
        reset();
        return 0;
      }
      waitsFromMs ??= ray.timeMs;
      // A hand that cannot hold that still must not wait forever.
      const waitedMs = ray.timeMs - waitsFromMs - limits.patienceMs;
      const ease =
        1 + 0.5 * Math.min(1, Math.max(0, waitedMs / limits.patienceMs));
      if (start) {
        // Against the middle so far, as one trembling moment is no measure.
        const [ahead, at] = [unit(start.direction), start.origin];
        if (
          ray.epoch !== start.epoch ||
          angleDeg(ray.direction, ahead) > limits.leaveDeg * ease ||
          distance(ray.origin, times(at, 1 / start.count)) > limits.leaveM
        ) {
          start = null;
        } else {
          start.direction = plus(start.direction, ray.direction);
          start.origin = plus(start.origin, ray.origin);
          start.count++;
        }
      }
      const { turnDeg, moveM } = steadiness;
      const isStill =
        turnDeg !== null &&
        turnDeg < limits.startDeg * ease &&
        moveM < limits.startM;
      if (!start && !isStill) return 0;
      start ??= { ...ray, count: 1 };
      const part = Math.min(1, (ray.timeMs - start.timeMs) / holdMs);
      if (part === 1) reset();
      return part;
    },
  };
}

/**
 * Where a view passes an earlier one: the place on the earlier one, how many
 * degrees it passes beside, and the angle between the two. Null when that
 * place is not in front of both.
 */
export function passing(earlier, ray) {
  const [d, e] = [unit(earlier.direction), unit(ray.direction)];
  const normal = cross(d, e);
  const sine = size(normal);
  if (sine < 1e-4) return null;
  const between = sub(ray.origin, earlier.origin);
  const along = dot(cross(between, e), normal) / sine ** 2;
  const place = plus(earlier.origin, d, along);
  const to = sub(place, ray.origin);
  if (along < 0.2 || dot(to, e) < 0.2) return null;
  return {
    place,
    besideDeg: angleDeg(to, e),
    angleDeg: toDeg(Math.asin(sine)),
  };
}

/** Whether the crosshair is at the spot that the earlier views were aimed at. */
export function isOnSpot(ray, { rays, quality }, limits = HOLD) {
  if (quality.point && quality.state !== 'conflict') {
    const to = sub(quality.point, ray.origin);
    return angleDeg(to, ray.direction) <= limits.onSpotDeg;
  }
  // Views that disagree have no common spot yet: any of theirs will do.
  return rays.some((earlier) => {
    if (angleDeg(earlier.direction, ray.direction) < 1) {
      // Side by side they never pass: only the place itself can tell.
      const apart = sub(ray.origin, earlier.origin);
      return size(cross(apart, unit(earlier.direction))) < 0.1;
    }
    return passing(earlier, ray)?.besideDeg <= limits.onSpotDeg;
  });
}

export const isNewView = (ray, rays, limits = HOLD) =>
  rays.every((r) => {
    const angle = angleDeg(r.direction, ray.direction);
    return Math.min(angle, 180 - angle) >= limits.newDeg;
  });

/** A first guess of the spot along the first view: 2 m, or the floor before. */
export function guessSpot({ origin, direction }, floorY) {
  const d = unit(direction);
  const toFloor = d[1] < 0 ? (floorY - origin[1]) / d[1] : Infinity;
  return plus(origin, d, Math.max(0.4, Math.min(GUESS_M, toFloor)));
}

const bearing = (spot, p) => toDeg(Math.atan2(p[0] - spot[0], p[2] - spot[2]));
const wrap = (deg) => ((((deg + 180) % 360) + 360) % 360) - 180;

/**
 * The arc of places around a spot, seen from where the person stands.
 *
 * @returns `{ places, next }`. A place is `{ fromMeDeg, isUsed, position }`:
 *   `fromMeDeg` is positive to the right, `position` at the height of the eye.
 *   `next` holds the best place, or two when both sides are as good.
 */
export function placesAround(spot, rays, eye) {
  const middle = bearing(spot, rays[0].origin);
  const me = wrap(bearing(spot, eye) - middle);
  const seen = rays.map((r) => wrap(bearing(spot, r.origin) - middle));
  const used = new Set(seen.map((deg) => Math.round(deg / PLACE_DEG)));
  const last = rays.at(-1).origin;
  const radius = Math.max(
    0.6,
    Math.hypot(last[0] - spot[0], last[2] - spot[2])
  );
  const [low, high] = [Math.min(...seen), Math.max(...seen)];
  const places = [];
  for (let i = -PLACES_PER_SIDE; i <= PLACES_PER_SIDE; i++) {
    const deg = i * PLACE_DEG;
    const turn = toRad(deg + middle);
    const wider = Math.max(0, deg - high, low - deg);
    places.push({
      fromMeDeg: wrap(deg - me),
      isUsed: used.has(i),
      position: [
        spot[0] + radius * Math.sin(turn),
        eye[1],
        spot[2] + radius * Math.cos(turn),
      ],
      // A short way is good, and a wider spread is worth some of the way.
      cost: Math.abs(deg - me) - 0.6 * wider,
    });
  }
  const free = places.filter((p) => !p.isUsed).sort((a, b) => a.cost - b.cost);
  const [best, second] = free;
  const isEven =
    second &&
    second.cost - best.cost < 6 &&
    second.fromMeDeg * best.fromMeDeg < 0;
  return { places, next: isEven ? [best, second] : free.slice(0, 1) };
}
