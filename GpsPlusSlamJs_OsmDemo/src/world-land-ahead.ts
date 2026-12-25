/**
 * The coarse land's height tiles, asked for with the page's first request
 * (`?world`). The globe asks for them level by level once its code is there,
 * behind the city's own tiles; before that the line is idle.
 *
 * @see world-land-ahead.ts.md
 */
import type { LatLng } from "osm-h3";
import { MAPTERHORN_URL_TEMPLATE } from "osm-h3/elevation/terrarium";

export const LAND_AHEAD = Object.freeze({
  /** The relief's levels, down to those that a view from a few km needs. */
  levels: Object.freeze([0, 2, 4, 6, 8, 10, 12, 14]),
  /** From here down the four around the place, which may have two parents. */
  aroundLevel: 14,
  /** From farther out than `nearM` the land comes in without the last two. */
  farLevel: 10,
  nearM: 4000,
});

/**
 * The tiles over `at` for a camera `distanceM` away, coarse to fine: of each
 * level the four with one parent, as the globe's relief splits a tile into all
 * its children, and at the end the four around the place.
 */
export function landAheadUrls(at: LatLng, distanceM: number): string[] {
  const lat = (at.lat * Math.PI) / 180;
  const across = (at.lng + 180) / 360;
  const down = (1 - Math.asinh(Math.tan(lat)) / Math.PI) / 2;
  const levels = LAND_AHEAD.levels.filter(
    (z) => z <= LAND_AHEAD.farLevel || distanceM <= LAND_AHEAD.nearM,
  );
  return levels.flatMap((z) => {
    const side = 2 ** z;
    /** The first of the pair of tiles that `share` of the way lies in. */
    const pair = (share: number) => {
      const i = Math.min(side - 1, Math.max(0, Math.floor(share * side)));
      if (z < LAND_AHEAD.aroundLevel) return i - (i % 2);
      return Math.min(side - 2, Math.max(0, Math.round(share * side) - 1));
    };
    const steps = z === 0 ? [0] : [0, 1];
    return steps.flatMap((dy) =>
      steps.map((dx) =>
        MAPTERHORN_URL_TEMPLATE.replace("{z}", String(z))
          .replace("{x}", String(pair(across) + dx))
          .replace("{y}", String(pair(down) + dy)),
      ),
    );
  });
}

/**
 * Puts them into the browser's cache. Nobody waits for it, and a tile that
 * fails is asked for again by the globe.
 */
export function fetchLandAhead(
  at: LatLng,
  distanceM: number,
  get: (url: string) => Promise<Response> = (url) => fetch(url),
): void {
  for (const url of landAheadUrls(at, distanceM)) {
    // Read whole: a body nobody reads may be dropped before it is stored.
    get(url)
      .then((r) => r.arrayBuffer())
      .catch(() => undefined);
  }
}
