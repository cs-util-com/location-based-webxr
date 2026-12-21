/**
 * Where the demo starts, from the URL.
 *
 * WHY THIS IS ITS OWN MODULE. It began as a helper inside `main.ts`, which is
 * DOM wiring and therefore has no unit tests — so every rejection branch here
 * was unreachable by the suite. The e2e suite only ever passes a valid pair, so
 * the whole guard could have been deleted and the gate would have stayed green.
 * A `search: string` in, `LatLng` out makes each branch testable without a
 * browser, which is the only reason the Null Island bug was findable at all.
 *
 * @see start-position.ts.md
 */

import type { LatLng } from "osm-h3";

import { PICKER_PLACES } from "./picker-places.js";
import { namesPlace, parseCameraTarget, parsePlace } from "./url-state.js";

/**
 * The Central Park edge in Manhattan — the demo's opening frame (DEC-R6b-3).
 *
 * MOVED FROM COLOGNE IN ROUND 7. The sixth session asked for Manhattan at
 * position 1 of the picker, and "the first entry in the list is not where you
 * are" was the specific defect that made it the default too.
 *
 * TAKEN FROM `PICKER_PLACES[0]` rather than written out again, and that is the
 * whole point: the two would otherwise drift, and the drift IS the defect
 * DEC-R6b-3 rejected. A hard-coded pair here would also be a fifteenth place —
 * reachable on every load and listed nowhere.
 *
 * The `??` is unreachable while the list is non-empty (`picker-places.test.ts`
 * asserts both its length and its first entry). It exists because the
 * alternative to a fallback is a module-load throw in a file whose entire job is
 * to never leave the demo without a position.
 */
export const DEFAULT_START: LatLng = PICKER_PLACES[0]?.position ?? {
  lat: 40.7677,
  lng: -73.9807,
};

/**
 * Parses `?lat=&lng=` or `?site=` from a query string. When the query names a
 * place that is not usable, a usable camera target serves instead; otherwise
 * the default.
 *
 * **`?lat=&lng=` wins over `?site=`** when both are given and the pair is
 * usable. The coordinate pair is the more specific instruction, and the e2e
 * suite depends on it: `AT_FIXTURE` must land on the captured fixture whatever
 * else is in the URL. An EMPTY pair is not a usable one (see below), so
 * `?lat=&lng=&site=…` still honours the site.
 *
 * Both coordinate parameters are required together: half an override would
 * silently mix a URL latitude with a default longitude and land somewhere
 * neither the user nor a test asked for.
 *
 * The start and camera readers share `parsePlace` so they agree on the place
 * in the address. Its `numberIn` rejects blanks before conversion because
 * `Number('')` and `Number(' ')` both yield zero. Only the start reader asks
 * for a warning when exactly one coordinate has a finite value.
 */
export function parseStartPosition(search: string): LatLng {
  const params = new URLSearchParams(search);
  const place = parsePlace(params, console.warn);
  if (place !== undefined) return place;
  // ONLY A LINK THAT NAMES A PLACE falls back to its camera target. The app
  // writes camera keys into a bare address before any place key, so a reload
  // of that address would otherwise move the user to wherever the view was.
  if (!namesPlace(params)) return DEFAULT_START;
  return parseCameraTarget(search)?.target ?? DEFAULT_START;
}
