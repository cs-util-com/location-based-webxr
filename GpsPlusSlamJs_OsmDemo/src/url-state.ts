/**
 * The URL as a projection of where the user is (DEC-R12-5).
 *
 * WHY THIS EXISTS. `start-position.ts` has read `?lat=&lng=` and `?site=` since
 * round 4, and nothing has ever written them — so the eighth testing session
 * jumped to London, reloaded, and came back to New York. The ask was not only
 * "remember where I was": it was so a finding can arrive as a LINK, and so the
 * Playwright suite can navigate to the same place a human was looking at. The
 * read side already carries half of that (`AT_FIXTURE` is a `?lat=&lng=` URL the
 * whole e2e suite stands on); this is the missing half.
 *
 * WHAT GOES IN, AND WHY SO LITTLE. The position, and the site id when the user
 * picked a named place. Presentation state — category, layers, ground mode —
 * stays OUT (DEC-R12-5): every new control would otherwise have to decide
 * whether it belongs in a URL, and an old link would silently pin choices whose
 * meaning has moved. The accepted cost is that a shared link lands on the right
 * place with the default presentation.
 *
 * THE LIGHT SETTINGS WENT IN AS A DELIBERATE EXCEPTION: presentation state,
 * which normally stays out, travels as a link so a tuned look survives a
 * reload and can be shared. Its value is keyed and versioned
 * (`light-settings.ts`), so an old link keeps meaning what it said, and it is
 * absent while the look is the shipped one.
 *
 * THE CAMERA'S TARGET WENT IN LATER (DEC-R13-7), and the POSE still stays out.
 * DEC-R12-5 rejected a pose because one recorded against a scene anchor is
 * meaningless after a re-anchor; a target in lat/lng has no anchor in it, so
 * that objection does not reach this encoding.
 *
 * THE COLOUR SCHEME IS THE SECOND EXCEPTION, for the same reason as the
 * light: looks can be compared on a phone and shared as links. It is a name
 * from a fixed table, absent while the scheme is the default, and an unknown
 * name in an old link opens the default with one warning
 * (`resolveColourScheme`).
 *
 * READ-ONLY BOOT OVERRIDES are not exceptions: they seed a control when the
 * page loads, so a preview link can name a state, and nothing writes them
 * back, so DEC-R12-5 holds and the writers below do not grow. `roofs=off`
 * boots with the invented roofs switched off, `markings=off` without the
 * zebras and pedestrian areas, `furniture=off` with the street furniture
 * layer off (all read in `main.ts`), `forests=off` with the forests switched
 * off (`forestsAtBoot`), `tagsoft=<0..1>` with that softening of the mapped
 * colours (`tagSofteningAtBoot`), `ring=off` without the neighbour ring
 * (`ringAtBoot`). `hazerim=<metres>` keeps the haze over the ground's end
 * at that distance (see {@link hazeRimAtBoot}). `farland=on` draws the land
 * around the city out to 20 km ({@link farLandAtBoot}), `weather=live`
 * puts the hour's weather from Open-Meteo on the city's sky
 * ({@link liveWeatherAtBoot}), `farhaze=<metres>`
 * moves the start of its haze ({@link farHazeAtBoot}). `ao=off` boots with the ambient
 * occlusion off (read in `main.ts`; the light dialog's box changes it,
 * never the link). `woodsauto=off` keeps
 * the woods governor from thinning the invented woods on a phone,
 * `treeform=trunk` draws every tree with a trunk, `trees=plain` draws the
 * plain crowns in place of the default detail crown set near the eye
 * (`treedetail` its radius in metres),
 * `perf=1` shows the frame readout over the 3D pane (all read in `main.ts` through
 * `woods-readout.ts`; no app control changes them). `tiles=off` switches
 * the static tile host off for the session, so the tiles come straight from
 * the Overpass race (see {@link staticTilesEnabled}, read in `main.ts`; any
 * other value, or none, leaves the host on). `damping=off` boots the 3D
 * camera without its easing after a drag (see {@link cameraDampingEnabled},
 * read in `main.ts`). `ground=<mode>` boots the ground picker on a mode
 * (see {@link groundModeAtBoot}). `paintevening=high,low` sets the sun
 * heights over which the painted light leaves (`painted-evening.ts`, read in
 * `main.ts`). `paintoct`,
 * `paintamp`, `paintscale` and `paintsun` tune the painted ground's noise
 * and `pr` caps the pixel ratio over the pointer's default (see
 * {@link groundPaintKnobs} and {@link pixelRatioCap}), for comparing a look
 * or a frame cost on a phone
 * from a link. `date` and `time` pin the sun
 * (see {@link sunPinnedHref}). `cyaw` and `cpitch` pin the camera's
 * heading and tilt (see {@link parseCameraAngles}), and `orbit=<seconds>`
 * turns the camera round its target at a turn a minute for that many
 * seconds, hands off, so a phone sample draws timed frames without a touch
 * (see {@link orbitSecondsAtBoot}); `groundswitch=<seconds>` switches the
 * ground to `cpu-painted` that far into the orbit, so the first switch's
 * frame lands among its timed frames (see {@link groundSwitchSecondsAtBoot}).
 * The whole Earth is drawn around the city unless `world=off` leaves it out;
 * `world=zoom` loads it once the camera is far out (see {@link worldAtBoot}),
 * and `zoomrun=<seconds>`
 * drives the camera out to the whole Earth and back, hands off (see
 * {@link zoomRunSecondsAtBoot}).
 * `cloudshadow=<1 to 3>` lets the city's clouds cast shadows (see
 * {@link cloudShadowAtBoot}). `clouds=live` gives the globe today's clouds
 * from a satellite picture (see {@link liveCloudsAtBoot}).
 * No writer sets or clears any of these keys;
 * each writer keeps them like every key it does not own.
 *
 * FOUR WRITERS, EIGHT KEYS, AND NONE TOUCHES ANOTHER'S. `placeQuery` owns
 * `lat`/`lng`/`site`; `cameraQuery` owns `clat`/`clng`/`cdist`; `lightQuery`
 * owns `light`; `schemeQuery` owns `scheme`. Anything else in the query survives all four, so a debug flag lives through a walk and a future
 * parameter needs no change here. They share one query string through
 * `history.replaceState`, so whichever runs last decides all of it — preserving
 * what you do not own is the whole reason that is safe.
 *
 * @see url-state.ts.md
 */

