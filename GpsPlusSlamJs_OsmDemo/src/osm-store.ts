/**
 * The demo's store: one state, four views.
 *
 * WHY THIS EXISTS NOW AND DID NOT BEFORE. With two write-only views and one
 * input, `main.ts` driving both imperatively was the simpler and more debuggable
 * design, and `demo-pipeline.ts` said so. Round-1 feedback added a legend, a
 * details panel, a selected cell that three views must agree on, and a
 * below-threshold toggle that changes what two of them draw. Wiring four views
 * to each other is six edges, every one of which is a place the panel can end up
 * explaining a cell the map is no longer showing. One store is four edges and no
 * ordering question.
 *
 * WHAT STAYS OUT OF IT. Raw `OsmFeature` maps, Leaflet layers, three.js objects.
 * RTK throws on non-serialisable state in development, and the merged features
 * are a `Map` — they stay in `DemoPipeline`, which is also where they are
 * cheapest to keep. The store holds scored data and ids.
 *
 * WHY THE VIEWS DO NOT IMPORT IT. Each view keeps a plain `render(...)` taking
 * the data it draws, and this module's `subscribe` calls them. A view that
 * imported the store would be untestable without one and would know about state
 * it has no business reading — the seam that makes "is the data wrong or the
 * drawing wrong?" answerable is the same seam that makes the views mockable.
 *
 * @see osm-store.ts.md
 */

// NARROW SUBPATHS, NOT THE BARREL. The framework's root export pulls in
// Leaflet (for the minimap overlay), which touches `window` at import time —
// so importing it here breaks every node-environment test that reaches the
// store, and drags a mapping library into the demo's bundle for a store
// factory. The subpaths are the published entry points for exactly this.
import {
  createOsmViewSlice,
  createSlamAppStore,
  type OsmViewState,
} from "gps-plus-slam-app-framework/state";
import { NullStorageBackend } from "gps-plus-slam-app-framework/storage";
import {
  effectiveShadowTier,
  type ShadowChoice,
  type ShadowDeviceClass,
  type ShadowTier,
} from "gps-plus-slam-app-framework/visualization/two-map-shadow-rig";
import type { GeoEvent, LatLng } from "osm-h3";

import { DEFAULT_COLOUR_SCHEME } from "./colour-schemes.js";
import {
  isLookChoice,
  TIME_OF_DAY_LOOKS,
  type LookChoice,
} from "./look-choice.js";
import { isMorningAt, lookWeightsAt } from "./look-driver.js";
import { liveWeatherReducer, type LiveWeatherState } from "./live-weather.js";
import {
  isPaintedEvening,
  PAINTED_EVENING,
  paintedWeightAt,
  type PaintedEvening,
} from "./painted-evening.js";
import type { SunPlace } from "./sun-clock.js";
import { solarPosition } from "gps-plus-slam-app-framework/geo/solar-position";
import type { DemoSnapshot } from "./demo-pipeline.js";
import { DEFAULT_GROUND_MODE, type GroundMode } from "./ground-mode.js";
import { DEFAULT_LAYERS, type LayerSet } from "./layers.js";

/** The look whose pinned weight is how much of the day there is. */
const DAY_LOOK = TIME_OF_DAY_LOOKS.indexOf("today");

/**
 * The demo's root state.
 *
 * **`osmView` is the only slice the demo WRITES**, and it is the only one named
 * here — but the store also carries the framework's `gpsData`, `gpsElements`,
 * `arElements`, `recording`, `tracking` and `trackingQuality` since the AR
 * migration. Those are read through the framework's own selectors
 * (`selectZeroReference`, `selectAlignmentMatrix`), which take the library's
 * root type, so re-declaring them here would be a second, divergable copy of a
 * shape the framework owns.
 */
