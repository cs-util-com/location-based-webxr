/**
 * Where the demo starts, from the URL.
 *
 * WHY THIS IS ITS OWN MODULE. It began as a helper inside `main.ts`, which is
 * DOM wiring and therefore has no unit tests — so every rejection branch here
 * was unreachable by the suite. The e2e suite only ever passes a valid pair, so
 * the whole guard could have been deleted and the gate would have stayed green.
 * A `search: string` in, `LatLng` out makes each branch testable without a
 * browser, which is the only reason the bug below was findable at all.
 *
 * @see start-position.ts.md
 */

import type { LatLng } from "osm-h3";

import { PICKER_PLACES } from "./picker-places.js";
import { parseCameraTarget, parsePlace } from "./url-state.js";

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
 * Parses `?lat=&lng=` or `?site=` from a query string, falling back to a
 * usable camera target and then the default.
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
 * **`Number('')` is `0`, not `NaN` — and that is the whole reason this function
 * checks for emptiness before it checks for finiteness.** The README advertises
 * the literal form `?lat=&lng=`, which is exactly a present-but-empty pair: it
 * passes `Number.isFinite`, it passes the range check, and the demo silently
 * opens at 0°N 0°E in the Gulf of Guinea with no data and no error. `Number(' ')`
 * is `0` too, so a whitespace-only value does the same.
 */
export function parseStartPosition(search: string): LatLng {
  const params = new URLSearchParams(search);
  if (params.has("lat") !== params.has("lng")) {
    const missing = params.has("lat") ? "lng" : "lat";
    console.warn(`Incomplete start position, missing ${missing}`);
  }
  return (
    parsePlace(params) ?? parseCameraTarget(search)?.target ?? DEFAULT_START
  );
}