import {
  distanceMetres,
  siteById,
  TERRAIN_EXTENT_M,
  type LatLng,
} from "osm-h3";
import type { GroundPaintSettings } from "gps-plus-slam-app-framework/visualization/ground-paint";
import { DEFAULT_START, placeById } from "./picker-places.js";
import { normalisedYawDeg } from "./camera-angles.js";
import {
  DEFAULT_GROUND_MODE,
  groundModeNamed,
  type GroundMode,
} from "./ground-mode.js";
import { OUTER_RING } from "./worker/outer-heights.js";
import type { WorldMode } from "./world-hand-over.js";
import type { CloudShadowLook } from "./atmosphere-rig.js";

/** Where the user is, and whether they got there by naming the place. */
export interface PlaceInUrl {
  readonly position: LatLng;
  /**
   * The picker/corpus id, when a named place was CHOSEN.
   *
   * Absent for a map click or a GPS fix — those are positions, not places, and
   * writing the nearest site's id would assert something the user did not say.
   *
   * `| undefined` is explicit because the repo runs `exactOptionalPropertyTypes`:
   * the caller reads a `string | undefined` variable that is cleared after every
   * move, and forcing it to omit the key instead would push a conditional spread
   * into the one place that must stay obvious.
   */
  readonly siteId?: string | undefined;
}

/**
 * Decimals written for a coordinate.
 *
 * FIVE, matching the `toFixed(5)` in the refresh cycle's status message, so a
 * pasted link and the line on screen name the same point. ~1.1 m at the equator,
 * which is finer than the res-13 cell the demo reasons in and coarser than GPS
 * jitter — the combination that lets {@link writePlace} skip the common case.
 */
const POSITION_DECIMALS = 5;

/**
 * The keys the PLACE writer owns and clears before writing.
 *
 * Everything else in the query is left untouched — including the camera's
 * `clat`/`clng`/`cdist`, which is what lets the two writers share one query
 * string without either normalising the other away.
 */
const OWNED_KEYS = ["lat", "lng", "site"] as const;

/** Whether the query names a place at all, usable or not. */
function namesPlace(params: URLSearchParams): boolean {
  return OWNED_KEYS.some((key) => params.has(key));
}

/** Where the camera is looking, and from how far away. */
export interface CameraInUrl {
  /** The point the camera is aimed at, on the ground. */
  readonly target: LatLng;
  /** Metres from the camera to that point. */
  readonly distanceM: number;
}

/**
 * The camera distance is written as whole metres, between these bounds.
 *
 * WHOLE METRES because the distance exists so a reloaded link is zoomed roughly
 * where the reporter was, and sub-metre precision on a hundreds-of-metres number
 * would only churn the URL.
 *
 * **BOUNDED AT BOTH ENDS, AND BOTH ENDS ARE REAL** (raised in review on #276).
 * This is the one field the reader cannot sanity-check from the value alone —
 * lat/lng have obvious ranges and this does not — and `MapControls` is
 * constructed without `minDistance`/`maxDistance`, so nothing downstream clamps
 * it either.
 *
 * - **Below 1 m**, `toFixed(0)` writes `"0"`, which {@link parseCameraTarget}
 *   then refuses — a write the read side silently drops, which is the worst
 *   kind of round-trip hole because the URL looks fine.
 * - **Beyond the far plane**, a restored camera renders an empty scene and
 *   cannot recover: the writer only fires on a `change` event the user now has
 *   no visible geometry to trigger. A pasted link that has been truncated or
 *   hand-edited is exactly the case this feature exists to survive.
 */
