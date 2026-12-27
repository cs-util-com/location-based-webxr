/**
 * Metres around a point, also where the map ends at 180 degrees.
 *
 * @see flat-frame.ts.md
 */

import { type EnuFrame, enuFrameAt } from "../mesh/enu.js";
import type { LatLng } from "../model/osm-feature.js";

/** The frame of the package around a point, that also reads across 180. */
export function flatFrameAt(origin: LatLng): EnuFrame {
  const frame = enuFrameAt(origin);
  return {
    origin,
    toEnu: ({ lat, lng }) => frame.toEnu({ lat, lng: nearTo(lng, origin.lng) }),
    toLatLng(point) {
      const { lat, lng } = frame.toLatLng(point);
      return { lat, lng: nearTo(lng, 0) };
    },
  };
}

/** The same longitude, less than half around the world from another one. */
function nearTo(lng: number, other: number): number {
  return lng - 360 * Math.round((lng - other) / 360);
}
