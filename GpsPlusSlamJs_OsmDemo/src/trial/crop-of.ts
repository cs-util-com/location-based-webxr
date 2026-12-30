/**
 * What a parcel of a field grows, the same for its plants and for the ground's
 * colour: as mapped, else by the parcel and how warm the place is.
 * A trial: no sidecar and no test yet.
 */
import { TRIAL_AREA_KIND } from "osm-h3";

export const CROPS = [
  "none",
  "cereal",
  "maize",
  "beet",
  "rape",
  "rice",
] as const;
export type Crop = (typeof CROPS)[number];

/** `tone`: the parcel's tone, 0 to 9; `seed`: the field's, 0 to 1. */
export function cropOf(
  kind: number,
  seed: number,
  tone: number,
  latDeg: number,
): Crop {
  if (kind === TRIAL_AREA_KIND.maize) return "maize";
  if (kind === TRIAL_AREA_KIND.cereal) return "cereal";
  if (kind === TRIAL_AREA_KIND.rice) return "rice";
  const pick = (seed * 97 + tone * 0.37) % 1;
  // WARM AND WET: rice and maize; farther from the equator corn and roots.
  if (Math.abs(latDeg) < 28) {
    return pick < 0.45 ? "rice" : pick < 0.75 ? "maize" : "beet";
  }
  if (pick < 0.42) return "cereal";
  if (pick < 0.62) return "maize";
  if (pick < 0.8) return "beet";
  return pick < 0.88 ? "rape" : "cereal";
}