const MIN_DISTANCE_M = 1;
/**
 * The far plane the page BOOTS with, 4800 m — **written out rather than
 * imported**, because this module is deliberately free of the 3D view:
 * importing `FAR_PLANE_M` would make a pure URL parser depend on
 * `building-view.ts` and, through it, on three.js. `url-state.test.ts` asserts
 * it equals `FAR_PLANE_M * DEFAULT_RENDER_MULTIPLIER`, which is this repo's
 * usual answer to "two values that match today with nothing saying they must".
 *
 * **RAISED 2400 → 4800 BY DEC-K2 (2026-08-22).** It used to be the 1x baseline.
 * Since the page boots at `DEFAULT_RENDER_MULTIPLIER` it drew to 4800 m while
 * still refusing to SHARE any camera beyond 2400 — so a user who zoomed out and
 * pasted the link sent a truncated view with no error on either side. That is
 * the round-trip hole this module's own comments warn about, in the direction
 * nobody checked when the default moved.
 *
 * ⚠️ **A link is bounded by the DEFAULT, and a recipient who has turned their
 * dial down to 1x can restore a target past their far plane and see nothing.**
 * Accepted: a pasted link always opens a freshly booted page, which is at the
 * default; the 1x case is a deliberate act by the recipient with an obvious
 * remedy, while silent truncation is neither visible nor recoverable.
 */
export const MAX_DISTANCE_M = 4800;

/** The same bound with the globe around the city, which is drawn
 *  far beyond the city's own far plane. */
export const MAX_WORLD_DISTANCE_M = 100_000;

/**
 * How far out a page opens for a link's distance: the city stands alone until
 * the globe is there, and stays alone if that never loads.
 */
export function cityDistanceM(distanceM: number): number {
  return Math.min(distanceM, MAX_DISTANCE_M);
}

/**
 * The distance to write for a camera at `viewM` while `linkM`, the link's own,
 * is still to be reached: the link's, unless the camera has come nearer than
 * the page opened it. A tenth is left for the ground's height, which moves the
 * target as it loads.
 */
export function distanceToWriteM(
  viewM: number,
  linkM: number | undefined,
): number {
  return waitsForGlobe(linkM) && viewM > 0.9 * MAX_DISTANCE_M ? linkM : viewM;
}

/** Whether a link's distance is one only the globe can be seen from. */
export function waitsForGlobe(linkM: number | undefined): linkM is number {
  return linkM !== undefined && linkM > MAX_DISTANCE_M;
}

/** The farthest camera a link of this query may name. */
function maxDistanceM(search: string): number {
  return worldAtBoot(search) === undefined
    ? MAX_DISTANCE_M
    : MAX_WORLD_DISTANCE_M;
}

/**
 * The query string `search` should become for `place`.
 *
 * Pure, and takes the current query rather than reading `window`, because the
 * interesting behaviour is what happens to the parameters that are ALREADY there
 * — which is exactly what a test of a `window`-reading function cannot state
 * cheaply.
 *
 * Returns a leading-`?` query, or `""` when nothing is left to write.
 */
export function placeQuery(search: string, place: PlaceInUrl): string {
  const params = new URLSearchParams(search);
  // CLEARED FIRST, BOTH FORMS. A site jump followed by a walk must not leave the
  // old `?site=` beside the new coordinates: the parser would resolve it
  // correctly (the pair wins) but a human reading the link would not.
  for (const key of OWNED_KEYS) params.delete(key);

  if (place.siteId !== undefined && place.siteId !== "") {
    params.set("site", place.siteId);
  } else {
    params.set("lat", format(place.position.lat));
    params.set("lng", format(place.position.lng));
  }

  const query = params.toString();
  return query === "" ? "" : `?${query}`;
}

/**
 * A coordinate at the written precision, with signed zero normalised away.
 *
 * `(-0).toFixed(5)` is already `"0.00000"`, so the `+ 0` is belt-and-braces
 * against a future format change rather than a live fix — but the store
 * normalises signed zero for the same round-trip reason, and a URL is the one
 * place the value is genuinely re-parsed.
 */
function format(value: number): string {
  return (value + 0).toFixed(POSITION_DECIMALS);
}

/**
 * The query string `search` should become for `camera` (DEC-R13-7).
 *
 * **A PARTIAL POSE, AND THE PARTIALITY IS THE POINT.** DEC-R12-5 rejected the
 * camera pose outright, because "a pose recorded against one scene anchor is
 * meaningless after a re-anchor" — and it was right about that. A target in
 * lat/lng is **anchor-independent by construction**, so the trap does not apply
 * to this encoding, which is what makes DEC-R13-7 a safe partial reversal rather
 * than a change of mind. Orientation stays out: it is the noisiest thing to
 * sample and the part that spins while dragging.
 *
 * The argument DEC-R12-5 did not weigh is that the URL is the REPORTING TOOL for
 * these sessions. Twice in the ninth session a finding could not be pointed at —
 * "wüsste ich nicht, wie ich dir das irgendwie sinnvoll als Testbereich nennen
 * kann".
 *
 * **IT PRESERVES EVERYTHING IT DOES NOT OWN**, exactly as {@link placeQuery}
 * does, and that is not politeness: both writers go through
 * `history.replaceState`, so whichever runs last decides the whole query. A
 * writer that rebuilt the string from scratch would erase the other's keys.
 */