export interface DemoRootState {
  readonly osmView: OsmViewState<DemoSnapshot, GeoEvent>;
  /**
   * Whether the 3D view draws ambient occlusion (the light dialog's switch).
   * A view setting, not part of the light link and not a build input:
   * switching it redraws the frame and rebuilds nothing.
   */
  readonly ambientOcclusion: boolean;
  /**
   * Whether a high sun is drawn with the calmer noon look (`noon-look.ts`) or
   * with the bright one. A view setting like the AO; it rebuilds nothing.
   */
  readonly noonLook: boolean;
  /**
   * The building shadows the user chose (`off`, `auto` or a tier); the
   * tier in effect is `selectEffectiveShadowTier`. A view setting like the
   * AO: switching it recompiles the lit programs and rebuilds nothing.
   */
  readonly cityShadows: ShadowChoice;
  /**
   * The chosen colour scheme. The demo's own reducer rather than a field of
   * the framework's `osmView` slice: the framework is published and has no
   * business naming this demo's looks, and a field there would pull every
   * framework dependant into this change.
   */
  readonly colourScheme: LookChoice;
  /**
   * Whether the city invents roofs for the buildings the map says nothing
   * about (the layer list's switch). A demo field beside `colourScheme`, for
   * the same reason: it is a build choice of this demo, not a layer.
   */
  readonly inventedRoofs: boolean;
  /**
   * Whether the forests are drawn (the World section's switch). Not a build
   * choice: the forest tiles come from their own worker calls, so the switch
   * shows or frees them without rebuilding the city.
   */
  readonly forests: boolean;
  /**
   * Whether the city paints zebra crossings and draws the mapped pedestrian
   * areas (the layer list's switch), a build choice like the roofs.
   */
  readonly markings: boolean;
  /**
   * The sun on screen: the instant and the place it is computed for (the
   * scene anchor). The time controls, the clock and the timelapse move it;
   * the view, the sun controls and the look weights follow it.
   */
  readonly sun: SunState;
  /**
   * Which driver moves the sun (`sun-driver.ts`): none (a hand, or a
   * pinned time), the real clock or the timelapse. Workflow state the sun
   * step and a re-anchor read; the driver's timers are resources and live
   * with whoever started them (`sun-follow.ts`).
   */
  readonly sunDriver: SunDriverKind;
  /**
   * The time-of-day blend's weights pinned by the link (`?lookWeights=`, a
   * test and review hook), or null: then the sun derives them. Read-only
   * after boot.
   */
  readonly lookWeightsOverride: readonly number[] | null;
  /**
   * The sun heights over which the painted light leaves (`?paintevening=`, or
   * the shipped range). Read-only after boot.
   */
  readonly paintedEvening: PaintedEvening;
  /**
   * The live weather (`weather=live`, `live-weather.ts`): its status and
   * the hour's weather for the scene. Idle without the link's switch.
   */
  readonly weather: LiveWeatherState;
  /**
   * How often the data step has failed (`fetchFailed`). The slice's error
   * phase cannot say it: a notice of another flow (`nonFatalError`) sets the
   * same phase while the load goes on. A count rather than a flag, so two
   * failures in a row are two changes and nothing has to reset it.
   */
  readonly dataFailures: number;
  /**
   * The areas of the place are drawn and the pass that brought them still
   * builds the houses. Written by the refresh cycle; a data failure and
   * another place clear it, since nothing drawn is left to complete.
   */
  readonly housesDue: boolean;
}

/** The sun on screen. */
export interface SunState {
  readonly instantMs: number;
  readonly place: SunPlace;
}

