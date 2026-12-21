/**
 * Where the demo starts, from the URL.
 *
 * WHY THIS IS ITS OWN MODULE. It began as a helper inside `main.ts`, which is
 * DOM wiring and therefore has no unit tests, so its rejection branches were
 * unreachable by the suite. The e2e suite only ever passes a valid pair, so
 * the whole guard could have been deleted and the gate would have stayed green.
 * A `search: string` in, `LatLng` out makes each branch testable without a
 * browser, which is the only reason the Null Island bug was findable at all.
 * Those branches now live in `url-state.ts` (`parsePlace` and its `numberIn`),
 * which the camera readers share; `start-position.test.ts` still drives them
 * through this function.
 *
 * @see start-position.ts.md
 */

import type { LatLng } from "osm-h3";

import { DEFAULT_START } from "./picker-places.js";
import { namesPlace, parseCameraTarget, parsePlace } from "./url-state.js";

/** Where the demo opens without a usable place (see `picker-places.ts`). */
export { DEFAULT_START };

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