export function cameraQuery(search: string, camera: CameraInUrl): string {
  const params = new URLSearchParams(search);
  // `clat`/`clng`/`cdist` — DELIBERATELY NOT `lat`/`lng`. `parseStartPosition`
  // gives that pair priority over `?site=`, so a camera target written under
  // those names would silently move the USER. A viewpoint and a position are
  // different facts and the URL has to say which is which.
  //
  // NO `delete` LOOP HERE, unlike `placeQuery` (raised in review on #276).
  // `URLSearchParams.set` replaces an existing key IN PLACE and appends a new
  // one, while deleting first moves all three to the END of the query — so a
  // camera that had not actually moved still produced a different string, and
  // `writeCamera`'s identity guard could not suppress the redundant history
  // write. `placeQuery` needs its deletes because its two forms are mutually
  // exclusive; all three keys here are always written.
  params.set("clat", format(camera.target.lat));
  params.set("clng", format(camera.target.lng));
  params.set(
    "cdist",
    String(clampDistance(camera.distanceM, maxDistanceM(search))),
  );

  const query = params.toString();
  return query === "" ? "" : `?${query}`;
}

/**
 * The distance as whole metres inside {@link MIN_DISTANCE_M} …
 * `maxM` (see {@link maxDistanceM}).
 *
 * CLAMPED ON THE WRITE SIDE, REFUSED ON THE READ SIDE, and the asymmetry is
 * deliberate. A value out of range coming from the app is the app's own camera
 * having gone somewhere odd, and the useful answer is the nearest sensible
 * viewpoint; the same value arriving in a URL is a link that has been mangled,
 * and the useful answer is to ignore it and open normally.
 *
 * A non-finite distance clamps to the minimum rather than writing `"NaN"` —
 * this is the one place in the module with no validation behind it, since the
 * value comes from a `Vector3.distanceTo` rather than from a user.
 */
function clampDistance(distanceM: number, maxM: number): number {
  if (!Number.isFinite(distanceM)) return MIN_DISTANCE_M;
  return Math.min(maxM, Math.max(MIN_DISTANCE_M, Math.round(distanceM)));
}

/**
 * `search` with the light settings' value (`serializeLightSettings`) set,
 * or its key removed for `null` (the shipped look). The third writer: it
 * owns `light` only and preserves every other key, like the two above.
 */
export function lightQuery(search: string, value: string | null): string {
  const params = new URLSearchParams(search);
  if (value === null) params.delete("light");
  else params.set("light", value);
  const query = params.toString();
  return query === "" ? "" : `?${query}`;
}

/**
 * `search` with the colour scheme's name set, or its key removed for `null`
 * (the default, which is never written). The fourth writer: it owns
 * `scheme` only and preserves every other key.
 */
export function schemeQuery(search: string, name: string | null): string {
  const params = new URLSearchParams(search);
  if (name === null) params.delete("scheme");
  else params.set("scheme", name);
  const query = params.toString();
  return query === "" ? "" : `?${query}`;
}

/** Writes the colour scheme into `url`, and nothing when unchanged. */
export function writeScheme(url: PlaceUrl, name: string | null): void {
  const next = schemeQuery(url.search, name);
  if (next === url.search) return;
  url.replace(next);
}

/** Writes the light settings' value into `url`, and nothing when unchanged. */
export function writeLight(url: PlaceUrl, value: string | null): void {
  const next = lightQuery(url.search, value);
  if (next === url.search) return;
  url.replace(next);
}

/**
 * Writes `camera` into `url`, and does nothing when it is already there.
 *
 * THE GUARD IS WHAT MAKES THE DEBOUNCE SUFFICIENT. A drag settles into a
 * position that rounds to the same five decimals long before it stops
 * generating events, so without this the app would call the history API
 * repeatedly to write the URL it already had — the same reason
 * {@link writePlace} compares rather than assigns.
 */
export function writeCamera(url: PlaceUrl, camera: CameraInUrl): void {
  const next = cameraQuery(url.search, camera);
  if (next === url.search) return;
  url.replace(next);
}

/** Names the other key when exactly one coordinate of the pair is finite. */
function warnHalfPair(
  lat: number | undefined,
  lng: number | undefined,
  warn: (message: string) => void,
): void {
  if ((lat === undefined) === (lng === undefined)) return;
  const key = lat === undefined ? "lat" : "lng";
  warn(`Incomplete start position, missing or invalid ${key}`);
}

/** A valid coordinate pair takes precedence over a picker or corpus site. */
function parsePlace(
  params: URLSearchParams,
  warn?: (message: string) => void,
): LatLng | undefined {
  const lat = numberIn(params, "lat");
  const lng = numberIn(params, "lng");
  if (warn) warnHalfPair(lat, lng, warn);
  if (
    lat !== undefined &&
    lng !== undefined &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180
  ) {
    return { lat, lng };
  }

  // Corpus sites remain reachable even when absent from the picker.
  const id = params.get("site")?.trim();
  if (!id) return undefined;
  return (placeById(id) ?? siteById(id))?.position;
}