export interface CreateDemoStoreOptions {
  readonly start: LatLng;
  readonly category: string;
  /** The AO switch at boot, from the link (`?ao=off`); on when absent. */
  readonly ambientOcclusion?: boolean;
  /** The noon look at boot, from the link (`?noon=bright`); on when absent. */
  readonly noonLook?: boolean;
  /**
   * The building shadows at boot, from the link (`?cityShadows=`; a link
   * without it gives `auto`); off only when this option is omitted.
   */
  readonly cityShadows?: ShadowChoice;
  /** The scheme at boot, from the link (`?scheme=`); the default when absent. */
  readonly colourScheme?: LookChoice;
  /** The switch at boot, from the link (`?roofs=off`); on when absent. */
  readonly inventedRoofs?: boolean;
  /** The switch at boot, from the link (`?forests=off`); on when absent. */
  readonly forests?: boolean;
  /**
   * The ground mode at boot, from the link (`?ground=`, read by
   * `groundModeAtBoot`); `DEFAULT_GROUND_MODE` when absent.
   */
  readonly initialGroundMode?: GroundMode;
  /** The switch at boot, from the link (`?markings=off`); on when absent. */
  readonly markings?: boolean;
  /**
   * The layer switches at boot, from the link (`?furniture=off`);
   * `DEFAULT_LAYERS` when absent.
   */
  readonly initialLayers?: LayerSet;
  /**
   * The sun at boot; absent, the epoch at `start` (for tests that never
   * read the sun). `RangeError` for one `isSunState` refuses.
   */
  readonly sun?: SunState;
  /** The link's pinned look weights (normalised, `parseLookWeights`). */
  readonly lookWeightsOverride?: readonly number[] | null;
  /**
   * The painted light's range of sun heights, from the link
   * (`parsePaintedEvening`); `PAINTED_EVENING` when absent. `RangeError` for
   * one `isPaintedEvening` refuses.
   */
  readonly paintedEvening?: PaintedEvening | undefined;
}

const AMBIENT_OCCLUSION_CHANGED = "ambientOcclusion/changed";

/** The light dialog's AO switch. */
export function ambientOcclusionChanged(on: boolean): {
  readonly type: typeof AMBIENT_OCCLUSION_CHANGED;
  readonly payload: boolean;
} {
  return { type: AMBIENT_OCCLUSION_CHANGED, payload: on };
}

const NOON_LOOK_CHANGED = "noonLook/changed";

/** The light dialog's switch of the noon look. */
export function noonLookChanged(on: boolean): {
  readonly type: typeof NOON_LOOK_CHANGED;
  readonly payload: boolean;
} {
  return { type: NOON_LOOK_CHANGED, payload: on };
}

/** Whether a high sun is drawn with the noon look. */
export function selectNoonLook(state: DemoRootState): boolean {
  return state.noonLook;
}

/** A switch's reducer; a payload that is not a boolean is ignored. */
function switchReducer(type: string, initial: boolean) {
  return (
    state: boolean = initial,
    action: { readonly type: string; readonly payload?: unknown },
  ): boolean => {
    if (action.type !== type) return state;
    return typeof action.payload === "boolean" ? action.payload : state;
  };
}

/** Whether the 3D view draws ambient occlusion. */
export function selectAmbientOcclusion(state: DemoRootState): boolean {
  return state.ambientOcclusion;
}

const CITY_SHADOWS_CHANGED = "cityShadows/changed";
const SHADOW_CHOICES: readonly ShadowChoice[] = [
  "off",
  "auto",
  "low",
  "phone",
  "high",
];

/** The building shadows' choice (the link at boot, the light dialog after). */
export function cityShadowsChanged(choice: ShadowChoice): {
  readonly type: typeof CITY_SHADOWS_CHANGED;
  readonly payload: ShadowChoice;
} {
  return { type: CITY_SHADOWS_CHANGED, payload: choice };
}

/** The choice reducer; a payload that is not a choice is ignored. */
function cityShadowsReducer(initial: ShadowChoice) {
  return (
    state: ShadowChoice = initial,
    action: { readonly type: string; readonly payload?: unknown },
  ): ShadowChoice => {
    if (action.type !== CITY_SHADOWS_CHANGED) return state;
    const choice = SHADOW_CHOICES.find((c) => c === action.payload);
    return choice ?? state;
  };
}

/** What the user chose for the building shadows. */
export function selectCityShadows(state: DemoRootState): ShadowChoice {
  return state.cityShadows;
}

/** The building shadows' tier in effect on this device class. */
export function selectEffectiveShadowTier(
  state: DemoRootState,
  deviceClass: ShadowDeviceClass,
): ShadowTier {
  return effectiveShadowTier(state.cityShadows, deviceClass);
}

const COLOUR_SCHEME_CHANGED = "colourScheme/changed";

