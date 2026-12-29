/**
 * A pin standing at a spot of the GPS world, as the page places one
 * (`standingGeo`). Test-only.
 */
import type { TourPin } from "gps-plus-slam-app-framework/ar/tour-manifest";
import type { LatLong } from "gps-plus-slam-app-framework/core";

import { standingGeo } from "../content-placement.js";

/** The pin, or null without a zero. */
export function mintPin(input: {
  id: string;
  label: string;
  worldNuePosition: { x: number; y: number; z: number };
  zero: LatLong | null;
  nowIso: string;
}): TourPin | null {
  const geo = standingGeo(input.worldNuePosition, input.zero);
  return geo === null
    ? null
    : {
        id: input.id,
        kind: "shortText",
        view: "pin",
        geo,
        createdAtIso: input.nowIso,
        caption: input.label,
      };
}