/**
 * The camera target in a query string, or `undefined` when it is absent or
 * unusable.
 *
 * Without the globe, a target beyond the ground of the place the page loads
 * would show empty space, so it is dropped (see `outsideCity`). When a named
 * place is unusable the target supplies the start position.
 *
 * **`Number('')` IS `0`, NOT `NaN`**, so emptiness is checked before finiteness
 * — the same trap `start-position.ts` documents, where `?lat=&lng=` opened the
 * demo in the Gulf of Guinea. All three parameters are required together: a
 * partial camera state is not a viewpoint.
 */
export function parseCameraTarget(search: string): CameraInUrl | undefined {
  const params = new URLSearchParams(search);
  const camera = readCamera(params, search);
  return camera && !outsideCity(params, search) ? camera : undefined;
}

/**
 * Where the page loads the city for a query: the usable place it names; else,
 * when it names a place that is not usable, or the globe is on,
 * the target of a usable camera; else `DEFAULT_START`. Without the globe only
 * a link that names a place falls back to its camera target: the app writes
 * camera keys into a bare address before any place key, so a reload of that
 * address would otherwise move the user to wherever the view was. With the
 * globe the view shows the target's land wherever it is, so the city belongs
 * there, also after such a reload. `warn` hears of a half coordinate pair.
 *
 * The start reader and the camera's ground limit both use this, so the limit
 * always measures from the city that actually loads.
 */
export function startPlace(
  params: URLSearchParams,
  search: string,
  warn?: (message: string) => void,
): LatLng {
  const place = parsePlace(params, warn);
  if (place !== undefined) return place;
  if (!namesPlace(params) && worldAtBoot(search) === undefined) {
    return DEFAULT_START;
  }
  return readCamera(params, search)?.target ?? DEFAULT_START;
}

/**
 * Whether the link's target lies beyond the outer ground of the city the page
 * loads ({@link startPlace}), so the camera would look at empty space. A
 * target that supplies the start is the start, and always within.
 *
 * It reads the target alone, whatever `cdist` says: a target refused for its
 * distance is still a distant one, and its angles go with it.
 */
function outsideCity(params: URLSearchParams, search: string): boolean {
  if (worldAtBoot(search) !== undefined) return false;
  const target = readTarget(params);
  if (!target) return false;
  const place = startPlace(params, search);
  return distanceMetres(place, target) > OUTER_RING.extentM;
}

/** `clat` and `clng` as a finite, in-range point, or `undefined`. */
function readTarget(params: URLSearchParams): LatLng | undefined {
  const lat = numberIn(params, "clat");
  const lng = numberIn(params, "clng");
  if (lat === undefined || lng === undefined) return undefined;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return undefined;
  return { lat, lng };
}

function readCamera(
  params: URLSearchParams,
  search: string,
): CameraInUrl | undefined {
  const target = readTarget(params);
  const distanceM = numberIn(params, "cdist");
  if (target === undefined || distanceM === undefined) return undefined;
  // A camera at or behind its own target has no viewing direction to restore,
  // and one beyond the far plane restores a view of NOTHING — see
  // `MIN_DISTANCE_M`/`MAX_DISTANCE_M` for why nothing downstream catches either.
  if (distanceM < MIN_DISTANCE_M || distanceM > maxDistanceM(search))
    return undefined;
  return { target, distanceM };
}

/** One finite parameter, or `undefined` if absent, blank or unusable. */
function numberIn(params: URLSearchParams, key: string): number | undefined {
  const raw = params.get(key);
  if (raw === null || raw.trim() === "") return undefined;
  const value = Number(raw);
  return Number.isFinite(value) ? value : undefined;
}

/** The slice of the browser's URL this module writes through. */
export interface PlaceUrl {
  /** The current query string, including the leading `?`. */
  readonly search: string;
  /** Replace the query with this one. `""` means "no query at all". */
  replace(search: string): void;
}

/**
 * Writes `place` into `url`, and does nothing when it is already there.
 *
 * THE GUARD IS NOT AN OPTIMISATION. The demo dispatches a position change on
 * every map click and every GPS fix; at the written precision, jitter under a
 * metre produces an identical string. Without the comparison the app would call
 * into the history API at GPS sample rate to write the URL it already had.
 */
export function writePlace(url: PlaceUrl, place: PlaceInUrl): void {
  const next = placeQuery(url.search, place);
  if (next === url.search) return;
  url.replace(next);
}

/** The `window` members {@link browserPlaceUrl} needs. Narrow, so tests can fake it. */
export interface PlaceUrlWindow {
  readonly location: { readonly search: string; readonly pathname: string };
  readonly history: {
    replaceState(data: unknown, unused: string, url: string): void;
  };
}

/**
 * {@link PlaceUrl} over the real browser URL.
 *
 * REPLACE, NEVER PUSH. A walk across the map is dozens of position changes;
 * pushing would fill the back stack with every step, so the back button would
 * undo the walk one click at a time instead of leaving the demo. The URL tracks
 * the current view rather than narrating how it was reached.
 */