/** The one action of the colour-scheme reducer. */
export interface ColourSchemeChanged {
  readonly type: typeof COLOUR_SCHEME_CHANGED;
  readonly payload: LookChoice;
}

/** The dropdown's choice (or a revert of it): a scheme or the time-of-day blend. */
export function colourSchemeChanged(name: LookChoice): ColourSchemeChanged {
  return { type: COLOUR_SCHEME_CHANGED, payload: name };
}

/**
 * The colour-scheme reducer, starting at `initial`. A payload that is not a
 * scheme name or the time-of-day blend is ignored (the state stays), so
 * nothing outside the table can reach the worker's build key.
 */
function colourSchemeReducer(initial: LookChoice) {
  return (
    state: LookChoice = initial,
    action: { readonly type: string; readonly payload?: unknown },
  ): LookChoice => {
    if (action.type !== COLOUR_SCHEME_CHANGED) return state;
    return isLookChoice(action.payload) ? action.payload : state;
  };
}

/** The chosen look: a colour scheme, or the time-of-day blend. */
export function selectColourScheme(state: DemoRootState): LookChoice {
  return state.colourScheme;
}

const INVENTED_ROOFS_CHANGED = "inventedRoofs/changed";

/** The invented-roofs switch's choice (or a revert of it). */
export function inventedRoofsChanged(on: boolean): {
  readonly type: typeof INVENTED_ROOFS_CHANGED;
  readonly payload: boolean;
} {
  return { type: INVENTED_ROOFS_CHANGED, payload: on };
}

/**
 * The reducer of one yes or no (the roofs, the markings, the forests, whether
 * houses are due); a payload that is not a boolean is ignored.
 */
function booleanChoiceReducer(type: string, initial: boolean) {
  return (
    state: boolean = initial,
    action: { readonly type: string; readonly payload?: unknown },
  ): boolean => {
    if (action.type !== type) return state;
    return typeof action.payload === "boolean" ? action.payload : state;
  };
}

/** Whether the city invents roofs. */
export function selectInventedRoofs(state: DemoRootState): boolean {
  return state.inventedRoofs;
}

const FORESTS_CHANGED = "forests/changed";

/** The forests switch's choice (or a revert of it). */
export function forestsChanged(on: boolean): {
  readonly type: typeof FORESTS_CHANGED;
  readonly payload: boolean;
} {
  return { type: FORESTS_CHANGED, payload: on };
}

/** Whether the forests are drawn. */
export function selectForests(state: DemoRootState): boolean {
  return state.forests;
}

const MARKINGS_CHANGED = "markings/changed";

/** The zebras-and-pedestrian-areas switch's choice (or a revert of it). */
export function markingsChanged(on: boolean): {
  readonly type: typeof MARKINGS_CHANGED;
  readonly payload: boolean;
} {
  return { type: MARKINGS_CHANGED, payload: on };
}

/** Whether the city paints zebras and draws the pedestrian areas. */
export function selectMarkings(state: DemoRootState): boolean {
  return state.markings;
}

const SUN_MOVED = "sun/moved";
const SUN_PLACE_MOVED = "sun/placeMoved";

/** The sun moved in time at the same place (the time controls, the clock, the timelapse). */
export function sunMoved(instantMs: number): {
  readonly type: typeof SUN_MOVED;
  readonly payload: number;
} {
  return { type: SUN_MOVED, payload: instantMs };
}

/** The sun moved to another place, and to `instantMs` there (a re-anchor keeps its phase). */
export function sunPlaceMoved(
  place: SunPlace,
  instantMs: number,
): {
  readonly type: typeof SUN_PLACE_MOVED;
  readonly payload: SunState;
} {
  return { type: SUN_PLACE_MOVED, payload: { instantMs, place } };
}

/** Whether a value is a sun the clock can show: a finite instant at a real place. */
function isSunState(value: unknown): value is SunState {
  if (typeof value !== "object" || value === null) return false;
  const { instantMs, place } = value as Partial<SunState>;
  return (
    typeof instantMs === "number" &&
    Number.isFinite(instantMs) &&
    typeof place === "object" &&
    place !== null &&
    typeof place.lat === "number" &&
    typeof place.lng === "number" &&
    Math.abs(place.lat) <= 90 &&
    Number.isFinite(place.lng)
  );
}

