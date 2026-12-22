/**
 * The 3D view's edits of a geo pose: where it faces, a turn about up, a
 * move to another place keeping its height above the ground, a nudge by
 * metres east and north, and a lift. Pure; the poses are the tour's
 * (latitude, longitude, an ELLIPSOIDAL altitude, and a heading or a
 * rotation in the north-up-east frame), and so are the grounds these take
 * (ellipsoidal metres).
 *
 * The height rule (the editor's): a moved item keeps its height above the
 * ground under it, unless the creator lifts it; where the ground is not
 * known (not loaded yet), a nudge keeps the altitude. A turn keeps the
 * pose's shape: a heading-only pose stays heading-only, a rotation stays
 * a rotation (with the heading the format derives beside it, or none for
 * a tilted pose).
 *
 * @see pose-edits.ts.md
 */
import {
  offsetGeo,
  type QrGeoPose,
} from "gps-plus-slam-app-framework/ar/qr/qr-gps-vote";

import { altKeepingHeight } from "../station-geometry.js";

// The pure pose rules live beside the placement rows, without three, so
// the phone's AR edits follow the same ones.
export {
  headingOfGeo,
  liftedGeo,
  turnedGeo,
} from "../placement/geo-pose-rules.js";

/** A place (degrees). */
export interface Place {
  readonly lat: number;
  readonly lon: number;
}

/** The ground's ellipsoidal height at a place, or null where none is
 *  known yet. */
export type GroundAt = (place: Place) => number | null;

function must(ok: boolean, message: string): void {
  if (!ok) throw new RangeError(message);
}

/** `geo` at `place`, keeping its height above the ground: the ground
 *  under it was `groundBeforeM`, under `place` it is `groundAfterM`. */
export function placedGeo(
  geo: QrGeoPose,
  place: Place,
  groundBeforeM: number,
  groundAfterM: number,
): QrGeoPose {
  must(
    [place.lat, place.lon, groundBeforeM, groundAfterM].every(Number.isFinite),
    "a place and its grounds must be finite",
  );
  return {
    ...geo,
    lat: place.lat,
    lon: place.lon,
    alt: altKeepingHeight({
      alt: geo.alt,
      groundBefore: groundBeforeM,
      groundAfter: groundAfterM,
    }),
  };
}

/** `geo` moved `eastM` east and `northM` north, keeping its height above
 *  the ground by `groundAt`, or its altitude where either ground is not
 *  known. */
export function nudgedGeo(
  geo: QrGeoPose,
  eastM: number,
  northM: number,
  groundAt: GroundAt,
): QrGeoPose {
  must(
    Number.isFinite(eastM) && Number.isFinite(northM),
    "a nudge must be finite",
  );
  const moved = offsetGeo(geo, { east: eastM, north: northM, up: 0 });
  const place = { lat: moved.latitude, lon: moved.longitude };
  const before = groundAt(geo);
  const after = groundAt(place);
  if (before === null || after === null) return { ...geo, ...place };
  return placedGeo(geo, place, before, after);
}