export function browserPlaceUrl(win: PlaceUrlWindow): PlaceUrl {
  return {
    get search() {
      return win.location.search;
    },
    replace(search: string) {
      // AN EMPTY STRING IS A NO-OP FOR `replaceState`, which would silently keep
      // the old query — so "no query" has to be spelled as the path itself.
      win.history.replaceState(
        null,
        "",
        search === ""
          ? win.location.pathname
          : `${win.location.pathname}${search}`,
      );
    },
  };
}

/**
 * `href` with the sun pinned (`?date=YYYY-MM-DD&time=HH:MM`, the read-only
 * boot pins) and every other key kept: the light dialog's Copy link, so a
 * pasted pick is reproduced at the sun it was made at. Never written to the
 * address bar, which keeps DEC-R12-5 for the sun.
 */
export function sunPinnedHref(
  href: string,
  date: string,
  time: string,
): string {
  const url = new URL(href);
  url.searchParams.set("date", date);
  url.searchParams.set("time", time);
  return url.href;
}

/**
 * Whether the worker asks the static tile host first (`OSM_TILES_BASE_URL`):
 * true unless the query carries `tiles=off`. A read-only knob (see the
 * header), for comparing the host with the direct Overpass race.
 */
export function staticTilesEnabled(search: string): boolean {
  return new URLSearchParams(search).get("tiles") !== "off";
}

/**
 * Whether the 3D camera eases on after a drag (`enableDamping`): true unless
 * the query carries `damping=off`. A read-only knob (see the header) for the
 * browser suite: on a software-rendered runner the easing costs about 160
 * repaints per drag before the view is still, and a test whose claim is the
 * pose a drag ends in does not need them. The app keeps its damping.
 */
export function cameraDampingEnabled(search: string): boolean {
  return new URLSearchParams(search).get("damping") !== "off";
}

/**
 * Whether the forests boot on: true unless the query carries `forests=off`.
 * A read-only boot override (see the header): the switch changes the
 * choice, never the link, so a reload boots on unless the link says off.
 */
export function forestsAtBoot(search: string): boolean {
  return new URLSearchParams(search).get("forests") !== "off";
}

/**
 * How far a look that softens mapped building colours pulls them into itself
 * (`tagsoft`): 0 draws them as mapped, 1 gives them the look's lightness and at
 * most its colourfulness, and keeps their hue. Undefined without the key,
 * which leaves the look's own strength; a value outside 0 to 1 is ignored with
 * one warning. Read-only (see the header).
 */
export function tagSofteningAtBoot(
  search: string,
  warn: (message: string) => void = console.warn,
): number | undefined {
  const params = new URLSearchParams(search);
  const raw = params.get("tagsoft");
  if (raw === null) return undefined;
  const strength = numberIn(params, "tagsoft");
  if (strength !== undefined && strength >= 0 && strength <= 1) return strength;
  warn(`tagsoft "${raw}" ignored: it needs a number from 0 to 1`);
  return undefined;
}

/**
 * Whether the page draws the neighbour ring: the six fetch cells around the
 * loaded one, drawn after it. ON, like the forests, unless the query says
 * exactly `ring=off` (the single cell, for comparisons), so `ring=1` in an
 * older link still means on; a read-only boot key (see the header).
 *
 * WITH THE DATA SAVER IT IS OFF: the six cells are the page's largest
 * download. A link that names `ring` wins, since it was made for that view.
 */
export function ringAtBoot(search: string, dataSaver: boolean): boolean {
  const named = new URLSearchParams(search).get("ring");
  return named === null ? !dataSaver : named !== "off";
}

/**
 * Where the haze over the ground's end is complete (`hazerim`), metres from
 * the ground's centre, or undefined for the ground's own end. From the near
 * ground's reach to the far one's; anything else is ignored. For comparing
 * the two pictures from a link; read-only (see the header).
 */
export function hazeRimAtBoot(search: string): number | undefined {
  const rimM = numberIn(new URLSearchParams(search), "hazerim");
  return rimM !== undefined &&
    rimM >= TERRAIN_EXTENT_M &&
    rimM <= OUTER_RING.extentM
    ? rimM
    : undefined;
}

/**
 * Whether the page draws the land around the city out to 20 km
 * (`far-land-cycle.ts`). OFF unless the query says exactly `farland=on`; a
 * read-only boot key (see the header).
 */
export function farLandAtBoot(search: string): boolean {
  return new URLSearchParams(search).get("farland") === "on";
}

/**
 * Whether the city's sky takes the live weather (`live-weather.ts`). OFF
 * unless the query says exactly `weather=live`: the switch is what lets the
 * page ask a weather service, so nothing else may turn it on. A read-only
 * boot key (see the header).
 */
export function liveWeatherAtBoot(search: string): boolean {
  return new URLSearchParams(search).get("weather") === "live";
}

/**
 * Where the haze over that land begins (`farhaze`), metres, or undefined for
 * the shipped distance. From the ground's own end to short of the land's;
 * anything else is ignored. The view keeps the start short of the land's end
 * in any case (`BuildingView.setFarLand`). For comparing pictures from a link; read-only
 * (see the header).
 */
export function farHazeAtBoot(search: string): number | undefined {
  const fromM = numberIn(new URLSearchParams(search), "farhaze");
  return fromM !== undefined && fromM >= OUTER_RING.extentM && fromM <= 19_000
    ? fromM
    : undefined;
}