/** The sun reducer; a payload that is not a valid instant or sun is ignored. */
function sunReducer(initial: SunState) {
  return (
    state: SunState = initial,
    action: { readonly type: string; readonly payload?: unknown },
  ): SunState => {
    if (action.type === SUN_MOVED) {
      const ms = action.payload;
      return typeof ms === "number" && Number.isFinite(ms)
        ? ms === state.instantMs
          ? state
          : { ...state, instantMs: ms }
        : state;
    }
    if (action.type === SUN_PLACE_MOVED) {
      return isSunState(action.payload)
        ? {
            instantMs: action.payload.instantMs,
            place: {
              lat: action.payload.place.lat,
              lng: action.payload.place.lng,
            },
          }
        : state;
    }
    return state;
  };
}

/** The sun on screen. */
export function selectSun(state: DemoRootState): SunState {
  return state.sun;
}

/** Which driver moves the sun. */
export type SunDriverKind = "none" | "clock" | "timelapse";

const SUN_DRIVER_KINDS: readonly SunDriverKind[] = [
  "none",
  "clock",
  "timelapse",
];
const SUN_DRIVER_CHANGED = "sunDriver/changed";

/** A driver started, or the running one stopped (`"none"`). */
export function sunDriverChanged(kind: SunDriverKind): {
  readonly type: typeof SUN_DRIVER_CHANGED;
  readonly payload: SunDriverKind;
} {
  return { type: SUN_DRIVER_CHANGED, payload: kind };
}

/** The driver reducer; a kind it does not know is ignored. */
function sunDriverReducer(
  state: SunDriverKind = "none",
  action: { readonly type: string; readonly payload?: unknown },
): SunDriverKind {
  if (action.type !== SUN_DRIVER_CHANGED) return state;
  const kind = SUN_DRIVER_KINDS.find((k) => k === action.payload);
  return kind ?? state;
}

/** Which driver moves the sun now. */
export function selectSunDriver(state: DemoRootState): SunDriverKind {
  return state.sunDriver;
}

/**
 * The time-of-day blend's look weights for the sun on screen
 * (`look-driver.ts`), or the link's pinned ones. Always defined: whether
 * the city wears them is the drawn mesh's scheme's business (a build of
 * another scheme ignores them, AR's included). The painted scheme takes its
 * light's share from its own range of sun heights, and from these only when
 * the link pins them (`selectPaintedWeight`).
 *
 * MEMOISED on the instant, the place and the pin, so every subscriber sees
 * the same frozen list until the sun moves, and a subscriber can compare by
 * reference. A cache of derived data, not state.
 */
export const selectLookWeights: (state: DemoRootState) => readonly number[] =
  (() => {
    let last:
      | {
          readonly sun: SunState;
          readonly override: readonly number[] | null;
          readonly weights: readonly number[];
        }
      | undefined;
    return (state: DemoRootState) => {
      const sun = selectSun(state);
      const override = state.lookWeightsOverride;
      if (
        last !== undefined &&
        last.sun === sun &&
        last.override === override
      ) {
        return last.weights;
      }
      const weights =
        override ??
        lookWeightsAt(
          sunElevationDeg(sun),
          isMorningAt(sun.instantMs, sun.place.lng),
        );
      // Equal weights keep their reference: a sun step inside a plateau
      // (all golden, all blue) recolours nothing.
      const kept =
        last !== undefined &&
        last.weights.length === weights.length &&
        last.weights.every((w, k) => w === weights[k])
          ? last.weights
          : weights;
      last = { sun, override, weights: kept };
      return kept;
    };
  })();

/** How high the sun stands, in degrees. */
function sunElevationDeg(sun: SunState): number {
  const { lat, lng } = sun.place;
  return (solarPosition(sun.instantMs, lat, lng).elevationRad * 180) / Math.PI;
}

