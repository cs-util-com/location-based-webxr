/**
 * Fair-weather clouds over a place: the longitude offset that puts a part of
 * the fixed cloud map with scattered clouds there.
 *
 * The clock's own seed (`cloudLonOffsetRad`) turns the map once in 16
 * minutes, so a link's minute picked its sky at random: overcast at one, no
 * cloud at all half an hour later. The map is no day's real weather, so any
 * part of it is as true as another; a page about one place takes one that
 * looks like a fair day, and keeps it through that place's day.
 *
 * @see globe-fair-clouds.ts.md
 */
import { normalizeBearingDeg } from "gps-plus-slam-app-framework/utils/bearing-degrees";

const ROW_DEG = 5;
const DAY_MS = 86_400_000;

/**
 * Per 5 degrees of latitude from the south pole up, four longitudes of the
 * map with a cover near 0.3 in every direction and gaps between the clouds,
 * the best first (how they were found: the sidecar).
 */
export const FAIR_CLOUD_LNGS: readonly (readonly number[])[] = [
  [-48, -36, -22, -154],
  [-74, -34, -58, -86],
  [-74, -158, -108, 164],
  [-14, -82, -48, 168],
  [176, 164, 20, -122],
  [-58, -164, -102, 48],
  [172, 46, -58, -74],
  [-66, 100, -14, 134],
  [116, -10, 142, -118],
  [112, -144, 60, -98],
  [-114, -34, -128, 60],
  [-112, 114, -78, -138],
  [116, 14, 84, 100],
  [-18, 78, 64, 48],
  [-108, -94, -20, 166],
  [42, 176, -164, -96],
  [-104, 74, 152, -34],
  [-100, 114, 132, 12],
  [68, -80, -58, -104],
  [116, 12, -148, 84],
  [68, -64, 18, -38],
  [146, 68, -96, -38],
  [94, 70, -116, -130],
  [-134, 110, -120, -162],
  [-92, 0, 90, -130],
  [142, -12, -128, -148],
  [-84, 130, -16, -150],
  [-32, -172, 26, -12],
  [114, -154, -66, -172],
  [42, 116, 132, -22],
  [82, -72, -122, 42],
  [-122, 100, 48, -42],
  [34, 148, -124, -62],
  [-58, -160, 152, 140],
  [56, 72, 6, 150],
  [2, -10, 32, 178],
];

/**
 * The clouds' offset (radians east, in [0, 2 pi)) for a view of `place` at
 * `sceneMs`: the same all day, by the place's solar day, and another of the
 * four skies on the next. RangeError for a place or instant that is not
 * finite.
 */
export function fairCloudOffsetRad(
  { lat, lng }: { readonly lat: number; readonly lng: number },
  sceneMs: number,
): number {
  if (![lat, lng, sceneMs].every(Number.isFinite)) {
    throw new RangeError(
      `fair clouds need a finite place and instant, got ${lat}, ${lng}, ${sceneMs}`,
    );
  }
  const last = FAIR_CLOUD_LNGS.length - 1;
  const row = Math.min(last, Math.max(0, Math.floor((lat + 90) / ROW_DEG)));
  const skies = FAIR_CLOUD_LNGS[row]!;
  const day = Math.floor(sceneMs / DAY_MS + lng / 360);
  const fair = skies[((day % skies.length) + skies.length) % skies.length]!;
  const deg = normalizeBearingDeg(lng - fair);
  // A tiny negative remainder can round up to exactly a turn.
  return deg >= 360 ? 0 : (deg * Math.PI) / 180;
}