/**
 * The ground mode the page boots in: the `ground` key when it names a mode
 * (`groundModeNamed`, which also knows the retired names), else the default.
 * A key that names no mode calls `warn` once and boots the default, so a
 * mistyped link still opens. A read-only boot
 * override (see the header): the picker changes the mode, never the link.
 */
export function groundModeAtBoot(
  search: string,
  // eslint-disable-next-line no-console -- the one report of a mistyped link
  warn: (message: string) => void = console.warn,
): GroundMode {
  const value = new URLSearchParams(search).get("ground");
  if (value === null) return DEFAULT_GROUND_MODE;
  const mode = groundModeNamed(value);
  if (mode !== undefined) return mode;
  warn(
    `unknown ground mode "${value}" in the link; booting ${DEFAULT_GROUND_MODE}`,
  );
  return DEFAULT_GROUND_MODE;
}

/** A knob's number clamped to [low, high]; undefined when absent or not a number. */
function clampedKnob(
  params: URLSearchParams,
  key: string,
  low: number,
  high: number,
): number | undefined {
  const text = params.get(key);
  if (text === null || text.trim() === "") return undefined;
  const value = Number(text);
  if (!Number.isFinite(value)) return undefined;
  return Math.min(high, Math.max(low, value));
}

/** The painted ground's settings a link may tune; each absent unless set. */
export type GroundPaintKnobs = Pick<
  GroundPaintSettings,
  "octaves" | "amplitude" | "largeCellM" | "sunWeight"
>;

/** The `paintscale` values: the largest noise cell in metres. */
const PAINT_SCALES_M = [32, 128] as const;

/**
 * The painted ground's knobs: `paintoct` the octaves (1 to 3, rounded),
 * `paintamp` the mottle amplitude (0 to 0.15), `paintscale` the largest
 * cell (32 or 128 metres; another number takes the nearer of the two by
 * ratio), `paintsun` the sun term's weight (0 to 0.25). A number out of
 * range is clamped, anything else is ignored, so every value given here
 * passes `configureGroundPaint`. Read-only (see the header).
 */
export function groundPaintKnobs(search: string): GroundPaintKnobs {
  const params = new URLSearchParams(search);
  const knobs: GroundPaintKnobs = {};
  const octaves = clampedKnob(params, "paintoct", 1, 3);
  if (octaves !== undefined) knobs.octaves = Math.round(octaves);
  const amplitude = clampedKnob(params, "paintamp", 0, 0.15);
  if (amplitude !== undefined) knobs.amplitude = amplitude;
  const scale = clampedKnob(params, "paintscale", ...PAINT_SCALES_M);
  if (scale !== undefined) {
    // 64 is the geometric middle of 32 and 128.
    knobs.largeCellM = scale < 64 ? PAINT_SCALES_M[0] : PAINT_SCALES_M[1];
  }
  const sunWeight = clampedKnob(params, "paintsun", 0, 0.25);
  if (sunWeight !== undefined) knobs.sunWeight = sunWeight;
  return knobs;
}

/**
 * The pixel ratio cap without a `pr` knob on a fine pointer (a desktop): the
 * renderer's long-standing 2, as a desktop GPU pays for the pixels easily.
 */
export const DEFAULT_PIXEL_RATIO_CAP = 2;

/**
 * The pixel ratio cap without a `pr` knob on a coarse pointer (a touch
 * screen): 1.5 holds 60 fps on a 2.4-dpr phone where 2 drops to about 40,
 * with no visible difference on that phone.
 */
export const COARSE_POINTER_PIXEL_RATIO_CAP = 1.5;

/** The primary pointer's kind, `matchMedia("(pointer: coarse)")`. */
export type PointerKind = "coarse" | "fine";

/** Where a pixel ratio cap came from: the link, a coarse pointer, or neither. */
type PixelRatioCapSource = "pr" | "coarse-pointer" | "default";

/** The renderer's pixel ratio cap and where it came from. */
export interface PixelRatioCap {
  readonly cap: number;
  readonly source: PixelRatioCapSource;
}

/**
 * The renderer's pixel ratio cap: `pr` clamped to 1 to 2 on either pointer;
 * without a valid `pr`, {@link COARSE_POINTER_PIXEL_RATIO_CAP} on a coarse
 * pointer and {@link DEFAULT_PIXEL_RATIO_CAP} on a fine one. The renderer
 * draws at the smaller of the cap and the device's ratio. Read-only (see
 * the header): a phone's frame cost can be compared at 1 and 2 from a link.
 */
export function pixelRatioCap(
  search: string,
  pointer: PointerKind,
): PixelRatioCap {
  const pr = clampedKnob(new URLSearchParams(search), "pr", 1, 2);
  if (pr !== undefined) return { cap: pr, source: "pr" };
  return pointer === "coarse"
    ? { cap: COARSE_POINTER_PIXEL_RATIO_CAP, source: "coarse-pointer" }
    : { cap: DEFAULT_PIXEL_RATIO_CAP, source: "default" };
}