/**
 * The painted light's share at the sun's height, in [0, 1]
 * (`paintedWeightAt`). Look weights pinned by the link decide it too: the
 * day look's weight is then the share.
 */
export function selectPaintedWeight(state: DemoRootState): number {
  return (
    state.lookWeightsOverride?.[DAY_LOOK] ??
    paintedWeightAt(sunElevationDeg(selectSun(state)), state.paintedEvening)
  );
}

const HOUSES_DUE_CHANGED = "housesDue/changed";

/** A pass brought the areas and still builds the houses, or it is done. */
export function housesDueChanged(due: boolean): {
  readonly type: typeof HOUSES_DUE_CHANGED;
  readonly payload: boolean;
} {
  return { type: HOUSES_DUE_CHANGED, payload: due };
}

/** Whether the houses of the drawn areas are still being built. */
export function selectHousesDue(state: DemoRootState): boolean {
  return state.housesDue;
}

/** How often the data step has failed; a notice of another flow never counts. */
export function selectDataFailures(state: DemoRootState): number {
  return state.dataFailures;
}

/**
 * The layer set, narrowed back to the demo's own union.
 *
 * The slice stores it structurally as `Record<string, boolean>` because the
 * framework is published and cannot name an OSM type (DEC-R2-18). This is the one
 * place the two meet.
 *
 * NO CAST IS NEEDED, and that is worth knowing rather than rediscovering: an index
 * signature over `string` already satisfies every specific key, so
 * `Record<string, boolean>` is assignable to `Record<LayerKind, boolean>` directly.
 * The safety comes from the write side instead — `toggleLayer` is exhaustive over
 * the union by construction, and `parseLayers` discards names it does not know, so
 * a key outside the union can never enter the store.
 */
export function selectLayers(state: DemoRootState): LayerSet {
  return selectOsmView(state).layers;
}

/** The slice's state, from the root. The one place the mount key is named. */
export function selectOsmView(
  state: DemoRootState,
): OsmViewState<DemoSnapshot, GeoEvent> {
  return state.osmView;
}

/**
 * Replaces the snapshot with a one-line summary before devtools sees it.
 *
 * The snapshot is ~931 cells each carrying a provenance record, and devtools
 * serialises the WHOLE state on every action. Left in, it is comfortably the
 * slowest thing in the app — and it is also the least useful thing to read in a
 * devtools pane, where "931 cells" answers the question the expanded tree does
 * not. The framework's own store sanitises for the same reason.
 *
 * The two casts are the devtools API's doing: its `stateSanitizer` is typed
 * `<S>(state: S) => S`, i.e. "return the same type you were given", which no
 * sanitiser can honestly satisfy — replacing a field with a summary string is
 * the entire job. The narrowing is safe because this store has exactly one
 * reducer and this function is only ever given its root.
 */
export function summariseSnapshot<S>(state: S): S {
  const root = state as DemoRootState;
  const snapshot = root.osmView?.snapshot;
  return {
    ...root,
    osmView: {
      ...root.osmView,
      snapshot:
        snapshot === undefined
          ? undefined
          : // `cellCount`, NOT `cells.length` (round 10, stage B). The array is
            // omitted from the snapshot whenever the `cells` layer is off, which
            // is the shipped default — so `cells.length` reads 0 for every real
            // snapshot while the status line reports thousands. A summariser
            // exists precisely to say how big the thing is, and that one would
            // have said zero forever. Raised in review on #254.
            `«${snapshot.cellCount} cells, ${snapshot.regions.length} regions»`,
    },
  } as S;
}

/** The boot sun from the options, validated: RangeError for a bad one. */
function bootSunOf(options: CreateDemoStoreOptions): SunState {
  const sun: SunState = options.sun ?? {
    instantMs: 0,
    place: { lat: options.start.lat, lng: options.start.lng },
  };
  if (!isSunState(sun)) {
    throw new RangeError("the boot sun needs a finite instant at a real place");
  }
  return sun;
}