/** The camera angles a link pins: each one only when its key is valid. */
export interface CameraAnglesAtBoot {
  yawDeg?: number;
  pitchDeg?: number;
}

/** The tilts a link may pin, in degrees below the horizon. */
const CAMERA_PITCH_RANGE_DEG = [5, 89] as const;

/**
 * The camera's heading (`cyaw`, compass degrees, 0 north, 90 east) and tilt
 * (`cpitch`, degrees below the horizon) a link pins. Read-only (see the
 * header). Any finite heading is folded into [0, 360); a tilt outside
 * {@link CAMERA_PITCH_RANGE_DEG} is ignored, never clamped, because a
 * camera level with the ground or straight above it is a mistyped link, not
 * a view to measure. Each key works alone: the other angle keeps the view's.
 * A link whose target lies outside the city the page loads (`outsideCity`)
 * drops both, since they would turn the default view toward nothing.
 */
export function parseCameraAngles(search: string): CameraAnglesAtBoot {
  const params = new URLSearchParams(search);
  // Standalone angles still work. Only a distant target loses its angles.
  if (outsideCity(params, search)) return {};
  const angles: CameraAnglesAtBoot = {};
  const yawDeg = numberIn(params, "cyaw");
  if (yawDeg !== undefined) angles.yawDeg = normalisedYawDeg(yawDeg);
  const pitchDeg = numberIn(params, "cpitch");
  const [minPitch, maxPitch] = CAMERA_PITCH_RANGE_DEG;
  if (pitchDeg !== undefined && pitchDeg >= minPitch && pitchDeg <= maxPitch) {
    angles.pitchDeg = pitchDeg;
  }
  return angles;
}

/** The orbit lengths a link may ask for, in seconds. */
const ORBIT_SECONDS_RANGE = [5, 600] as const;

/**
 * The hands-off orbit's length in seconds (`orbit`), or undefined for none.
 * Read-only (see the header). A value outside {@link ORBIT_SECONDS_RANGE}
 * is ignored, never clamped: a spin of ten hours is a typo, and one that
 * ends at once measures nothing.
 */
export function orbitSecondsAtBoot(search: string): number | undefined {
  const seconds = numberIn(new URLSearchParams(search), "orbit");
  const [min, max] = ORBIT_SECONDS_RANGE;
  return seconds !== undefined && seconds >= min && seconds <= max
    ? seconds
    : undefined;
}

/**
 * How many seconds into the hands-off orbit the ground switches to
 * `cpu-painted` (`groundswitch`), or undefined for no switch. Read-only (see
 * the header); 0 to 600, the longest orbit, and anything else ignored. It
 * acts only with `orbit`: a switch at a time past the turn's end, or after
 * the user took the camera, never happens.
 */
export function groundSwitchSecondsAtBoot(search: string): number | undefined {
  const seconds = numberIn(new URLSearchParams(search), "groundswitch");
  return seconds !== undefined &&
    seconds >= 0 &&
    seconds <= ORBIT_SECONDS_RANGE[1]
    ? seconds
    : undefined;
}

/**
 * The globe around the city (`world`): it is there at every distance, unless
 * the link says `off` (undefined: the city alone, for tests and comparisons)
 * or `zoom` (loaded once the camera is more than 2 km from its target). Any
 * other value counts as none. Read-only (see the header).
 */
export function worldAtBoot(search: string): WorldMode | undefined {
  const value = new URLSearchParams(search).get("world");
  if (value === "off") return undefined;
  return value === "zoom" ? value : "on";
}

/**
 * `cloudshadow=<1 to 3>`: the city's clouds are smaller, drift and cast
 * shadows on it: 1 the usual, 2 lighter, 3 from larger clouds. Undefined, so
 * none, for anything else. Read once by `main.ts`, never written.
 */
export function cloudShadowAtBoot(search: string): CloudShadowLook | undefined {
  const value = new URLSearchParams(search).get("cloudshadow");
  return value === "1" ? 1 : value === "2" ? 2 : value === "3" ? 3 : undefined;
}

/**
 * `clouds=live`: the globe's clouds from today's satellite picture (fetched
 * once from a public service) instead of the fixed map. Only the exact
 * value `live` does; without it no request is made. Read once by `main.ts`,
 * never written.
 */
export function liveCloudsAtBoot(search: string): boolean {
  return new URLSearchParams(search).get("clouds") === "live";
}

/** The lengths of the run out to the whole Earth, in seconds. */
const ZOOM_RUN_SECONDS_RANGE = [20, 600] as const;

/**
 * The length in seconds of the hands-off run out to the whole Earth and back
 * (`zoomrun`), or undefined for none. Read-only (see the header); a value
 * outside {@link ZOOM_RUN_SECONDS_RANGE} is ignored, never clamped. It acts
 * only with `world`.
 */
export function zoomRunSecondsAtBoot(search: string): number | undefined {
  const seconds = numberIn(new URLSearchParams(search), "zoomrun");
  const [min, max] = ZOOM_RUN_SECONDS_RANGE;
  return seconds !== undefined && seconds >= min && seconds <= max
    ? seconds
    : undefined;
}