/** The pinned look weights from the options, validated: RangeError for bad ones. */
function lookWeightsOverrideOf(
  options: CreateDemoStoreOptions,
): readonly number[] | null {
  const override = options.lookWeightsOverride ?? null;
  if (
    override !== null &&
    (override.length !== TIME_OF_DAY_LOOKS.length ||
      !override.every((w) => Number.isFinite(w) && w >= 0))
  ) {
    throw new RangeError(
      `pinned look weights need ${TIME_OF_DAY_LOOKS.length} finite values >= 0`,
    );
  }
  return override;
}

/** The painted light's range from the options, validated: RangeError for a bad one. */
function paintedEveningOf(options: CreateDemoStoreOptions): PaintedEvening {
  const range = options.paintedEvening ?? PAINTED_EVENING;
  if (!isPaintedEvening(range)) {
    throw new RangeError(
      `painted evening ${range.highDeg} to ${range.lowDeg} is not a range of sun heights`,
    );
  }
  return range;
}

/**
 * Builds the store, its action creators and a change-only subscriber.
 *
 * **Backed by the framework's `createSlamAppStore` since AR milestone 1**, so
 * the library's GPS/AR reducers are present for the alignment wiring to read.
 * The demo dispatches none of them itself; AR mode does.
 */
export function createDemoStore(options: CreateDemoStoreOptions) {
  const sun = bootSunOf(options);
  const override = lookWeightsOverrideOf(options);
  const paintedEvening = paintedEveningOf(options);
  const housesDue = booleanChoiceReducer(HOUSES_DUE_CHANGED, false);
  const slice = createOsmViewSlice<DemoSnapshot, GeoEvent>({
    initialPosition: options.start,
    initialCategory: options.category,
    initialLayers: options.initialLayers ?? DEFAULT_LAYERS,
    // The picker names its own modes; the slice only stores the string (W11).
    initialGroundMode: options.initialGroundMode ?? DEFAULT_GROUND_MODE,
  });

  /**
   * THE FRAMEWORK'S FACTORY, not a bare `configureStore` (AR milestone 1).
   *
   * The comment this replaces said switching was "a one-line change… the slice
   * is identical either way". The SLICE is; the MIDDLEWARE was not. Until
   * 2026-08-12 the factory hardcoded its dev-check exemptions to the
   * framework's own `tracking` slice with no consumer hook, so adopting it
   * meant either paying the 71 ms scan documented below on every dispatch or
   * turning every dev check off. The factory now APPENDS caller-supplied
   * exemptions to its own, which is what makes this migration honest rather
   * than a silent regression.
   *
   * WHY MIGRATE AT ALL: AR mode reads the framework's GPS state. The origin
   * comes from `selectZeroReference`, and `enableArWorldGroupAlignment`
   * subscribes to the alignment matrix — neither exists in a store holding
   * only this demo's view slice.
   */
  const store = createSlamAppStore({
    // NOTHING IS PERSISTED BY THIS DEMO. The backend bridges Redux actions to
    // durable storage for recording sessions; this demo records nothing, and a
    // real backend here would start writing GPS actions to OPFS behind the
    // user's back.
    storageBackend: new NullStorageBackend(),
    extraReducers: {
      osmView: slice.reducer,
      ambientOcclusion: switchReducer(
        AMBIENT_OCCLUSION_CHANGED,
        options.ambientOcclusion ?? true,
      ),
      noonLook: switchReducer(NOON_LOOK_CHANGED, options.noonLook ?? true),
      cityShadows: cityShadowsReducer(options.cityShadows ?? "off"),
      colourScheme: colourSchemeReducer(
        options.colourScheme ?? DEFAULT_COLOUR_SCHEME,
      ),
      inventedRoofs: booleanChoiceReducer(
        INVENTED_ROOFS_CHANGED,
        options.inventedRoofs ?? true,
      ),
      markings: booleanChoiceReducer(
        MARKINGS_CHANGED,
        options.markings ?? true,
      ),
      forests: booleanChoiceReducer(FORESTS_CHANGED, options.forests ?? true),
      sun: sunReducer(sun),
      sunDriver: sunDriverReducer,
      lookWeightsOverride: (
        state: readonly number[] | null = override,
      ): readonly number[] | null => state,
      paintedEvening: (state: PaintedEvening = paintedEvening) => state,
      weather: liveWeatherReducer,
      dataFailures: (
        state: number = 0,
        action: { readonly type: string },
      ): number =>
        action.type === slice.actions.fetchFailed.type ? state + 1 : state,
      housesDue: (
        state: boolean | undefined,
        action: { readonly type: string; readonly payload?: unknown },
      ): boolean =>
        action.type === slice.actions.fetchFailed.type ||
        action.type === slice.actions.placeChanged.type
          ? false
          : housesDue(state, action),
    },
    // RESTORED AFTER THE MIGRATION DROPPED IT. The old bare store passed this
    // as ; the factory hardcoded its own and had no
    // hook, so for one commit devtools deep-walked the whole ~931-cell snapshot
    // TWICE per dispatch (state and action) -- reintroducing the 71 ms cost
    // documented below through the other channel, in the same change that
    // carefully preserved it for the serialisable check. The factory now
    // COMPOSES this with its own sanitizer rather than replacing it.
    devToolsStateSanitizer: summariseSnapshot,
    /**
     * The snapshot is exempt from the deep serialisability scan.
     *
     * MEASURED, not assumed: with it included, RTK logged
     * "SerializableStateInvariantMiddleware took 71ms, more than the warning
     * threshold of 32ms" on every action — it walks ~931 cells and their
     * provenance records twice per dispatch, in development, which is exactly
     * when someone is trying to judge whether the app feels fast.
     *
     * Nothing is given up. The guarantee moves from a runtime scan to a test:
     * `demo-pipeline.test.ts` drives the real producer and asserts the
     * snapshot it emits survives a JSON round-trip, and the framework slice
     * has the same property over arbitrary action sequences. A `Map` sneaking
     * into the snapshot fails a gate there instead of printing a
     * `console.error` nobody reads.
     *
     * The pointer matters: the round-trip assertion lived in
     * `osm-store.test.ts` for one commit before moving, and the test left
     * behind there deliberately no longer guards the snapshot — it covers the
     * REST of the state, which is still scanned.
     *
     * THE STATE PATH IS ONLY HALF OF IT: the middleware scans the dispatched
     * ACTION too, and `snapshotReady` carries the same ~931 cells as its
     * payload. Excluding the state alone left the per-dispatch scan exactly
     * where it was on every refresh. Taken from the action creator rather than
     * spelled out, so a slice rename cannot silently stop matching.
     */
    serializableIgnoredPaths: ["osmView.snapshot"],
    serializableIgnoredActions: [slice.actions.snapshotReady.type],
    immutableIgnoredPaths: ["osmView.snapshot"],
  });

  /**
   * Calls `onChange` when `select`'s result changes by reference.
   *
   * Reference equality, not deep equality: every producer here returns a fresh
   * object per refresh and the same object otherwise, so `!==` is both correct
   * and free. Deep-comparing ~931 cells to decide whether to redraw them would
   * cost more than the redraw.
   */
  function subscribe<T>(
    select: (view: OsmViewState<DemoSnapshot, GeoEvent>) => T,
    onChange: (current: T, previous: T | undefined) => void,
  ): () => void {
    let previous = select(selectOsmView(store.getState()));
    return store.subscribe(() => {
      const current = select(selectOsmView(store.getState()));
      if (current === previous) return;
      const before = previous;
      previous = current;
      onChange(current, before);
    });
  }

  /**
   * Calls `onFailed` on every data failure, and never on a notice of another
   * flow. Returns an unsubscribe function.
   */
  function onDataFailed(onFailed: () => void): () => void {
    let previous = selectDataFailures(store.getState());
    return store.subscribe(() => {
      const current = selectDataFailures(store.getState());
      if (current === previous) return;
      previous = current;
      onFailed();
    });
  }

  return { store, actions: slice.actions, subscribe, onDataFailed };
}

export type DemoStore = ReturnType<typeof createDemoStore>;
