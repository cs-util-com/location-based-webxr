/**
 * App shell: builds the store, the pipeline and the views, and wires them.
 *
 * DELIBERATELY THIN, AND NOW THINNER. Everything that can be wrong in an
 * interesting way lives in `demo-pipeline.ts` (data), `refresh-cycle.ts` (the
 * async cycle and its two failure kinds), `osm-store.ts` (shared state) and
 * `heat-colours.ts` (presentation of an unbounded quantity) — all pure, all
 * unit-tested. This file is DOM plumbing, and it is short on purpose: when the
 * demo misbehaves, the question should be answerable without reading it.
 *
 * WHAT CHANGED WITH THE STORE. The views used to be driven imperatively from one
 * `doRefresh`, in a fixed order, inside one `try`. They are now subscribers:
 * nothing here decides who draws first, and each view's failure is reported as
 * its own rather than as "the refresh failed" (see `refresh-cycle.ts`).
 *
 * WHAT THIS DEMO IS FOR — three questions no test suite can answer, and one it
 * can only answer on real data:
 *
 * 1. Is `AFFORDANCE_RES = 13` (4.09 m edge) the right grain? Too coarse and a
 *    footpath vanishes; too fine and the grid is noise.
 * 2. Are the unbounded scores practically thresholdable? See `heat-colours.ts`.
 * 3. Do regions land in the right PLACES? The arithmetic has been verified
 *    against the C# oracle; the geography has not.
 * 4. Does the mesh layer produce sane buildings from real footprints?
 *
 * @see main.ts.md
 */

import "./monitor-start.js";
import { cellToLatLng, greatCircleDistance, UNITS } from "h3-js";
import {
  describeGeoid,
  enuFrameAt,
  type RacingProviderStats,
  type GeoidModel,
  type LatLng,
} from "osm-h3";

import { DEM_ATTRIBUTION_ENTRIES } from "./dem-provider.js";
import { pickDefaultCategory } from "./default-category.js";
import { type DemoSnapshot } from "./demo-pipeline.js";
import { parseStartPosition } from "./start-position.js";
import {
  orbitBesideGlobe,
  startOrbitAfterBoot,
  startWorldAfterLoad,
  startWoodsOverAfterLoad,
  type BootOrbit,
  type FirstLoad,
} from "./boot-orbit.js";
import { createForestSettledQueue } from "./forest-settled.js";
import {
  browserPlaceUrl,
  cameraDampingEnabled,
  orbitSecondsAtBoot,
  worldShownAtBoot,
  liveCloudsAtBoot,
  cloudsBeforeAtBoot,
  zoomRunSecondsAtBoot,
  groundSwitchSecondsAtBoot,
  parseCameraAngles,
  cityDistanceM,
  distanceToWriteM,
  waitsForGlobe,
  parseCameraTarget,
  staticTilesEnabled,
  sunPinnedHref,
  tagSofteningAtBoot,
  writeCamera,
  writeLight,
  writeScheme,
  writePlace,
  forestsAtBoot,
  cloudShadowAtBoot,
  hazeRimAtBoot,
  liveWeatherAtBoot,
  ringAtBoot,
  waterLookAtBoot,
  groundModeAtBoot,
  groundPaintKnobs,
  pixelRatioCap,
} from "./url-state.js";
import { cityDetailAtBoot, cityDetailInAr } from "./city-detail.js";
import { createLightDialog } from "./light-dialog.js";
import {
  followLiveWeather,
  selectWeatherLook,
  weatherCreditEntries,
} from "./live-weather.js";
import {
  applyLightOrFallback,
  describeLightCopy,
  lightDefaultsFor,
  parseLightLink,
  serializeLightSettings,
} from "./light-settings.js";
import { chooseSunDriver, clockInstant, timelapseSpan } from "./sun-driver.js";
import { createSunFollow } from "./sun-follow.js";
import { describeDrawCost } from "gps-plus-slam-app-framework/utils/draw-cost";
import { fallbackBuildingsNote } from "./fallback-note.js";
import { readWoodsKnobs } from "./woods-readout.js";
import { createForestLayer } from "osm-h3/three";
import { OUTER_RING } from "./worker/outer-heights.js";
import {
  attachForestsSwitch,
  createTreeCountFollower,
  forestTreesNote,
} from "./forests-switch.js";
import {
  describeGeoEvent,
  geoEventButtonLabel,
  geoEventReadout,
} from "./event-label.js";
import { describeExtent } from "./fetch-extent.js";
import { probeImmersiveArSupport } from "gps-plus-slam-app-framework/ar";
import { setZeroPos } from "gps-plus-slam-app-framework/state";
// LOG-ONLY, and inert in this app today (owner decision, 2026-08-23). The
// measurements below are dispatched so a RECORDING can be asked about them
// later; this demo builds its store with a `NullStorageBackend` and records
// nothing, so they are dropped until that changes. Shipped anyway so nothing
// else has to be built the day it does -- see `diagnostics-action.ts`.
import { recordDiagnostic } from "gps-plus-slam-app-framework/state";
// `nowEpochMs`, NOT the frame clock and not `nowMs`: a note read back out of a
// recording months later needs an absolute timeline, and the durations it
// carries are already measured on whichever clock produced them.
import { nowEpochMs } from "./monotonic-clock.js";
// The eight that together mean "the compass has this much say, under these
// experimental conditions" — see `compass-influence.ts` for why silencing it is
// not one setting, and why the last four exist at all.
import {
  setColdStartOverrideEnabled,
  setCompassRotationPriorEnabled,
  setCompassVoteWeight,
  setCompassTrustGateMode,
  setCompassPairSelectionEnabled,
  setCompassTrustAgreeToleranceDeg,
  setCompassWebXRConsistencyEnabled,
} from "gps-plus-slam-app-framework/state";
import { selectZeroReference } from "gps-plus-slam-app-framework/state";

import { arButtonState, type ArSupport } from "./ar-button-state.js";
import {
  arPressAction,
  shouldOfferAr,
  type ArPressAction,
} from "./ar-entry.js";
import { startArMode, type ArMode } from "./ar-mode.js";
import { autoElevationEnabled } from "./ar-elevation-auto.js";
import { shadowCheckEnabled, sunShadowEnabled } from "./ar-sun-shadow.js";
import { followCityShadows, parseCityShadows } from "./city-shadows.js";
import { effectiveShadowTier } from "gps-plus-slam-app-framework/visualization/two-map-shadow-rig";
import { startArWalk, type ArWalk } from "./ar-walk-controller.js";
import { createArToast } from "./ar-toast.js";
import { createToast } from "gps-plus-slam-app-framework/utils/toast-core";
import { guardSlidersIn } from "gps-plus-slam-app-framework/utils/slider-scroll-guard";
import { createLoadingAnnouncer } from "./loading-announcer.js";
import { createLoadingOverlay } from "./loading-overlay.js";
import { canEnterAr, terrainReadout } from "./ar-origin.js";
import { createGeoEventCycle } from "./geo-event-cycle.js";
import { GeoEventPicker } from "./geo-event-picker.js";
import { describeGeoEventStats } from "./geo-event-stats.js";
import { describeClickSummary, describeClickTimings } from "./click-timings.js";
import {
  DEFAULT_CELL_PRESET,
  cellPreset,
  needsMeshRebuild,
  nextCellPreset,
} from "./cell-presets.js";
import { HotkeyRegistry } from "./hotkeys.js";
import { MapView } from "./map-view.js";
import { LegendView } from "./legend-view.js";
import { DetailsPanel } from "./details-panel.js";
import { summariseRegion } from "./region-summary.js";
import L from "leaflet";
import { LocateControl } from "./locate-control.js";
import { createGpsRegistration, toGpsPosition } from "./gps-registration.js";
// THE FRAMEWORK CALLS THE REGISTRATION LOOP NEEDS. Narrow subpaths, not the
// barrel — `osm-store.ts` and `ar-mode.ts` both carry the note about the root
// export pulling in Leaflet at import time.
import { getCurrentArPose } from "gps-plus-slam-app-framework/ar";
import {
  createGpsPositionHandler,
  endSession,
  startSession,
  updateDeviceOrientation,
} from "gps-plus-slam-app-framework/state";
import {
  requestDeviceOrientationPermission,
  startAbsoluteOrientationWatch,
  startOrientationWatch,
  stopAbsoluteOrientationWatch,
  stopOrientationWatch,
} from "gps-plus-slam-app-framework/sensors";
import { attachSheetDrag } from "./sheet-drag.js";
import { EMPTY_CELL_MESH } from "./cell-mesh.js";
import { createCellMeshCycle } from "./cell-mesh-cycle.js";
import {
  heightfieldFrom,
  TERRAIN_EXTENT_M,
  type Heightfield,
  type HeightfieldData,
} from "osm-h3";
import { savesData } from "./data-saver.js";
import { createCityArrival } from "./city-arrival.js";
import { createTerrainCycle } from "./terrain-cycle.js";
import { HEIGHTS_MISSING_NOTICE } from "./terrain-note.js";
import { questBeaconPlacements } from "./quest-beacon-placement.js";
import { fixedScale, heatColour } from "./heat-colours.js";
import {
  BuildingView,
  CAMERA_VFOV_DEG,
  TERRAIN_SPACING_M,
  type BuildingStats,
  type CameraView,
} from "./building-view.js";
import { renderDistanceFor } from "./render-distance.js";
import { createMapDragLatch } from "./map-drag-latch.js";
import { cameraDistanceForZoom } from "./map-zoom-to-camera.js";
import { throttle } from "./throttle.js";
import { attachBusyMark, attachHudPanels } from "./hud-panels.js";
import { createAgentCycle } from "./agent-cycle.js";
import { createExplainCycle } from "./explain-cycle.js";
import { ROUTE_LIFT_M } from "./layer-order.js";
import { latestOnly } from "./latest-only.js";
import { fetchLandAhead } from "./world-land-ahead.js";
import { createWorldTrial, type WorldTrial } from "./world-trial.js";
import {
  createNightBase,
  nightBaseAtBoot,
  type NightBase,
} from "./night-base.js";
import { createNightStreets, streetLightAtBoot } from "./night-streets.js";
import {
  citySeasonAtBoot,
  createCitySeason,
  type CitySeason,
} from "./city-season.js";
import {
  createCitySurroundings,
  surroundingsAtBoot,
  type CitySurroundings,
} from "./city-surroundings.js";
import type { ScenePoint } from "./pick.js";
import { scenePathOf } from "./route-path.js";
import {
  GROUND_MODES,
  groundModeLabel,
  groundAppearance,
  groundStrategy,
  parseGroundMode,
} from "./ground-mode.js";
import { attachLayerToggles, withLayerBusy } from "./layer-toggles.js";
import { attachSitePicker } from "./site-picker.js";
import { sayWhenSlow } from "./slow-start.js";
import { CITY_LIST_CREDIT, citySearch, visitorCity } from "./visitor-start.js";
import {
  DEFAULT_LAYERS,
  isLayerEnabled,
  layersNeedingData,
  toggleLayer,
  type LayerSet,
} from "./layers.js";
import { meshLayerSelection, wantsAnyMeshLayer } from "./mesh-layers.js";
import {
  ambientOcclusionChanged,
  colourSchemeChanged,
  createDemoStore,
  inventedRoofsChanged,
  markingsChanged,
  forestsChanged,
  selectAmbientOcclusion,
  selectCityShadows,
  cityShadowsChanged,
  selectColourScheme,
  selectInventedRoofs,
  selectMarkings,
  selectForests,
  selectHousesDue,
  selectLayers,
  selectOsmView,
  selectSun,
} from "./osm-store.js";
import {
  lookLinkValue,
  parseLookWeights,
  resolveLook,
  resolveLookChoice,
} from "./look-choice.js";
import { parsePaintedEvening } from "./painted-evening.js";
import { attachColourSchemeSwitch } from "./colour-scheme-switch.js";
import { attachBuildChoiceSwitch } from "./build-choice-switch.js";
import { attachInventedRoofsSwitch } from "./invented-roofs-switch.js";
import {
  createRefreshCycle,
  isFinalRing,
  renderSafely,
} from "./refresh-cycle.js";
import { createAnchorHolder } from "./scene-anchor.js";
import {
  bootInstant,
  formatSolarClock,
  formatSunReadout,
  instantAt,
  instantToSlider,
  sliderToInstant,
  viewerToday,
  moveToDate,
  parseSolarTime,
  parseSunDate,
  stepSun as stepSunClock,
  sunDateOf,
  type SunPlace,
} from "./sun-clock.js";
import { createCityLoop } from "./city-loop.js";
import {
  failedBuildError,
  reportFailedBuild,
  reportFailure,
} from "./failure-log.js";
import { createErrorNotices } from "./error-notices.js";
import type { SunAngles } from "./sun-position.js";
import type {
  CityPlacement,
  CityUpdate,
  MeshBuildChoices,
  UpdateResult,
  WorkerNotice,
} from "./worker/protocol.js";
import {
  applyCityUpdate,
  cityTroubleNote,
  drawnKeys,
  EMPTY_CITY,
  fallbackBuildingsOf,
  inFrame,
  partShift,
  placedCity,
  sameDrawing,
  wholeCityPart,
  withoutAnswer,
  withoutTrouble,
  type HeldCity,
} from "./held-city.js";
import {
  busyThen,
  createRingFollowUp,
  createRingForestWatch,
  ringPaneState,
  type RingFollowUp,
} from "./ring-follow-up.js";
import { ringFlower } from "./worker/cell-order.js";
import type { RingStatus } from "./worker/ring-cells.js";
import workerUrl from "./worker/demo-worker.ts?worker&url";
import { createRpcClient } from "./worker/rpc-client.js";
import { startWorker } from "./worker/worker-start.js";
import { workerReportName } from "gps-plus-slam-app-framework/utils/app-monitor";
import { solarPosition } from "gps-plus-slam-app-framework/geo/solar-position";
import { indexedDbKeyValueStore } from "gps-plus-slam-app-framework/storage/key-value-db";
import { createWeatherSource } from "gps-plus-slam-app-framework/weather";

/** The sun's angles at an instant and a place. */
function sunAnglesAt(ms: number, place: SunPlace): SunAngles {
  const p = solarPosition(ms, place.lat, place.lng);
  return { elevationRad: p.elevationRad, azimuthRad: p.azimuthRad };
}

const pad2 = (n: number) => String(n).padStart(2, "0");

const el = <T extends HTMLElement>(id: string): T => {
  const found = document.getElementById(id);
  if (found === null) throw new Error(`Missing #${id} in index.html`);
  return found as T;
};

/**
 * The worker, and everything expensive with it.
 *
 * `new URL(..., import.meta.url)` is the form Vite understands natively, so this
 * adds no bundler configuration. The data source, the OPFS tile store, the rule
 * table, the affordance index, the mesh build and the DEM sampling all live on
 * the other side of it now — see `worker/demo-worker.ts` for why each one had to
 * move, and note that OPFS is available in workers (with better APIs than on the
 * main thread), so the tile cache moved with the fetching rather than staying
 * behind.
 */
function createWorkerClient(
  onFatal: (message: string) => void,
  onNotice: (notice: WorkerNotice) => void,
) {
  return createRpcClient(
    startWorker((again) => {
      // ANOTHER ADDRESS for the second request: the browser would let one for
      // the same address wait for the first's answer.
      const mark = workerUrl.includes("?") ? "&again" : "?again";
      return new Worker(again ? workerUrl + mark : workerUrl, {
        type: "module",
        name: workerReportName(),
      });
    }, onFatal),
    { onNotice },
  );
}

async function main(): Promise<void> {
  // BEFORE ANYTHING READS THE ADDRESS: a page opened without a place starts
  // over the larger city nearest to the visitor.
  const near = await visitorCity(window.location.search, {
    fetch: (url, init) => fetch(url, init),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
  if (near !== undefined) {
    browserPlaceUrl(window).replace(citySearch(window.location.search, near));
  }
  // Every slider on the page, including the ones the light dialog and the AR
  // compass control build at runtime: a vertical swipe that starts on one
  // scrolls instead of editing it (owner report 2026-09-30).
  guardSlidersIn(document);
  const status = el("status");
  const categorySelect = el<HTMLSelectElement>("category");
  const showBelow = el<HTMLInputElement>("show-below");
  // The label around it, handed to `attachLayerToggles` as an affordance-group
  // extra (DEC-R6b-5) so the checkbox lives inside the block it belongs to.
  const showBelowLabel = el("show-below-label");

  status.textContent = "Loading the rule table…";

  /**
   * The loading channel: an overlay CENTRED ON THE 3D SCENE, not a toast.
   *
   * It was a second `createToast` in the page's bottom-left corner for about an
   * hour. The owner's verdict on seeing it was that it belongs over the view
   * whose content is being waited for, and that it must stay until the models
   * are actually on screen — and a toast can do neither, because it lives in a
   * page-corner root and dismisses itself after a linger that is roughly half a
   * median cold load. See `loading-overlay.ts`.
   *
   * Retiring that second toast also removed a hazard worth not re-introducing:
   * while it existed, `#toast-root` could hold TWO `.toast` elements, so every
   * unqualified `#toast-root .toast` locator in the e2e suite was one timing
   * change away from a strict-mode violation.
   *
   * Created this early because `attachSitePicker` below is one of the gestures
   * that arms it.
   */
  const loadingOverlay = createLoadingOverlay(el("scene"));
  const loadingAnnouncer = createLoadingAnnouncer({ toast: loadingOverlay });

  /**
   * Both loading indicators, from the one signal that is actually true.
   *
   * The dot on the status line stays lit for the WHOLE refresh — five widening
   * rings, each of which may pull a fresh res-7 tile — while the toast takes
   * itself down as soon as the map has something on it. That is deliberate:
   * they answer different questions, "is it still working?" and "did my tap do
   * anything?".
   *
   * A CLASS, NOT AN ELEMENT: `writeStatus` rewrites `status.textContent` on
   * every update, which would delete a child node. The dot is a pseudo-element
   * of `.is-loading`, which survives the text being replaced.
   */
  const statusOpener = el("info-open");
  // THE NEIGHBOUR RING (unless the link says `ring=off`): a cell that arrived
  // is asked for once no refresh runs (`ring-follow-up.ts`), and the city
  // loop then brings the owed cells one by one (`city-loop.ts`). Both are
  // made once the refresh exists, further down, and only it calls this.
  // With the data saver on there is none, and no neighbour cell is fetched
  // except one the scoring near the border needs.
  const dataSaver = savesData(navigator);
  const ringOn = ringAtBoot(window.location.search, dataSaver);
  const skipNeighbours = dataSaver && !ringOn;
  // ONE WORLD TO THE WHOLE EARTH. Only the browser suite leaves it out.
  const worldShown = worldShownAtBoot(window.location.search);
  let ringFollowUp: RingFollowUp | undefined;
  const setRefreshBusy = busyThen(
    (busy) => {
      status.classList.toggle("is-loading", busy);
      // The status line sits behind the bar's info button, so the button
      // carries the same mark: a refresh stays visible with the panel closed.
      statusOpener.dataset["busy"] = String(busy);
      loadingAnnouncer.busyChanged(busy);
    },
    (busy) => ringFollowUp?.busyChanged(busy),
    (busy) => cityLoop.busyChanged(busy),
  );

  /**
   * Where a worker-level failure goes.
   *
   * Indirected through a mutable holder because the worker has to exist before
   * the store does — the store's initial category comes from the rule table,
   * which the worker loads. Until the store exists the status line is the only
   * channel there is; afterwards it becomes `fetchFailed`, because a dead worker
   * means no data at all and anything still drawn is a claim nothing supports.
   */
  let reportFatal = (message: string): void => {
    status.textContent = `Failed: ${message}`;
  };
  const worker = createWorkerClient(
    (message) => {
      // BOTH, and both are needed. `worker.fail` rejects every call already in
      // flight — a dead worker replies to nothing, so without it `latestOnly` never
      // settles, its `busy` stays true, and every cycle chaining off it stops running
      // (raised in review on #228). `reportFatal` is what the user sees.
      worker.fail(message);
      reportFatal(message);
    },
    (notice) => {
      if (notice.notice === "ringChanged") {
        ringFollowUp?.changed(notice.ring);
        return;
      }
      if (notice.notice === "ownCellArrived") {
        // A running refresh still has a pass to come, which asks for the
        // missing cells itself: the worker posts this after a pass's reply,
        // and the last reply ends the refresh before the next message is read
        // (`refresh-cycle.ts.md`).
        if (!refresh.busy) void refresh();
        return;
      }
      // A tile someone is waiting on is now being downloaded: the overlay may
      // name a download from here on (until then a cached refresh says it is
      // building the map). See `loading-announcer.ts`.
      loadingAnnouncer.downloadStarted();
    },
  );
  // The rule table is loaded INSIDE the worker, so what comes back is only what
  // the UI needs: the category list for the picker and the provenance tier. The
  // table itself stays over there, next to the scorer and `explainCell`, which
  // are the only things that read it.
  // The `forestdensity` sweep reaches the worker's forest tiles here.
  const forestDensityPerHa = readWoodsKnobs(
    window.location.search,
    false,
  ).forestDensityPerHa;
  const cityDetail = cityDetailAtBoot(window.location.search);
  if (worldShown) fetchGlobeAhead();
  const start = parseStartPosition(window.location.search);
  const firstAnswer = worker.call("init", {
    startAt: start,
    staticTiles: staticTilesEnabled(window.location.search),
    ...(forestDensityPerHa === undefined ? {} : { forestDensityPerHa }),
    parkTrees: cityDetail.parkTrees,
    cemeteryTrees: cityDetail.extras.includes("graves"),
    ...(ringOn ? { ring: true } : {}),
    ...(skipNeighbours ? { skipNeighbours } : {}),
    ...(worldShown ? { besideGlobe: true } : {}),
  });
  const loaded = await sayWhenSlow(
    firstAnswer,
    (message) => {
      status.textContent = message;
      loadingOverlay.show(message);
    },
    () => {
      loadingOverlay.clear();
    },
  );
  // Which TIER the table came from is worth showing: a demo silently running on
  // the checked-in snapshot looks identical to one running on the live sheet,
  // and they are different claims about what is being judged.
  const tableNote = `rules: ${loaded.tier}${loaded.degradedBecause === undefined ? "" : ` (${loaded.degradedBecause})`}`;

  for (const category of loaded.categories) {
    const option = document.createElement("option");
    option.value = category;
    option.textContent = category;
    categorySelect.append(option);
  }
  categorySelect.value = pickDefaultCategory(loaded.categories);

  // THE REAL SUN. The sun is where it really is for the map's place and a
  // date: the viewer's today by default, booting at the afternoon sun at 20°.
  // `?date=` and `?time=` (apparent solar HH:MM) are READ-ONLY test pins, never
  // written back, so no presentation state leaks into the URL; the e2e suite
  // pins the date because the look now changes with the season.
  //
  // THE SUN IS STORE STATE (`osm-store.ts`, `sun`): the time controls, the
  // real clock and the timelapse dispatch it; the view, the controls and the
  // time-of-day blend's look weights follow it.
  //
  // THE DRIVERS (`sun-driver.ts`): `?now=1` follows the real clock (held at
  // the night's edge), `?timelapse=<seconds>` plays the evening; a pinned
  // `?time=` wins over both, with a warning. The boot sun is already the
  // driver's, so the first frame does not jump.
  const sunParams = new URLSearchParams(window.location.search);
  const bootPlace: SunPlace = { lat: start.lat, lng: start.lng };
  const sunBootDate =
    parseSunDate(sunParams.get("date")) ?? viewerToday(new Date());
  const sunPinnedTime = parseSolarTime(sunParams.get("time"));
  const sunDriver = chooseSunDriver({
    time: sunParams.get("time"),
    timelapse: sunParams.get("timelapse"),
    now: sunParams.get("now"),
  });
  const dateBootInstant = bootInstant(sunBootDate, bootPlace);
  const sunBootInstant =
    sunPinnedTime !== null
      ? instantAt(sunBootDate, bootPlace, sunPinnedTime)
      : sunDriver.kind === "clock"
        ? clockInstant(Date.now(), bootPlace)
        : sunDriver.kind === "timelapse"
          ? (timelapseSpan(dateBootInstant, bootPlace)?.startMs ??
            dateBootInstant)
          : dateBootInstant;

  // A coarse pointer is a phone: the building shadows' device class, the
  // woods governor and the pixel ratio cap go by it.
  const coarsePointer = window.matchMedia("(pointer: coarse)").matches;
  const shadowDevice = coarsePointer ? "phone" : "desktop";

  const { store, actions, subscribe, onDataFailed } = createDemoStore({
    start,
    category: categorySelect.value,
    sun: { instantMs: sunBootInstant, place: bootPlace },
    // THE TIME-OF-DAY BLEND'S LOOK WEIGHTS pinned by `?lookWeights=` (a
    // test and review hook, `look-choice.ts`); absent, the sun derives
    // them (`selectLookWeights`).
    lookWeightsOverride: parseLookWeights(sunParams.get("lookWeights")) ?? null,
    // The sun heights over which the painted light leaves (`?paintevening=`).
    paintedEvening: parsePaintedEvening(sunParams.get("paintevening")),
    // THE LINK CAN SWITCH THE AMBIENT OCCLUSION OFF (?ao=off), read-only like
    // the roofs: the light dialog's box changes it, never the link.
    ambientOcclusion:
      new URLSearchParams(window.location.search).get("ao") !== "off",
    // THE BUILDING SHADOWS (?cityShadows=1, a tier, auto or off); when absent
    // the tier of the device class.
    cityShadows: parseCityShadows(window.location.search),
    // THE LINK'S SCHEME; unknown names open the default with one warning.
    colourScheme: resolveLookChoice(
      new URLSearchParams(window.location.search).get("scheme"),
    ),
    // THE LINK CAN SWITCH THE INVENTED ROOFS OFF for a comparison (?roofs=off).
    // A read-only boot override: the box changes the choice, never the link.
    inventedRoofs:
      new URLSearchParams(window.location.search).get("roofs") !== "off",
    // THE ZEBRAS AND PEDESTRIAN AREAS too (?markings=off), read-only alike.
    markings:
      new URLSearchParams(window.location.search).get("markings") !== "off",
    // THE FORESTS (?forests=off), read-only alike: the switch changes the
    // choice, never the link (`url-state.ts`).
    forests: forestsAtBoot(window.location.search),
    // THE GROUND MODE (?ground=<mode>), read-only alike. An unknown name
    // boots the default and warns once.
    initialGroundMode: groundModeAtBoot(window.location.search),
    // THE LINK CAN SWITCH THE STREET FURNITURE OFF (?furniture=off), read-only
    // like the roofs: the layer box changes it, never the link.
    initialLayers: toggleLayer(
      DEFAULT_LAYERS,
      "furniture",
      new URLSearchParams(window.location.search).get("furniture") !== "off",
    ),
  });
  const notices = createErrorNotices();
  reportFatal = (message) => {
    const text = `the worker failed: ${message}`;
    // First: the calls it breaks report their own failures right after it.
    notices.workerDied(text);
    store.dispatch(actions.fetchFailed(text));
  };
  /**
   * The page's 2D error channel: every error goes to the toast through here,
   * so none hides why the worker died. The toast is created further down,
   * before any click.
   */
  const showError = (message: string): void => {
    toast.show(notices.toShow(message));
  };

  const mapView = new MapView({
    container: el("map"),
    centre: start,
    // The map reports a selection; it does not know the panel exists.
    onCellClick: (cell) => store.dispatch(actions.cellSelected(cell)),
    onRegionClick: (region) => store.dispatch(actions.regionSelected(region)),
    // The page's legal link joins the map's one footer line, after "Credits".
    legalLink: el<HTMLAnchorElement>("legal-link"),
    credits: [CITY_LIST_CREDIT],
  });
  // ONE REGISTRY FOR THE WHOLE DEMO. Built here so look presets and the event
  // clock reuse it rather than each attaching their own listener - a
  // duplicate key would otherwise be silent. See `hotkeys.ts`.
  const hotkeys = new HotkeyRegistry(document);
  /**
   * Which affordance-tile look is showing.
   *
   * A local `let` rather than store state, for the same reason the perf overlay
   * is: nothing else has to agree about it. It starts at the DEFAULT, which is
   * the look that shipped and the one the e2e suite pins — so the hotkey walks
   * away from what was reviewed rather than towards it.
   */
  let activePreset = cellPreset(DEFAULT_CELL_PRESET);

  /**
   * Orders the agent to a clicked point (stage 4, DEC-R11-3).
   *
   * A FORWARD REFERENCE, like `reportFatal` above, and for the same reason: the
   * pick handler is declared with the view, while the cycle it calls needs the
   * worker client and the scene anchor, both of which are built below. A no-op
   * until then, so a click during boot is dropped rather than crashing.
   */
  let orderAgentTo: (point: ScenePoint) => void = () => undefined;
  /**
   * The same order, aimed at a drawn cell (stage 3, DEC-R13-6).
   *
   * A SECOND ENTRY POINT RATHER THAN A CONVERSION AT THE CALL SITE, because a
   * cell already knows where it is: `pick.ts` hands back the H3 index, and
   * making the caller manufacture scene coordinates from it — only for
   * `orderAgent` to convert them back to lat/lng — would put two lossy steps
   * either side of a value that was already correct.
   */
  let orderAgentToCell: (cell: string) => void = () => undefined;

  /**
   * Writes where the camera is looking into the URL (DEC-R13-7).
   *
   * A FORWARD REFERENCE like `orderAgentTo`: the view is built before the scene
   * anchor it needs to convert scene coordinates into lat/lng. A no-op until
   * then, so a drag during boot is dropped rather than crashing.
   */
  let reportCameraView: (view: CameraView) => void = () => undefined;
  /** The forests follow the camera target; a forward reference alike. */
  let followForests: (view: CameraView) => void = () => undefined;

  // THE WOODS GOVERNOR'S KNOBS (?woodsauto=off, ?treeform=, ?perf=1,
  // ?forestdensity=, ?forestnear=, ?forestfar=, ?forestreach=,
  // ?trees=, ?treedetail=),
  // read-only boot overrides with no app control: read once here, never
  // written back. The governor runs only on a coarse pointer (a phone), which
  // also lowers the default pixel ratio cap.
  const woodsKnobs = readWoodsKnobs(window.location.search, coarsePointer);
  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  // THE FOG AROUND THE CITY (?cityhaze=m4|m2|off, m4 without the key).
  const aroundCity = surroundingsAtBoot(window.location.search);
  const surroundings =
    aroundCity === undefined
      ? undefined
      : createCitySurroundings(aroundCity, { still: reducedMotion });
  // THE STREETS AT NIGHT, a trial (?streetlight=<strength>).
  const streetLight = streetLightAtBoot(window.location.search);
  const nightLights =
    streetLight === undefined ? undefined : createNightStreets(streetLight);
  // A BASE LIGHT AT NIGHT, a trial too (?nightbase=<strength>).
  const baseLight = nightBaseAtBoot(window.location.search);
  const nightBase =
    baseLight === undefined ? undefined : createNightBase(baseLight);
  // THE SEASON (?season=off leaves it out): by the scene's date and place, and
  // by the weather's reports where the link asks for the live weather.
  const weatherSource = liveWeatherAtBoot(window.location.search)
    ? createWeatherSource({
        fetch: (url, init) => fetch(url, init),
        store: indexedDbKeyValueStore(
          globalThis.indexedDB,
          "weather",
          "answers",
        ),
        random: Math.random,
      })
    : undefined;
  const seasonMode = citySeasonAtBoot(window.location.search);
  const season =
    seasonMode === "off"
      ? undefined
      : createCitySeason({
          mode: seasonMode,
          now: () => selectSun(store.getState()),
          sunHeight: (ms, place) => sunAnglesAt(ms, place).elevationRad,
          weather: weatherSource,
        });
  const waterLook = waterLookAtBoot(window.location.search, {
    reducedMotion,
  });
  const buildingView = new BuildingView({
    container: el("scene"),
    initialSun: sunAnglesAt(sunBootInstant, bootPlace),
    woodsAuto: woodsKnobs.auto,
    waterLook,
    perfReadout: woodsKnobs.perf,
    forestNearM: woodsKnobs.forestNearM,
    forestDensityPerHa: woodsKnobs.forestDensityPerHa,
    forestCrowns: woodsKnobs.forestCrowns,
    forestDetailM: woodsKnobs.forestDetailM,
    hazeRimM: hazeRimAtBoot(window.location.search),
    cloudShadow: cloudShadowAtBoot(window.location.search),
    cameraDamping: cameraDampingEnabled(window.location.search),
    // The painted ground's noise and the pixel ratio cap, read-only knobs
    // (`paintoct`, `paintamp`, `paintscale`, `paintsun`, `pr`); without `pr`
    // the cap follows the pointer.
    groundPaint: groundPaintKnobs(window.location.search),
    pixelRatioCap: pixelRatioCap(
      window.location.search,
      coarsePointer ? "coarse" : "fine",
    ),
    stencil: worldShown,
    // The world view's haze takes the mean air along the line of sight.
    hazeAlongView: worldShown,
    nightStreets: nightLights,
    nightBase,
    season,
    surroundings,
    onCameraMove: (view) => {
      reportCameraView(view);
      followForests(view);
    },
    // A cell selection dispatches the SAME action a 2D cell click does: the panel
    // does not know, and must not know, which view the selection came from. A POI
    // selection is a different kind of answer and gets its own action (W12).
    onPick: (picked) => {
      if (picked.kind === "cell") {
        store.dispatch(actions.cellSelected(picked.cell));
        // AND IT ORDERS (stage 3, DEC-R13-6). Before this, a cell hit returned
        // from `pick.ts` and stopped here, so wherever the grid was drawn the
        // agent could not be sent — masked only by the grid being off by
        // default and covering ~326 m, and a real blocker the moment coverage
        // grows. The rejected alternatives were a modifier split (clean, but it
        // hides inspection behind a gesture touch does not have) and making
        // cells unclickable in 3D (removes a feature that works).
        //
        // Accepted cost, stated: every inspection click also moves the agent
        // and re-plans the route. The modifier split is the escape hatch if the
        // next session finds that annoying.
        orderAgentToCell(picked.cell);
      } else if (picked.kind === "region") {
        // Same action a 2D region click dispatches, for the same reason a cell
        // selection is shared: the panel must not know which view produced it.
        store.dispatch(actions.regionSelected(picked.region));
      } else if (picked.kind === "ground") {
        // THE ONE CLICK THAT IS NOT A SELECTION (DEC-R11-17). Open ground is a
        // PLACE rather than a thing, so it has no panel to open — it is where
        // the agent is sent. Every finer claim still wins, and a click on a
        // building resolves to nothing at all, so this does not take a meaning
        // away from any click that already had one.
        orderAgentTo(picked.point);
      } else {
        store.dispatch(actions.featureSelected(picked.marker));
      }
    },
  });
  // THE DESKTOP SHADOW COMPILE CHECK (`?shadowCheck=1`): a read-only
  // diagnostic for the e2e, off unless asked for.
  if (shadowCheckEnabled(window.location.search)) {
    buildingView.enableShadowCheck();
  }
  // THE GROUND PICKER: one ground in one of its colourings, or none, which is
  // what makes the OSM ground areas inspectable on their own, since `plates`
  // stays an ordinary layer. Options come from `GROUND_MODES`, so the picker
  // cannot drift from the union.
  const groundPicker = el<HTMLSelectElement>("ground-mode");
  for (const mode of GROUND_MODES) {
    const option = document.createElement("option");
    option.value = mode;
    option.textContent = groundModeLabel(mode);
    groundPicker.append(option);
  }
  groundPicker.addEventListener("change", () => {
    store.dispatch(actions.groundModeChanged(groundPicker.value));
  });
  // THE COLOUR SCHEMES: the dropdown records the choice; the subscriber
  // further down rebuilds and writes the link, and `onCity` ends the switch
  // on the echoing mesh.
  const schemeSwitch = attachColourSchemeSwitch({
    select: el<HTMLSelectElement>("colour-scheme"),
    status: el("colour-scheme-status"),
    initial: selectColourScheme(store.getState()),
    choose: (name) => store.dispatch(colourSchemeChanged(name)),
  });
  // THE INVENTED ROOFS, the same pattern: the box records the choice, the
  // switch rebuilds on every change of it (`refresh` is defined further
  // down; no store change reaches it before then), and `onCity` ends it.
  const roofsSwitch = attachInventedRoofsSwitch({
    box: el<HTMLInputElement>("invented-roofs"),
    status: el("invented-roofs-status"),
    store: {
      selected: () => selectInventedRoofs(store.getState()),
      subscribe: (listener) => store.subscribe(listener),
    },
    choose: (on) => store.dispatch(inventedRoofsChanged(on)),
    rebuild: () => void refresh(),
  });
  // THE ZEBRAS AND PEDESTRIAN AREAS, the same build-choice switch: they ride
  // in the road buffers, so a switch is a rebuild.
  const markingsSwitch = attachBuildChoiceSwitch({
    name: "zebras and pedestrian areas",
    box: el<HTMLInputElement>("markings"),
    status: el("markings-status"),
    store: {
      selected: () => selectMarkings(store.getState()),
      subscribe: (listener) => store.subscribe(listener),
    },
    choose: (on) => store.dispatch(markingsChanged(on)),
    rebuild: () => void refresh(),
    applying: (on) =>
      on
        ? "Applying zebras and pedestrian areas..."
        : "Removing zebras and pedestrian areas...",
  });

  // THE PERF PANELS (W14, DEC-R3-18). Its own switch rather than a layer — it
  // draws nothing in the scene — and off by default, so the demo's default
  // picture is unchanged. A switch rather than a URL parameter because the
  // comparison it exists for happens on the phone, where a query string is
  // unusable. Local rather than in the store: nothing else has to agree about
  // it, unlike the ground mode, which the layer switches also read.
  const perfToggle = el<HTMLInputElement>("perf-stats");
  perfToggle.addEventListener("change", () => {
    buildingView.setPerfOverlay(perfToggle.checked);
  });

  // THE TIME OF DAY. A HOTKEY rather than a control in the old header, and
  // the reason was the header itself: it was already busy and already carries
  // a seven-entry ground picker. A shortcut costs no layout.
  //
  // The sun is physical now, so this is the only thing that moves it — and
  // each press regenerates the environment map, which is a render pass. That
  // is affordable precisely because it is a deliberate press rather than
  // something a drag triggers; see `sun-position.ts`. THE REAL SUN'S CONTROL.
  // "t"/"T" step through the day's stops (fine near the horizon, the night
  // skipped); the date input picks any date, keeping the phase. See
  // `sun-clock.ts` for the rules.
  //
  // NO DAY OR MONTH KEYS (M2 review, e2e-measured): four more rows in the
  // shortcut list pushed it over the map's own controls at phone width
  // (`map-and-cells.spec.js`, picker and list open). The date input already
  // steps a day or a month natively (↑/↓ on its day or month segment), which
  // is why the input must NOT lose focus on every change.
  const sunDateInput = el<HTMLInputElement>("sun-date");
  // THE TIME SLIDER (DEC-SUN-15): civil dawn to civil dusk of the shown
  // date, linear in time; 0…1000 on the element. It follows every other
  // move (keys, date, re-anchor) through `showSunControl`.
  const sunTimeInput = el<HTMLInputElement>("sun-time");
  const SUN_SLIDER_STEPS = 1000;
  const sunReadout = el("sun-readout");
  // THE BAR'S SUN CHIP shows the solar time, and its quick slider mirrors
  // the canonical `#sun-time`: both are painted here and both move the sun
  // through `moveSunToSlider`, so they cannot disagree.
  const sunTimeQuick = el<HTMLInputElement>("sun-time-quick");
  const sunChipTime = el("sun-chip-time");
  const showSunControl = () => {
    const { instantMs, place } = selectSun(store.getState());
    const d = sunDateOf(instantMs, place);
    sunDateInput.value = `${d.year}-${pad2(d.month)}-${pad2(d.day)}`;
    sunTimeInput.value = String(
      Math.round(instantToSlider(instantMs, place) * SUN_SLIDER_STEPS),
    );
    sunTimeQuick.value = sunTimeInput.value;
    sunReadout.textContent = formatSunReadout(instantMs, place);
    sunChipTime.textContent = formatSolarClock(instantMs, place);
  };
  // THE LIGHT DIALOG: tunes noon lighting live and pastes the result back.
  // The settings travel in the URL (`?light=`, see url-state.ts); the shipped
  // look writes nothing. The link is read and written against the colour
  // scheme's own light (`lightDefaultsFor`): an urban link that states
  // nothing opens in urban's veil, and a stated value still wins.
  const lightUrl = browserPlaceUrl(window);
  const schemeLight = lightDefaultsFor(selectColourScheme(store.getState()));
  const lightLink = parseLightLink(window.location.search, schemeLight);
  let initialLight = lightLink.settings;
  // The view starts at the shipped look, so only a difference from it is
  // sent. A value the view refuses opens the scheme's light, with a warning,
  // rather than stopping the boot; the link then states nothing.
  if (serializeLightSettings(initialLight) !== null) {
    initialLight = applyLightOrFallback(initialLight, schemeLight, (s) =>
      buildingView.setLightSettings(s),
    );
  }
  const statedLight =
    initialLight === lightLink.settings ? lightLink.stated : new Set<never>();
  // Sampled like the camera (400 ms): a drag is a stream of input events,
  // and browsers refuse replaceState past a rate a fast drag reaches.
  const LIGHT_URL_SAMPLE_MS = 400;
  const writeLightUrl = throttle((value: string | null) => {
    writeLight(lightUrl, value);
  }, LIGHT_URL_SAMPLE_MS);
  const lightOpen = el("light-open");
  // The choice the building shadows' switch turns on: the link's tier when it
  // named one (a forced tier for testing), else `auto`.
  const bootShadows = selectCityShadows(store.getState());
  const shadowOn = bootShadows === "off" ? "auto" : bootShadows;
  // THE DRAW-DISTANCE READOUT, painted from the camera and the fog, never
  // from the slider, so it cannot name a distance the view does not draw.
  // Here, before the light, because a light moves where the haze starts.
  const renderDistanceValue = el("render-distance-value");
  const paintRenderDistance = (): void => {
    renderDistanceValue.textContent = `draw ${Math.round(
      buildingView.farPlaneM(),
    )} m · haze ${Math.round(buildingView.fogNearM())} m`;
  };
  const lightDialog = createLightDialog({
    parent: el("scene"),
    opener: lightOpen,
    initial: initialLight,
    defaults: lightDefaultsFor(selectColourScheme(store.getState())),
    stated: statedLight,
    // The sun follower exists by the time this is called: never during the
    // creation.
    drawn: (settings) => sunFollow.viewLight(settings).settings,
    onChange: (settings) => {
      const { instantMs, place } = selectSun(store.getState());
      const view = sunFollow.viewLight(settings);
      buildingView.setSunAndLight(
        sunAnglesAt(instantMs, place),
        view.settings,
        view.light,
      );
      // A hand or a scheme switch moved the haze start; the sun's moves and
      // an arriving mesh come through the follower's `showLight`.
      paintRenderDistance();
      writeLightUrl(serializeLightSettings(settings, lightDialog.defaults));
    },
    measure: (withMargin) => {
      // A grid still building would be measured as the previous one, or as
      // none at all right after Cells is ticked.
      if (withMargin && buildGrid.busy) {
        throw new Error("the heat grid is still building, try again");
      }
      return {
        ...buildingView.measureLight({ withMargin }),
        view: groundModeLabel(
          parseGroundMode(selectOsmView(store.getState()).groundMode),
        ),
      };
    },
    // The sun on screen is pinned into the link (the address bar never
    // carries it), so a pasted pick is reproduced at the same sun.
    copyText: (settings) => {
      const date = sunDateInput.value;
      const { instantMs, place } = selectSun(store.getState());
      const clock = formatSolarClock(instantMs, place);
      const drawn = sunFollow.viewLight(settings).settings;
      return `${describeLightCopy(settings, drawn)} | sun ${date} ${clock} solar time | ${sunPinnedHref(window.location.href, date, clock)}`;
    },
    writeClipboard: (text) => navigator.clipboard.writeText(text),
    showError,
    ambientOcclusion: {
      initial: selectAmbientOcclusion(store.getState()),
      onChange: (on) => store.dispatch(ambientOcclusionChanged(on)),
    },
    // The view switches first (it holds frames over the recompile); the
    // store takes the choice only once the programs linked.
    buildingShadows: {
      initial: bootShadows !== "off",
      available: effectiveShadowTier(shadowOn, shadowDevice) !== "off",
      onChange: async (on) => {
        const choice = on ? shadowOn : "off";
        const failure = await buildingView.switchCityShadows(
          effectiveShadowTier(choice, shadowDevice),
        );
        if (failure !== null) throw new Error(failure);
        store.dispatch(cityShadowsChanged(choice));
      },
    },
  });
  // The view follows the store's AO switch: one redraw, no rebuild. Only a
  // change after boot that flipped the pass is a switch the perf log lists, as
  // with the picker.
  let aoAsked = selectAmbientOcclusion(store.getState());
  buildingView.setAmbientOcclusion(aoAsked);
  store.subscribe(() => {
    const on = selectAmbientOcclusion(store.getState());
    if (on === aoAsked) return;
    aoAsked = on;
    if (buildingView.setAmbientOcclusion(on)) buildingView.noteGroundSwitch();
  });
  // And the building shadows' tier in effect on this device class, only
  // when it changes (a timelapse dispatches every frame, also while the
  // switch compiles). The link's tier is set here with no link check: the
  // city's materials do not exist yet at boot, and the switch can always
  // turn a tier that failed off.
  followCityShadows(store, shadowDevice, buildingView);
  // THE LIVE WEATHER (`weather=live`, `live-weather.ts`): off, nothing is
  // asked of a service and the sky is today's. On, the store follows the
  // scene's place and hour, the map's Credits view names the service that
  // answered, and the view takes each new look; the page never waits for it.
  if (weatherSource !== undefined) {
    followLiveWeather(store, {
      enabled: true,
      source: weatherSource,
      showCredit: (credit) =>
        mapView.setWeatherAttribution(weatherCreditEntries(credit)),
    });
    let weatherShown = selectWeatherLook(store.getState());
    store.subscribe(() => {
      const look = selectWeatherLook(store.getState());
      if (look === weatherShown) return;
      weatherShown = look;
      buildingView.setWeather(look);
    });
  }
  // THE SUN FOLLOWER (`sun-follow.ts`): the one place the view follows the
  // store's sun (the sun step, its light, the look weights) and the holder
  // of the drivers' timers. Whether the drawn city is the blend is the
  // view's (`BuildingView.drawsBlend`, from the drawn mesh's scheme), so
  // AR's build gets its own scheme's light. Created after the light
  // dialog, whose changes (user input only) read its light.
  const sunFollow = createSunFollow({
    store,
    view: buildingView,
    dialog: () => lightDialog,
    sunAngles: sunAnglesAt,
    showSun: () => showSunControl(),
    showLight: paintRenderDistance,
  });
  // THE LINK'S DRIVER; a hand on the time controls stops it (`moveSun`).
  sunFollow.start(sunDriver);
  const moveSun = (next: number) => sunFollow.moveSun(next);
  showSunControl();
  sunDateInput.addEventListener("change", () => {
    const picked = parseSunDate(sunDateInput.value);
    const { instantMs, place } = selectSun(store.getState());
    if (picked !== null) moveSun(moveToDate(instantMs, place, picked));
  });
  // HAND FOCUS BACK ON ENTER OR ESCAPE, never on change (M2 review finding
  // 4): "change" fires per edited segment, so blurring there broke typing a
  // year digit by digit and ↑/↓ stepping. Focus must come back at some point
  // because the hotkey registry ignores keys typed into inputs, so a focused
  // field swallows "t".
  sunDateInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === "Escape") sunDateInput.blur();
  });
  // SAMPLED WHILE DRAGGING (PR #489 review): each move re-renders the sky
  // LUT, reads it back and re-bakes the environment (the sun step,
  // `BuildingView.setSunAndLight`), so a drag moves the sun at most every
  // 50 ms, with the value the slider holds by then, and always once after
  // the last event (`throttle.ts`).
  const moveSunToSlider = throttle(() => {
    const fraction = Number(sunTimeInput.value) / SUN_SLIDER_STEPS;
    const { instantMs, place } = selectSun(store.getState());
    moveSun(sliderToInstant(fraction, sunDateOf(instantMs, place), place));
  }, 50);
  sunTimeInput.addEventListener("input", () => moveSunToSlider());
  sunTimeQuick.addEventListener("input", () => {
    sunTimeInput.value = sunTimeQuick.value;
    moveSunToSlider();
  });
  hotkeys.add({
    key: "t",
    description: "step the sun forward (skips the night)",
    handler: () => {
      const { instantMs, place } = selectSun(store.getState());
      moveSun(stepSunClock(instantMs, place, 1));
    },
  });
  hotkeys.add({
    key: "T",
    description: "step the sun back",
    handler: () => {
      const { instantMs, place } = selectSun(store.getState());
      moveSun(stepSunClock(instantMs, place, -1));
    },
  });
  // THE COMMAND BAR'S PANELS: the settings drawer, the status and the quick
  // sun slider share one place, so at most one is open; open/closed is view
  // state and every load starts with all of them closed. Escape closes the
  // open one; the light dialog stacked over the drawer answers its own
  // Escape first (see `hud-panels.ts`).
  //
  // THE LIGHT DIALOG IS THE TOP LAYER OF THAT PLACE, so it never outlives a
  // change under it: opening any panel closes it (a panel opened beneath it
  // would be invisible), and so does closing the drawer it stacks over.
  // Opening it closes the popovers it would cover; the drawer stays.
  const settingsDrawer = el("settings-drawer");
  const settingsOpen = el("settings-open");
  const hudPanels = attachHudPanels({
    panels: {
      settings: { element: settingsDrawer, opener: settingsOpen },
      info: { element: el("info-panel"), opener: statusOpener },
      sun: { element: el("sun-pop"), opener: el("sun-chip") },
    },
    onChange: () => lightDialog.close(),
  });
  const toggleLight = () => {
    if (!lightDialog.open) {
      hudPanels.hide("info");
      hudPanels.hide("sun");
    }
    lightDialog.toggle();
  };
  lightOpen.addEventListener("click", toggleLight);
  hotkeys.add({
    key: "l",
    description: "open or close the light settings",
    handler: toggleLight,
  });
  el("settings-hide").addEventListener("click", () =>
    hudPanels.hide("settings"),
  );
  // A drawer control still applying shows on the bar's settings button, so
  // the state stays visible with the drawer closed.
  attachBusyMark({ root: settingsDrawer, mark: settingsOpen });
  // THE LOOK PRESETS. One key cycles whole looks rather than four keys
  // toggling four axes: sixteen combinations means no combination is tested,
  // the e2e suite can only pin one, and these axes interact — opacity changes
  // what the bevel is worth, height changes what opacity is worth.
  //
  // LOCAL, not in the store, like the perf overlay: nothing else has to agree
  // about it. The ground mode is in the store because the layer switches read
  // it too.
  hotkeys.add({
    key: "p",
    description: "cycle the affordance-tile look preset",
    handler: () => {
      const previous = activePreset;
      activePreset = cellPreset(nextCellPreset(activePreset.name));
      buildingView.setCellPreset(activePreset);
      // ONLY WHEN THE BUFFERS ACTUALLY CHANGE. Opacity, fog and lift are
      // material and transform settings the view applies itself; republishing
      // for them would make every press wait on the worker over up to ~6 223
      // cells, and the hotkey would feel broken.
      if (needsMeshRebuild(previous, activePreset)) redrawFromSnapshot();
      writeStatus();
    },
  });

  // DISCOVERABILITY, and it is rendered FROM the registry rather than written
  // out by hand: a help list that can disagree with the actual bindings is
  // worse than no list at all, because it is believed.
  const hotkeyHelp = el("hotkey-help");
  hotkeys.add({
    key: "?",
    description: "show or hide this list",
    handler: () => {
      if (hotkeyHelp.hidden) {
        hotkeyHelp.replaceChildren(
          ...hotkeys.bindings().map((binding) => {
            const row = document.createElement("div");
            const key = document.createElement("kbd");
            key.textContent = binding.key;
            row.append(key, ` ${binding.description}`);
            return row;
          }),
        );
      }
      hotkeyHelp.hidden = !hotkeyHelp.hidden;
    },
  });

  const legendView = new LegendView({ container: el("legend") });
  /**
   * The geo-event trigger (DEC-R9-13).
   *
   * A BUTTON, not a position subscriber: computing an event scores hundreds of
   * chunks and may download a tile, and clicking around the map is this demo's
   * primary interaction. It also makes WHEN it ran visible, which matters on a
   * diagnostic surface.
   *
   * The element is looked up here with the other controls; the behaviour is
   * wired further down, once `refresh` exists — see `geo-event-cycle.ts`.
   */
  const geoEventButton = el<HTMLButtonElement>("geo-event");
  const questReadout = el("quest-readout");
  /**
   * AR mode's entry point (DEC-12, AR milestone 1).
   *
   * Looked up here with the other controls; the behaviour is wired below, once
   * `buildingView` exists. Its appearance is DERIVED by `arButtonState` and
   * never toggled here — see that module for why the map is not a function of
   * AR support.
   */
  const arButton = el<HTMLButtonElement>("enter-ar");
  // IN LEAFLET'S OWN BOTTOM-RIGHT STACK, above the attribution credit (F3a).
  //
  // THIS COMMENT SAID "ABOVE THE LOCATE BUTTON … Leaflet APPENDS controls to
  // the corner in registration order" AND WAS WRONG ON BOTH COUNTS (PR review
  // of the attribution milestone, finding 3). Leaflet PREPENDS into a bottom
  // corner — `corner.insertBefore(container, corner.firstChild)` — so the
  // FIRST control registered ends up LOWEST. Registration order here is
  // attribution, then AR, then locate, which renders top-to-bottom as
  // locate / AR / attribution.
  //
  // So the locate button is above this one, not below it, and has been since
  // the AR control was added. Left as it renders rather than swapped: the part
  // that is load-bearing is that BOTH sit above the attribution credit, which
  // may not be obstructed, and that is true either way. Which of the two
  // buttons is uppermost is a preference nobody has stated, and inverting it
  // silently inside a review-application commit would be a UI change the owner
  // never asked for. Flagged instead.
  //
  // `disableClickPropagation` for the same reason the locate control needs
  // it: without it a press also reaches the map underneath and reads as
  // "the user clicked here to move", so entering AR would first teleport
  // them to the button's own position.
  /**
   * The wrapper, held so it can be hidden with its button.
   *
   * WHY THE WRAPPER AND NOT JUST THE BUTTON. `.ar-control` reserves margin
   * below it (and, until 2026-09-04, the wrapper also wore `leaflet-bar`'s
   * border, radius and shadow) — so hiding only the button leaves an empty
   * gap floating above the locate control. That is the state EVERY desktop browser
   * and every iOS Safari is in, because `arButtonState` hides the button
   * outright where `immersive-ar` is unsupported. `LocateControl` never hits
   * this because its button is never hidden.
   */
  let arControlWrapper: HTMLElement | undefined;
  const ArControl = L.Control.extend({
    onAdd: (): HTMLElement => {
      // NOT `leaflet-bar` — see LocateControl for why: the atom carries the
      // surface, Leaflet's class drew a second outline around it.
      const wrapper = L.DomUtil.create("div", "ar-control");
      wrapper.append(arButton);
      L.DomEvent.disableClickPropagation(wrapper);
      arControlWrapper = wrapper;
      return wrapper;
    },
  });
  const detailsPanel = new DetailsPanel({
    container: el("details"),
    onClose: () => store.dispatch(actions.cellSelected(undefined)),
  });

  // THE EXAMPLE-LOCATION PICKER (W5, DEC-R4-11). Choosing a site is the same
  // intent as clicking the map or pressing locate — "the user is here" — so all
  // three go through ONE action and there is no second refresh path to disagree
  // with the first. It recentres the map for the same reason the locate path
  // does: this is a request to GO somewhere, unlike a map click, which already
  // happens where the user is looking.
  /**
   * Set by the site picker, read once by the position subscriber.
   *
   * A flag rather than a field on the action because the ANCHORING rule is the
   * demo's alone: the framework's slice is shared with every other app, and
   * `placeChanged` (DEC-R12-8) carries what the STORE needs to know, which is
   * only that the snapshot is no longer about the place in view.
   */
  let placeChangeDeclared = false;
  /**
   * The picker id behind that flag, or `undefined` for travel.
   *
   * Read and cleared alongside it, so the URL is written from the same fact the
   * anchor is: a named place writes `?site=`, anything else writes coordinates
   * (DEC-R12-5).
   */
  let declaredSiteId: string | undefined;

  /** The demo's URL, written on every position change. See `url-state.ts`. */
  const placeUrl = browserPlaceUrl(window);

  const sitePicker = attachSitePicker({
    select: el<HTMLSelectElement>("site"),
    near: near?.name,
    onChoose: (place) => {
      // A gesture, so the refresh it starts may announce itself. This one is
      // the longest wait in the demo: a declared jump to another city fetches
      // everything cold.
      loadingAnnouncer.arm();
      mapView.centreOn(place.position);
      declaredSiteId = place.id;
      // A DECLARED place change, not travel. The picker spans Cologne to Tokyo,
      // so the scene anchor must be re-taken regardless of distance — and two
      // entries a few hundred metres apart are still two different scenes.
      // Consumed by the position subscriber below, which is what calls refresh.
      placeChangeDeclared = true;
      // `placeChanged`, NOT `positionChanged` (DEC-R12-6/8). The eighth session
      // jumped New York -> London and watched New York's buildings stay on
      // screen for the whole 20-30 s fetch, under a status line already naming
      // London. This action clears the snapshot and the geo-event; the ordinary
      // one deliberately does not, because a walk moves to a scene about to be
      // mostly identical.
      store.dispatch(actions.placeChanged(place.position));
    },
  });

  /**
   * The last fix's reported horizontal accuracy, for the AR readout (M4).
   *
   * Fix quality, not rendering, is often the binding constraint on whether AR
   * feels right, and unreachable figures are reported as unmeasured rather than
   * estimated. This is the one the browser hands over for free, so leaving it
   * off screen would mean guessing.
   *
   * `undefined` until a fix reports one, which is what keeps it off the HUD
   * rather than showing as `0`.
   */
  let lastFixAccuracyM: number | undefined;
  // THE RAW VERTICAL PAIR, kept beside the horizontal one and for the same
  // reason: the readout is about the quality of the fixes arriving. Without
  // these, the HUD can show what the alignment DID to the altitude but not what
  // it was given, and those are the two hypotheses the height residual needs
  // separating.
  let lastAltitudeM: number | undefined;
  let lastAltitudeAccuracyM: number | undefined;
  /**
   * The last RAW fix, for the readout's distance line (M4, r510 review).
   *
   * NOT `selectOsmView(...).position`, which while AR is live only advances on
   * fixes that clear the 100 m gate — so the readout would show `0 m from
   * anchor` for the first ~71 s of walking and then jump. A staircase reading
   * of zero is exactly what `ar-measurements.ts` refuses to print for a missing
   * value, arriving by a different route.
   */
  let lastFixPosition: { lat: number; lng: number } | undefined;
  /**
   * Where the user was last known to be. **Never cleared.**
   *
   * SEPARATE FROM `lastFixPosition` BECAUSE THE TWO WANT OPPOSITE THINGS, and
   * conflating them was a real bug (PR review of P3, finding 2).
   * `lastFixPosition` is cleared on a locate FAILURE, deliberately (r511
   * review): a readout that keeps saying "N m from anchor" after the watch died
   * reads as the user having stopped moving, which is the more misleading half
   * of a stale display.
   *
   * The AR entry gate needs the opposite. It asks "is the app showing where you
   * are", and a failed lookup does not move the user — so reading the cleared
   * variable made ONE failed fix render AR unenterable in a single tap for as
   * long as GPS kept failing, however good the immutable origin was. The
   * readout must forget a dead fix; the gate must remember where you were.
   */
  let lastKnownFixPosition: { lat: number; lng: number } | undefined;
  /**
   * When the last fix arrived, epoch ms.
   *
   * **A STALE FIX AND A FRESH ONE ARE INDISTINGUISHABLE** on every other line of
   * the readout, and a large share of "the alignment drifted" observations are
   * really "no fix has arrived for 40 s". Wall time rather than the frame clock
   * because that is what the fix itself is stamped against.
   */
  let lastFixAtMs: number | undefined;

  /**
   * The loop the 2026-08-14 report found missing: fixes → store → alignment.
   *
   * DECLARED BEFORE `locateControl` because that control's `onLocated` closes
   * over it and a `const` in the temporal dead zone would throw on the first
   * fix. Inert until `startWalking` calls `start()`.
   *
   * The seams are the real framework functions; they are injected rather than
   * imported inside the module because `sensors` and `state` touch browser
   * sensors and module-level caches at import time, and the demo's unit suite
   * runs in Node.
   */
  const gpsRegistration = createGpsRegistration({
    store,
    getArPose: getCurrentArPose,
    seams: {
      createGpsPositionHandler,
      startOrientationWatch,
      stopOrientationWatch,
      updateDeviceOrientation,
      startAbsoluteOrientationWatch,
      stopAbsoluteOrientationWatch,
      requestDeviceOrientationPermission,
      startSession,
      endSession,
    },
  });

  // MOUNTED BEFORE THE LOCATE CONTROL, which puts it ABOVE the attribution
  // credit and BELOW the locate button — see the comment beside `arButton`
  // above for why that is the opposite of what this used to claim. What
  // matters and is true: Leaflet prepends into a bottom corner, the attribution
  // control registers first in `map-view.ts`, and so the credit stays lowest
  // and unobstructed.
  new ArControl({ position: "bottomright" }).addTo(mapView.map);

  const locateControl = new LocateControl({
    map: mapView.map,
    // A real fix moves the "user" through the same action a map click uses, so
    // there is no second refresh path that could disagree with the first.
    onLocated: (position) => {
      // RECORDED BEFORE THE GATE, on every fix. The readout is about the QUALITY
      // of the fixes arriving, so a fix the gate rejects is exactly as
      // informative as one it accepts — arguably more, since a session spent
      // standing still is all rejected fixes.
      lastFixAccuracyM = position.accuracyM;
      // NULL MEANS THE BROWSER OMITTED IT, and the readout distinguishes absent
      // from zero — so null becomes undefined rather than 0. Android commonly
      // reports a null altitudeAccuracy even with a good altitude.
      lastAltitudeM = position.altitude ?? undefined;
      lastAltitudeAccuracyM = position.altitudeAccuracy ?? undefined;
      lastFixPosition = { lat: position.lat, lng: position.lng };
      lastKnownFixPosition = lastFixPosition;
      lastFixAtMs = Date.now();
      // REGISTRATION IS NOT GATED, and that separation is the fix for the
      // 2026-08-14 report ("no automatic updates of the user position … the
      // store … automatic alignments … missing entirely").
      //
      // Every fix feeds the fusion; only REFETCHING waits for 100 m. The two
      // were the same thing while this callback existed to move the map, and
      // conflating them again would mean the alignment is re-solved once per
      // 100 m of walking rather than once per fix — i.e. the city would lurch
      // at each gate opening instead of tracking the user.
      //
      // A no-op outside AR: `onFix` does nothing until `start()`, so a desktop
      // user clicking the locate button never enters the fusion.
      gpsRegistration.onFix(toGpsPosition(position));
      // Recentre on the LOCATE path only. The shared `view.position` subscriber
      // deliberately does not, because a map click already happens where the
      // user is looking and recentring there would yank the map from under
      // them. A fix is usually somewhere else entirely, and at zoom 18 that
      // means off screen.
      //
      // THE AR GATE SITS HERE, ABOVE EVERYTHING (milestone 3, moved up by the
      // r509 review). Under a watch this callback fires ~1 Hz for the whole
      // session, and the first version gated only the fetch at the bottom of
      // the position subscriber — so every fix still dispatched
      // `positionChanged` and still paid for:
      //
      //  - `mapView.centreOn` fighting any pan the user makes on the map DEC-12
      //    keeps beside the AR view,
      //  - `writePlace`'s `history.replaceState`, ~1 800 times per half-hour
      //    walk, since a 10–30 m fix changes the 5-decimal string every time,
      //  - `buildingView.recentre`, which schedules a repaint of the desktop
      //    2.8 km city on a SECOND live GL context at 1 Hz while the XR loop
      //    runs at display rate,
      //  - and, worst, a store position advancing past a position whose terrain
      //    was never loaded — which `demo-worker.ts` states as a safety
      //    invariant, and which strands any later build behind the full 15 s
      //    terrain timeout.
      //
      // The controller dispatches the position change itself for the fixes that
      // pass, so everything below stays exactly as true as it was.
      if (arWalk !== undefined) {
        arWalk.positionChanged(position);
        return;
      }
      mapView.centreOn(position);
      store.dispatch(actions.positionChanged(position));
      // AND THIS IS WHAT MAKES AR REACHABLE AT ALL (AR milestone 1).
      //
      // `zero` is the framework's session anchor and the frame the fusion's
      // alignment matrix is expressed against. NOTHING ELSE IN THIS DEMO SETS
      // IT: the framework's own GPS coordinator returns early unless a
      // recording is in progress, and this demo records nothing — so without
      // this dispatch `selectZeroReference` stays null forever and the AR
      // button sits permanently disabled on "Waiting for a GPS fix".
      //
      // `setZeroPos` is a no-op once set, so first fix wins and the anchor is
      // immutable for the session — which is DEC-R11-6's rule enforced by the
      // reducer rather than by this call site remembering it.
      //
      // A LOCATE FIX, NOT A MAP CLICK. A click is "show me there"; only a real
      // fix is "I am here", and anchoring the AR scene to a place the user
      // merely looked at is the offset this whole path exists to avoid.
      store.dispatch(setZeroPos({ lat: position.lat, lon: position.lng }));
      // AND THE SECOND HALF OF AN AR PRESS, if that is what asked for this fix
      // (DEC-W2). Placed AFTER the dispatches above deliberately: the offer's
      // promise is "pressing AR now works", and `shouldOfferAr` asks
      // `arPressAction` to confirm exactly that — which it can only answer
      // correctly once `zero` and the view position are the ones this fix
      // produced.
      maybeOfferAr();
    },
    // `nonFatalError` rather than `fetchFailed` because the BEHAVIOUR is what
    // matters here: a refused GPS permission says nothing about the data on
    // screen, so it must report without blanking the map. The action's name is
    // narrower than its meaning ("an error that preserves the snapshot") —
    // recorded as a follow-up rather than renamed mid-round, since it is a
    // published framework API.
    onError: (message) => {
      // THE READOUT MUST NOT KEEP SHOWING A DEAD FIX (M4, r510 review). A
      // `watchPosition` outage — indoors, an urban canyon — fires this about
      // once a second while `locationfound` stops arriving, and without this
      // the HUD would display the last good `fix ±N m` for the rest of the
      // session. That is worse than showing nothing, because it is plausible:
      // the number the milestone exists to read would be quietly historical.
      lastFixAccuracyM = undefined;
      lastAltitudeM = undefined;
      lastAltitudeAccuracyM = undefined;
      // AND THE POSITION WITH IT (r511 review). Clearing only the accuracy left
      // half the stale readout on screen: the fix line disappeared while
      // "N m from anchor" kept reporting the last good fix — the more
      // misleading half, because it reads as the user having stopped moving.
      lastFixPosition = undefined;
      // AND THE FIX AGE WITH IT, for the same reason: an age left ticking after
      // the watch failed reads as a fix that is still arriving, which is the
      // opposite of what has happened.
      lastFixAtMs = undefined;
      // BUT NOT `lastKnownFixPosition`, and NOT the AR intent — see below.
      //
      // THE AR PRESS'S INTENT IS SPENT (PR review of P3, finding 1). The
      // operation it asked for has failed, so the offer it was waiting for must
      // never arrive. Without this the flag stayed armed indefinitely: press AR
      // indoors, the one-shot times out, and then a PLAIN GPS PRESS minutes
      // later pops up "Enter AR now" for a press the user never made — which is
      // exactly the failure the plan named as worse than the one being fixed.
      awaitingArFix = false;
      // TO THE SURFACE THE USER CAN ACTUALLY SEE (r511 review). During a
      // session the status line is outside WebXR's dom-overlay root and is not
      // composited at all — which milestone 3 discovered and then left this
      // path pointing at anyway. A GPS failure while immersed is exactly when
      // the user most needs telling: the city stops following them, and without
      // this the only signal is that nothing happens.
      if (arSession !== undefined) arToast.show(message);
      store.dispatch(actions.nonFatalError(message));
    },
  });

  // Dragging the map sheet is mobile-only in CSS, but wiring it unconditionally
  // costs three listeners on an element that is `display: none` on desktop —
  // cheaper than a breakpoint check here that could disagree with the one in
  // the stylesheet.
  attachSheetDrag({
    handle: el("sheet-handle"),
    bounds: el("sheet-handle").parentElement ?? document.body,
    onResize: () => {
      // Both canvases size themselves from their container, and neither notices
      // a container that changed without a window resize.
      mapView.map.invalidateSize();
      buildingView.resize();
    },
  });

  const access = { store, actions };
  /** Reports a load that failed with nothing of its own to say why. */
  const reportFailed =
    (what: string, isNew: (message: string) => boolean = () => true) =>
    (error: unknown) => {
      reportFailure(what, error, (message) => {
        if (isNew(message)) store.dispatch(actions.nonFatalError(message));
      });
    };
  /** Draws a view that is drawn at every pass; a repeated failure is told once. */
  const renderPass = (label: string, draw: () => void): void => {
    renderSafely(access, label, draw, notices.isNew);
  };
  // WHERE THE SCENE IS ANCHORED — one holder, read by everything downstream.
  //
  // THE ANCHOR IS ADVANCED EXACTLY ONCE PER POSITION CHANGE, at the top of the
  // subscriber below, BEFORE the camera, the terrain load or the refresh read
  // it. It used to be decided inside the refresh cycle, which runs last of the
  // three — so on a re-anchor the other two used the outgoing frame, and after a
  // Cologne→Tokyo pick the camera pivoted ~9 000 km from the scene it was
  // looking at. See `scene-anchor.ts`.
  const anchors = createAnchorHolder(start);
  // The paint's noise plane is fixed by this first origin.
  buildingView.setGroundPaintOrigin(anchors.origin);

  // THE FORESTS (the library's forest layer): tiles asked from the worker around the
  // camera target, drawn by the view's forest renderer in the scene's frame.
  // The switch is not a rebuild: off frees the tiles, on asks for them again.
  const forestSwitchState = {
    selected: () => selectForests(store.getState()),
    subscribe: (listener: () => void) => store.subscribe(listener),
  };
  // Declared before the layer it drives: `setEnabled` reads the layer only
  // on a click, after both exist.
  const forestsSwitch = attachForestsSwitch({
    box: el<HTMLInputElement>("forests"),
    status: el("forests-status"),
    store: forestSwitchState,
    choose: (on) => store.dispatch(forestsChanged(on)),
    setEnabled: (on) => forestLayer.setEnabled(on),
    onError: (error) =>
      showError(
        `forests: ${error instanceof Error ? error.message : String(error)}`,
      ),
  });
  // The status line's forest count follows the tiles landing and leaving,
  // also while the layer stays ready (a camera walk), a few times a second.
  const followTreeCount = createTreeCountFollower({
    count: () => buildingView.forestTreesDrawn(),
    write: () => writeStatus(),
    delayMs: 250,
    schedule: (run, ms) => setTimeout(run, ms),
  });
  /** The boot orbit waits here for the forests to be drawn. */
  const forestsSettled = createForestSettledQueue();
  /**
   * What waits for the first load, told when the whole city is drawn; filled
   * at the boot's end: the woods governor's fresh start, and the link's
   * orbit (`orbit=<seconds>`) with the key.
   */
  const afterLoad: BootOrbit[] = [];
  const cityDrawn = (): void => {
    for (const waiting of afterLoad) waiting.cityDrawn();
  };
  // WITH THE RING, the pane also counts the forest tiles still waiting on
  // one of the seven cells (`data-ring-forests-waiting`): 0 once the ring's
  // data answers them (`ring-follow-up.ts`).
  const ringForests = ringOn ? createRingForestWatch() : undefined;
  const ringSeven = (): ReadonlySet<string> =>
    new Set(ringFlower(selectOsmView(store.getState()).position));
  const writeRingForests = (): void => {
    if (ringForests === undefined) return;
    const seven = ringSeven();
    el("scene").dataset["ringForestsWaiting"] = String(
      ringForests.waitingInside(seven),
    );
  };
  const forestLayer = createForestLayer({
    client: {
      forestTile: async (key, priority, signal) => {
        const reply = await worker.call(
          "forestTile",
          { key, priority },
          { signal },
        );
        if (ringForests !== undefined) {
          ringForests.replied(key, reply, ringSeven());
          writeRingForests();
        }
        return reply;
      },
    },
    drawer: buildingView.attachForests(
      enuFrameAt(anchors.origin),
      woodsKnobs.forestFarM,
    ),
    pane: el("scene"),
    requestRender: () => {
      buildingView.repaint();
      followTreeCount();
    },
    farM: woodsKnobs.forestReachM,
    nearM: woodsKnobs.forestNearM,
    now: () => performance.now(),
    onState: (state, counts) => {
      if (state !== "loading") writeStatus();
      forestsSettled.notify({ state, ...counts });
    },
    onSettled: (on) => forestsSwitch.settled(on),
    onFailure: (error) => forestsSwitch.failed(error),
  });
  forestLayer.setEnabled(forestSwitchState.selected());
  buildingView.bindForestLayer(forestLayer, forestSwitchState.selected);
  const frameOfTarget = (view: CameraView): LatLng =>
    enuFrameAt(anchors.origin).toLatLng({
      x: view.target.x,
      y: -view.target.z,
    });
  followForests = (view) => forestLayer.setTarget(frameOfTarget(view));
  forestLayer.setTarget(frameOfTarget(buildingView.cameraView()));

  /** The perf log's load times are each taken once, at their first pass. */
  const cityArrival = createCityArrival({
    // With the ring the city is whole only once the ring has settled, so the
    // orbit's frames time the seven cells, not their load.
    waitsForRing: ringOn,
    firstPart: () => {
      // The perf log's time to the centre's first draw, stamped by the
      // frame that draws it.
      buildingView.loadDrawn("centre");
    },
    cityDrawn,
  });
  buildingView.noteLoad({ ring: ringOn });
  if (ringOn) el("scene").dataset["ring"] = "loading";
  /**
   * Shows the ring's state on the pane (`data-ring`, for the browser suite)
   * and in the perf log's `load`: after each reply that was drawn, and at
   * once for a failed cell, which changes nothing drawn.
   */
  const showRing = (ringNow: RingStatus, owed: number): void => {
    const pane = ringPaneState(ringNow, owed);
    const scene = el("scene");
    scene.dataset["ring"] = pane.ring;
    scene.dataset["ringCells"] = pane.cells;
    writeRingForests();
    buildingView.noteLoad({
      ringCells: {
        held: ringNow.held,
        wanted: ringNow.wanted,
        failed: ringNow.failed,
      },
    });
    // The last cell is drawn and its forest tiles asked again.
    if (pane.ring === "ready" && cityArrival.ringSettled()) {
      buildingView.loadDrawn("ring");
    }
  };
  const tagSoftening = tagSofteningAtBoot(window.location.search);
  const nightStreets = () => nightLights !== undefined;
  /**
   * What a build of the city depends on, read when a request is posted: the
   * refresh and the loop that asks for the owed cells send the same, so two
   * parts of one city never differ in it.
   */
  const cityChoices = {
    // THE SCHEME: AR always builds its own, and the choice and the link
    // stay as they are. The same pure rule (`resolveLook`) the switch's
    // echo is checked against.
    colourScheme: () =>
      resolveLook(selectColourScheme(store.getState()), {
        ar: arSession !== undefined,
      }),
    // THE BUILDS THE PAGE DRAWS, so the worker builds again what a reply
    // that never reached the page (an aborted pass) had brought.
    drawn: () => ({
      ...drawnKeys(city),
      ...(heightsVersion === undefined ? {} : { heights: heightsVersion }),
    }),
    // THE GROUND TINT ONLY WHERE A GROUND IS DRAWN: AR shows no ground plane,
    // so its passes skip the tint's rasterise, transfer and texture.
    groundTint: () => arSession === undefined,
    // AR draws the same buildings, so its roofs follow the choice too.
    inventedRoofs: () => selectInventedRoofs(store.getState()),
    markings: () => selectMarkings(store.getState()),
    // THE EXACT WATER lies on the ground plane, which AR does not draw.
    water: () => waterLook !== "paint" && arSession === undefined,
    // SO DO THE DETAILS of the ground and of what stands near the camera.
    detail: () =>
      arSession === undefined ? cityDetail : cityDetailInAr(cityDetail),
    // THE LINK'S SOFTENING of mapped colours (?tagsoft=), read once at boot.
    tagSoftening: () => tagSoftening,
    nightStreets,
    // THE WORKER'S MEMORY travels only for the perf log (`perf=1`).
    reportMemory: () => woodsKnobs.perf,
  };
  /**
   * Ends the wait of the switches that rebuild the city, its choice kept;
   * with the choices of a failed build, the one that asked for it turns back.
   */
  const endBuildSwitches = (failed?: MeshBuildChoices): void => {
    schemeSwitch.failed(failed?.colourScheme);
    roofsSwitch.failed(failed?.inventedRoofs);
    markingsSwitch.failed(failed?.markings);
  };
  /**
   * A switch is done when the WHOLE city shows its choice, not at the first
   * cell: the cells around the user are rebuilt after it, for seconds in a
   * big city. With no cell to build there is nothing to wait for.
   */
  const settleBuildSwitches = (): void => {
    if (city.owed > 0) return;
    const part = wholeCityPart(city);
    if (part === undefined) {
      endBuildSwitches();
      return;
    }
    schemeSwitch.meshDrawn(part.colourScheme);
    roofsSwitch.meshDrawn(part.inventedRoofs);
    markingsSwitch.meshDrawn(part.markings);
  };
  /**
   * Puts the ground on these heights, and all that stands on it but the city:
   * the caller draws that in the same turn, or one frame shows it floating.
   */
  const takeGround = (
    field: HeightfieldData | undefined,
    centreEnu: { readonly x: number; readonly y: number } | undefined,
    version: number | undefined,
  ): void => {
    terrain = field && heightfieldFrom(field);
    heightsVersion = version;
    buildingView.setTerrain(terrain, centreEnu);
    // The forests stand on the ground: each tile is re-heighted in turn.
    forestLayer.terrainChanged();
    // THE CELL GRID STANDS ON IT TOO: its heights are fixed when it is built. Only a new
    // snapshot builds it otherwise, and heights can come long after that one.
    const { snapshot } = selectOsmView(store.getState());
    if (snapshot !== undefined) drawGrid(snapshot);
    // AND THE QUEST MARKS FOLLOW THE GROUND THEY MARK. Their height
    // is measured from this field, so replacing it without re-deriving them
    // is what left them ~100 m under the AR city. See `drawQuestBeacons`.
    drawQuestBeacons();
  };
  /** Takes a reply's city in, and tells everything that follows the city. */
  const takeCity = (update: CityUpdate): void => {
    city = applyCityUpdate(city, update);
    const { heights } = update;
    // The same ones can have come with the terrain's own reply meanwhile.
    if (heights !== undefined && heights.version !== heightsVersion) {
      takeGround(heights.field, heights.field.centreEnu, heights.version);
    }
    // New features or a new window: the forest tiles that waited ask again,
    // also those of a cell whose buildings failed.
    if (update.part !== undefined || update.failed !== undefined) {
      forestLayer.dataChanged();
    }
    settleBuildSwitches();
    const part = update.part;
    if (part === undefined) return;
    // THE PAGE'S COLOURS FOLLOW THE BUILT SCHEME, not the choice, so the
    // ground never changes before the buildings it belongs with and AR's
    // build gets its own scheme's ground (`city-look.ts`).
    // The light follows the drawn scheme too: the blend's light comes
    // and goes with a blend build (and AR's own build), at once.
    sunFollow.followMeshScheme(part.colourScheme);
    // After `dataChanged()`, so the orbit's forest wait reads the layer
    // asked for this city's tiles.
    cityArrival.partDrawn();
  };
  /** What a reply says beside its city: the worker's report and the ring. */
  const takeReport = ({
    memory,
    stepTimes,
    ring,
  }: Pick<UpdateResult, "memory" | "stepTimes" | "ring">): void => {
    if (memory !== undefined) buildingView.noteLoad({ worker: memory });
    if (stepTimes !== undefined) buildingView.noteLoad({ stepTimes });
    if (ring !== undefined) ringFollowUp?.drawn(ring, city.owed);
  };
  const refresh = createRefreshCycle({
    ...cityChoices,
    store,
    actions,
    worker,
    anchors,
    // THE DATUM THE MESH MUST STAND ON. A getter, not a value: this cycle
    // outlives an AR session and the datum changes with the mode. Reading the
    // one held value here is what keeps the mesh build's declared datum and the
    // terrain load's requested datum identical: the worker's gate compares
    // them, and two independent samples would be two chances to disagree.
    geoidUndulationM: () => arUndulationM,
    // A FAILED CITY BUILD names its choices; reported before the error
    // reaches the store, so the switch reverts only its own failed build.
    onBuildFailed: endBuildSwitches,
    // WHAT DRIVES BOTH LOADING INDICATORS. Not the store's `loading.phase`:
    // this cycle dispatches `fetchStarted` once, above the ring loop, and every
    // ring's `snapshotReady` sets the phase back to idle — so the phase is idle
    // for most of a wait that can run to a minute.
    onBusyChange: setRefreshBusy,
    // THE RING'S STATE AND THE WORKER'S MEMORY, after the pass is drawn.
    onLoadReport: takeReport,
    // THE CLICK-PATH BREAKDOWN, one line per ring. `console.info` rather than
    // the status bar for the reason `describeGeoEventStats` uses it: this is a
    // developer diagnostic and the status line already carries the cell counts
    // a user reads.
    //
    // ALWAYS ON, not behind a flag. The alternative risks the numbers
    // existing only when someone remembers to enable them — and the whole
    // reason this instrument exists is that the click path went six weeks
    // unmeasured while looking measured. Three lines per click is the cost.
    onTimings: (timings) => {
      // eslint-disable-next-line no-console -- the breakdown's only output.
      console.info(describeClickTimings(timings));
    },
    // THE CLICK-LEVEL LINE, after the three ring lines. Its `page-residual` is
    // the only place time spent OUTSIDE the worker round trips can appear —
    // the per-ring residual cancels page time out by construction.
    onClickSummary: (summary) => {
      // eslint-disable-next-line no-console -- the breakdown's only output.
      console.info(describeClickSummary(summary));
    },
    // EVERY PASS brings the areas and the below-surface outlines: a
    // widening ring or a layer switch changes them while the city stands.
    // The parts already held stay until a new one replaces them
    // (`held-city.ts`).
    onCity: ({ city: update, slabs, underground }) => {
      // EVERY REFRESH TRIES WHAT FAILED AGAIN, so the notes start anew.
      city = {
        ...withoutTrouble(city),
        // ABSENT when the same pass brought them ahead of the houses.
        ...(slabs === undefined ? {} : { slabs }),
        ...(underground === undefined ? {} : { underground }),
      };
      takeCity(update);
    },
    redraw: () => {
      redrawCity();
      writeStatus();
    },
  });

  // THE CELLS AROUND THE USER, one at a time between two refreshes. Also with
  // `ring=off`: the cells visited before stay part of the city.
  const cityLoop = createCityLoop({
    mayAsk: () =>
      !refresh.busy && selectOsmView(store.getState()).snapshot !== undefined,
    ask: (signal) =>
      worker.call(
        "cityPart",
        {
          position: selectOsmView(store.getState()).position,
          frameOrigin: anchors.origin,
          colourScheme: cityChoices.colourScheme(),
          drawn: cityChoices.drawn(),
          groundTint: cityChoices.groundTint(),
          inventedRoofs: cityChoices.inventedRoofs(),
          markings: cityChoices.markings(),
          water: cityChoices.water(),
          detail: cityChoices.detail(),
          ...(tagSoftening === undefined ? {} : { tagSoftening }),
          nightStreets: nightStreets(),
          reportMemory: cityChoices.reportMemory(),
        },
        { signal },
      ),
    onBuilt: (reply) => {
      const before = city;
      const groundBefore = terrain;
      takeCity(reply.city);
      // ONLY LOGGED AND NAMED IN THE STATUS LINE. Nobody asked for this cell
      // just now, so it raises no message, and no switch turns back for it.
      if (reply.city.failed !== undefined) {
        reportFailedBuild(failedBuildError(reply.city.failed));
      }
      if (!sameDrawing(before, city) || terrain !== groundBefore) redrawCity();
      takeReport(reply);
      writeStatus();
    },
    onFailed: (error) => {
      reportFailedBuild(error);
      city = withoutAnswer(city);
      // The loop rests now, so a switch would wait for cells nobody asks for.
      endBuildSwitches();
      writeStatus();
    },
  });

  if (ringOn) {
    ringFollowUp = createRingFollowUp({
      busy: () => refresh.busy,
      // A REFRESH ONLY WHERE NOTHING IS SHOWN. For a missing own cell the
      // worker waits by itself: a refresh with every neighbour that comes
      // would ask the refusing servers for it again each time.
      ask: () => {
        if (selectOsmView(store.getState()).snapshot === undefined) {
          void refresh();
        } else cityLoop.wanted();
      },
      show: showRing,
    });
  }

  // --- intent in ----------------------------------------------------------

  // Clicking the map moves the "user", which is how a walk is simulated without
  // a phone — and crossing a res-11 boundary is what exercises the chunk cache.
  mapView.map.on("click", (event: { latlng: { lat: number; lng: number } }) => {
    // ARMED HERE, AND THIS IS THE ONLY PLACE IT CAN BE. Every position-driven
    // refresh — this click, a GPS fix, the walking agent, the AR controller —
    // arrives at `refresh` through the one `positionChanged` subscriber, which
    // cannot tell them apart. The toast is for a refresh the user asked for, so
    // intent is latched where it is still known. See `loading-announcer.ts`.
    loadingAnnouncer.arm();
    store.dispatch(
      actions.positionChanged({
        lat: event.latlng.lat,
        lng: event.latlng.lng,
      }),
    );
  });
  categorySelect.addEventListener("change", () => {
    loadingAnnouncer.arm();
    store.dispatch(actions.categoryChanged(categorySelect.value));
  });
  showBelow.addEventListener("change", () => {
    store.dispatch(actions.showBelowThresholdChanged(showBelow.checked));
  });
  /**
   * Puts the geo-event button in line with the state, plus the one thing that
   * is not state: whether a search is in flight.
   *
   * DERIVED, NOT WRITTEN AT THE CALL SITE. The label used to be assigned on
   * success and reset on failure, so it could describe markers that were no
   * longer there and vice versa. Reading it from `(busy, position, geoEvent)`
   * also makes the distance re-read as the user walks, which is the behaviour
   * F56 wanted and a frozen string could not give.
   */
  const paintGeoEventButton = (busy = geoEventButton.disabled): void => {
    const view = selectOsmView(store.getState());
    geoEventButton.disabled = busy;
    geoEventButton.textContent = geoEventButtonLabel(busy);
    // THE READOUT, NOT THE BUTTON, CARRIES THE DISTANCE NOW (F4a). Repainted
    // from the same `(position, geoEvent)` the label used to be a function of,
    // which is what makes it re-read as the user walks — F56's recorded win,
    // and the thing a constant label would otherwise have deleted.
    const readout = geoEventReadout(view);
    questReadout.textContent = readout;
    questReadout.hidden = readout === "";
  };

  /**
   * The geo-event search, wired HERE rather than where the button is looked up,
   * because it needs `refresh` — see `geo-event-cycle.ts` for why a successful
   * search republishes at all.
   */
  const runGeoEventSearch = createGeoEventCycle({
    store,
    actions,
    worker,
    setBusy: paintGeoEventButton,
    republish: () => refresh(),
    // THE TWO THINGS THAT REPLACE THE BUTTON'S OLD LABEL (F4a, F4c, DEC-U12).
    //
    // The description used to BE the button, which is why it grew and shrank on
    // every press. It now goes to the toast — where it is a result announcement
    // rather than a control's caption — and the map pans to the winner so the
    // marker is actually on screen, which is what F56's label existed to
    // substitute for.
    //
    // `panTo`, NOT `centreOn`: that one moves the user's own marker first, so
    // reusing it would teleport the user onto the quest.
    onFound: (event) => {
      const view = selectOsmView(store.getState());
      toast.show(describeGeoEvent(view.position, event));
      const nearest = event.picks[0];
      if (nearest === undefined) return;
      mapView.panTo(nearest.position);
      // AND THE 3D VIEW FOLLOWS (owner decision, 2026-08-23). The map panned
      // and the camera did not, so the 3D quest beacon N6 added could sit
      // outside the frustum at the exact moment the user asked where the quest
      // was — measured at ~370 m out in the demo's own fixture, off screen.
      //
      // `lookAtFrom` KEEPS THE CURRENT DIRECTION AND DISTANCE, which is why it
      // is the right primitive rather than a fresh camera pose: the operator's
      // zoom and viewing angle are theirs, and a search should move WHERE they
      // are looking, not how. It is the same read-side discipline DEC-R13-7
      // chose for restoring a shared link.
      //
      // ON THE SEARCH, NOT ON THE STORE SUBSCRIBER that draws the beacons: the
      // camera should move because the user asked a question, not every time
      // the held event is re-rendered — and clearing a quest must not fling the
      // view anywhere.
      const placement = questBeaconPlacements(
        [nearest],
        enuFrameAt(anchors.origin),
        terrain,
      )[0];
      if (placement !== undefined) {
        // AIMED AT THE MARK, NOT AT THE GROUND UNDER IT, and the first version
        // aimed at `groundY`. The beacon occupies 10.8 m to 26 m above that,
        // and `lookAtFrom` preserves the CURRENT distance — so at any zoom
        // closer than roughly 45 m the call meant to pull the marker into
        // frame pushed it off the top instead. Caught by the PR #344 review.
        //
        // `placement.y` is the mark's own origin, which is what the user is
        // looking for; the line down to the ground follows it into view.
        buildingView.lookAtFrom(
          { x: placement.x, y: placement.y, z: placement.z },
          buildingView.cameraView().distanceM,
        );
      }
    },
    // W7's benchmark line. `console.info` rather than the status bar: it is a
    // developer diagnostic taken once per press, and the status line is already
    // carrying the cell counts a user reads. `describeGeoEventStats` puts the
    // three phase timings first, because which one dominates is what picks the
    // lever DEC-G7 defers to.
    onStats: (stats) => {
      // eslint-disable-next-line no-console -- the benchmark's only output.
      console.info(describeGeoEventStats(stats));
    },
  });

  /**
   * The quest search, COALESCED (DEC-U13).
   *
   * WHY THE WRAPPER EXISTS, and it was claimed before it did. DEC-U13 makes the
   * category picker live while a search runs, so two searches can genuinely be
   * asked for in quick succession — and `worker.call` is a plain id-keyed RPC
   * with no coalescing of its own, so both would resolve and both would
   * dispatch, in completion order. That is the stale-wins race the decision was
   * written to prevent.
   *
   * `latestOnly` gives the three things the decision asked for: at most one
   * search in flight, the newest input winning, and the abandoned run's late
   * result discarded rather than published.
   *
   * **The comment on the button's handler asserted this before it was true.**
   * It named a `latestOnly` "inside `createGeoEventCycle`" that did not exist;
   * what actually discarded a superseded result was a category comparison deep
   * in the cycle, and that only guarded the store publish — not the toast or
   * the map pan. Found by the milestone review.
   */
  const findGeoEvent = latestOnly(async (requested: number | undefined) => {
    await runGeoEventSearch(requested);
  }, reportFailed("quest search"));

  /**
   * The agent's order, wired HERE because it needs the worker and the anchor.
   *
   * WRAPPED IN `latestOnly` for the reason `refresh` is: the scene stays
   * clickable while a route is being planned, and a route search is synchronous
   * inside the worker — an `abort` cannot preempt it, so the honest guarantee is
   * "the newest click wins", not "the superseded one is cancelled". Without the
   * wrapper two clicks would draw two routes in whichever order they settled.
   */
  const planAgentRoute = createAgentCycle({
    worker,
    // WHERE THE AGENT IS, falling back to the user only before it has been
    // anywhere. DEC-R11-3 says "select an agent, click a destination"; with
    // exactly one agent there is nothing to select, so the user's position is
    // where it STARTS — not where it permanently lives.
    //
    // Reading the user's position for both is what shipped first, and it made
    // the agent teleport: a second order without moving planned from the user
    // again, and `followRoute` snapped the cone back to that start before it
    // began walking. Raised in review on #274.
    agentAt: () => {
      const standing = buildingView.agentAt();
      if (standing === undefined)
        return selectOsmView(store.getState()).position;
      // The same scene→ENU→lat/lng conversion the click uses, and deliberately
      // the same expression: two spellings of the north reflection is how they
      // come to disagree.
      return enuFrameAt(anchors.origin).toLatLng({
        x: standing.x,
        y: -standing.z,
      });
    },
    frameOrigin: () => anchors.origin,
    // Routes go over the roofs the city draws.
    inventedRoofs: () => selectInventedRoofs(store.getState()),
    setBusy: (busy) => {
      // ON THE CANVAS, because the canvas is what was clicked — there is no
      // button to relabel. `index.html` turns this into `cursor: progress`, and
      // the e2e reads the attribute for the same reason it reads
      // `data-frame-origin` rather than a screenshot.
      el("scene").dataset["routing"] = String(busy);
    },
    showRoute: (route) => {
      buildingView.followRoute(
        scenePathOf(route, enuFrameAt(anchors.origin), ROUTE_LIFT_M),
      );
    },
    // `nonFatalError`, never `fetchFailed`: a route that could not be planned
    // says nothing about whether the map on screen is good, and `fetchFailed`
    // clears the snapshot and every selection. Same split the geo-event cycle
    // and the locate control already use.
    report: (message) => store.dispatch(actions.nonFatalError(message)),
  });
  // ONE `latestOnly` CHANNEL FOR EVERY WAY OF ORDERING (stage 3, DEC-R13-6).
  // A cell click and a ground click are the same intent — "go there" — so they
  // must supersede each other; two wrappers would let a cell order and a ground
  // order both be in flight, and the loser would draw its route over the winner.
  // Taking a `LatLng` rather than a `ScenePoint` is what makes that possible:
  // the cell branch already knows a position and would otherwise have to invent
  // scene coordinates only for this function to convert them straight back.
  const orderAgent = latestOnly(planAgentRoute, reportFailed("agent order"));
  orderAgentTo = (point) => {
    // SCENE → ENU → LAT/LNG, through the anchor's own frame. `z` is negated
    // because the scene puts north at `-z`; doing it here rather than in
    // `pick.ts` keeps that module free of the frame, which is re-taken on a
    // teleport and would go stale in a second copy.
    const frame = enuFrameAt(anchors.origin);
    void orderAgent(frame.toLatLng({ x: point.x, y: -point.z }));
  };
  /**
   * How often the moving camera may rewrite the URL.
   *
   * A SAMPLE INTERVAL, NOT A QUIET PERIOD, and that distinction was learned the
   * hard way: this was a 400 ms debounce first, and it never fired once in a
   * real browser. `enableDamping` keeps easing the camera after the pointer is
   * released, and this view renders on demand — so each `change` schedules a
   * frame, the frame updates the controls, and damping fires `change` again,
   * measured at about one event per 200 ms until it converged. A deadline that
   * moved with each event never arrived. See `throttle.ts`.
   *
   * 400 ms is far longer than a frame and far shorter than the pause before
   * anyone reaches for the address bar, so a pan writes a handful of times while
   * it happens and is correct the moment it stops.
   */
  const CAMERA_URL_SAMPLE_MS = 400;

  /** A far link's distance while the camera waits for the globe. */
  let linkDistanceM: () => number | undefined = () => undefined;
  const writeCameraView = throttle((view: CameraView) => {
    // SCENE → ENU → LAT/LNG, the same conversion `orderAgentTo` makes and for
    // the same reason: `z` is negated because the scene puts north at `-z`, and
    // doing it here keeps the view free of a frame that is re-taken on every
    // teleport. THAT CONVERSION IS ALSO WHAT MAKES THIS SAFE — DEC-R12-5
    // rejected a camera pose because one recorded against a scene anchor is
    // meaningless after a re-anchor, and a lat/lng target has no anchor in it.
    const frame = enuFrameAt(anchors.origin);
    writeCamera(placeUrl, {
      target: frame.toLatLng({ x: view.target.x, y: -view.target.z }),
      distanceM: distanceToWriteM(view.distanceM, linkDistanceM()),
    });
  }, CAMERA_URL_SAMPLE_MS);
  reportCameraView = (view) => writeCameraView(view);

  // H2 — THE MAP'S +/- NOW DRIVE THE 3D CAMERA.
  //
  // `zoomend`, not `zoom`: Leaflet fires `zoom` continuously through a pinch or
  // an animated button press, and re-aiming the camera on every one of those
  // fights the user's gesture and rewrites the shareable camera URL dozens of
  // times per interaction (`writeCameraView` is sampled, but the target moves
  // regardless). `zoomend` is one event per settled zoom.
  //
  // THE TARGET IS KEPT, only the distance changes — `lookAtFrom` is the
  // read/write pair's write side and preserves the camera's direction, so this
  // dollies rather than teleporting. The TARGET is moved by the drag follow
  // below (DEC-L4), which is the other half of the same binding: zoom drives
  // the distance, a drag drives the target.
  mapView.map.on("zoomend", () => {
    const canvas = el("scene");
    const height = canvas.clientHeight;
    const distanceM = cameraDistanceForZoom({
      zoom: mapView.map.getZoom(),
      latDeg: mapView.map.getCenter().lat,
      paneWidthPx: mapView.map.getContainer().clientWidth,
      // A zero height would divide to Infinity; the conversion rejects a
      // non-finite aspect and falls back to its clamp, but computing NaN here
      // and relying on that is a worse contract than not producing it.
      aspect: height > 0 ? canvas.clientWidth / height : 1,
      vfovDeg: CAMERA_VFOV_DEG,
    });
    buildingView.lookAtFrom(buildingView.cameraView().target, distanceM);
  });

  // L4 — DRAGGING THE MAP NOW CARRIES THE 3D CAMERA (DEC-L4).
  //
  // "Ich hätte gerne auch dass wenn man in der 2d Karte die Karte verschiebt,
  // die Kamera in der 3d Szene an die gleiche Stelle springt." This REVERSES the
  // note that used to sit on the `zoomend` handler above — panning was excluded
  // on purpose, and the person who excluded it asked for it back.
  //
  // `recentre`, NOT a new conversion: it takes an ENU point, applies the scene
  // flip and moves the camera by translation only at the current distance. It is
  // the same call the map CLICK already makes through the position subscriber,
  // which is exactly the behaviour the request compared itself to.
  //
  // ONLY WHEN A HUMAN MOVED THE MAP, which is what the latch is for. A quest
  // search pans the map and then aims the camera at the beacon's own height; the
  // locate button and the site picker recentre on the user. Every one of those
  // raises `moveend`, and a blanket rule would fire on them and re-aim at ground
  // level — undoing a fix made in the PR #344 review.
  // ⚠️ ARMED ON `dragend` AND NOTHING ELSE. The first version also armed on
  // `zoomstart`, to cover a drag that becomes a pinch — and that was a
  // regression, caught by the milestone review and then measured: Leaflet
  // raises `moveend` for a ZOOM as well as for a pan, so every wheel or button
  // zoom consumed the latch and snapped the camera's target to the map centre,
  // ~100 m in the e2e fixture. That silently undid the `zoomend` handler's
  // "the target is kept", which matters because the two targets diverge
  // routinely — a map click recentres the camera without moving the map, a 3D
  // drag moves the target without moving the map.
  //
  // `dragend`, not `dragstart` (PR #347 review): a latch armed for the whole
  // gesture was stolen by any programmatic `moveend` landing mid-drag — the
  // locate fix arriving while the user dragged consumed it, re-aiming the
  // camera at the recentre AND ignoring the drag when it ended. Leaflet fires
  // `dragend` before both `moveend` branches (direct, and via the inertia
  // glide), so the drag's own `moveend` still finds the latch armed and the
  // centre is still read inertia-safe on `moveend`, never at `dragend`.
  //
  // The pinch case is the accepted cost and is smaller: the camera lands on the
  // centre at the moment the second finger arrived rather than on the final
  // one (`Draggable.finishDrag` fires `dragend` there too). `boot-and-shell.spec.js`
  // guards both halves.
  const mapDrag = createMapDragLatch();
  mapView.map.on("dragend", () => {
    mapDrag.gestureStarted();
  });
  //
  // ⚠️ AND IT MOVES THE CAMERA WITHOUT LOADING ANYTHING. A map CLICK dispatches
  // `positionChanged`, which re-anchors, refetches the working set and loads
  // terrain; a drag does none of that, because it is a LOOK rather than a move
  // — the same distinction `panTo` and `centreOn` are separated by. Drag far
  // enough and the 3D view is aimed past the built mesh, at empty space, with
  // no status line saying so. Recorded rather than fixed: making a drag fetch
  // would make an idle gesture the most expensive thing in the app, and making
  // it move the user would teleport them. Flagged to the owner as a decision.
  mapView.map.on("moveend", () => {
    if (!mapDrag.moveEnded()) return;
    const centre = mapView.map.getCenter();
    buildingView.recentre(
      enuFrameAt(anchors.origin).toEnu({ lat: centre.lat, lng: centre.lng }),
    );
  });

  // AND THE READ SIDE, WHICH IS THE HALF MOST EASILY FORGOTTEN: a link nothing
  // honours is worse than no link. Applied once, at boot, after the anchor
  // exists — a later application would fight the user's own dragging.
  const startCamera = parseCameraTarget(window.location.search);
  if (startCamera !== undefined) {
    if (worldShown) {
      linkDistanceM = () => startCamera.distanceM;
    }
    const enu = enuFrameAt(anchors.origin).toEnu(startCamera.target);
    buildingView.lookAtFrom(
      { x: enu.x, y: 0, z: -enu.y },
      cityDistanceM(startCamera.distanceM),
    );
  }
  // The view keys, read once like the target above: the heading and tilt a
  // link pins, then the hands-off orbit that samples timed frames from that
  // view. The orbit starts once the boot has landed, a full city mesh is
  // drawn and the forests are drawn (`boot-orbit.ts`, below at the boot's
  // end).
  const startAngles = parseCameraAngles(window.location.search);
  if (startAngles.yawDeg !== undefined || startAngles.pitchDeg !== undefined) {
    buildingView.setViewAngles(startAngles);
  }
  const orbitSeconds = orbitSecondsAtBoot(window.location.search);
  // `groundswitch`: the orbit switches the ground to the painted mode that
  // far into its turn, through the picker's own path (so the perf log lists
  // it as a switch), and its first frame is timed among the turn's.
  const groundSwitchS = groundSwitchSecondsAtBoot(window.location.search);

  orderAgentToCell = (cell) => {
    // THE CELL CENTRE, NOT THE RAYCAST POINT (DEC-R13-6). The cell is what the
    // user aimed at, and the route is planned in cells anyway — using the exact
    // hit would quantise to the same cell in the common case and to the
    // neighbour at a grazing angle, which is a different destination than the
    // one the details panel just opened on.
    const [lat, lng] = cellToLatLng(cell);
    void orderAgent({ lat, lng });
  };

  const geoEventPicker = new GeoEventPicker({
    container: el("geo-event-picker"),
    onSearch: (requested) => void findGeoEvent(requested),
    onClear: () => store.dispatch(actions.geoEventFound(undefined)),
  });

  /**
   * One meaning on every press: search for an event at the current time, and
   * open the picker if it is closed. The button does not toggle; a press with
   * an event already on the map re-runs the search, which within one
   * quarter-hour finds the same event (the event is a pure function of tile and
   * quarter-hour), while the open picker is where another time is chosen.
   *
   * The dialog opens on the HELD event's time rather than on now, so the common
   * edit is "the same place two hours later".
   */
  geoEventButton.addEventListener("click", () => {
    // THE PICKER OPENS ON THE FIRST PRESS (F4f, DEC-U13), alongside the search
    // rather than instead of it.
    //
    // It used to take two presses: the first searched, and only a second — with
    // an event already held — opened the picker. That made the second press
    // mean something different from the first, and the owner asked for the
    // choice to be visible immediately.
    //
    // AND IT IS LIVE WHILE THE SEARCH RUNS (DEC-U13), chosen over
    // visible-but-disabled. The picker and the map must agree once things
    // settle, which `latestOnly` around `findGeoEvent` is what delivers — see
    // its definition. The accepted cost is that flipping rapidly on a slow
    // connection completes nothing until you stop.
    //
    // OPENED ONLY WHEN IT IS CLOSED. `open()` refills the date and time inputs
    // from the held quest, so calling it unconditionally would silently discard
    // whatever the user had just typed — press the button after editing the
    // time and your edit is replaced by the old value. The previous two-press
    // design closed on the second press and could not hit this.
    const held = selectOsmView(store.getState()).geoEvent;
    if (!geoEventPicker.isOpen) {
      geoEventPicker.open(new Date(held?.eventTime ?? Date.now()));
    }
    void findGeoEvent(undefined);
  });

  /*
   * AR MODE (DEC-12, AR milestone 1).
   *
   * The button's appearance is DERIVED by `arButtonState` from three facts and
   * repainted whenever any of them changes; nothing here toggles `hidden` or
   * `disabled` directly. That is what keeps DEC-12's rule — the map stays,
   * always — from becoming a function of AR support by accident.
   *
   * THE ORIGIN IS THE FRAMEWORK'S `zero`, not the demo's position. The demo's
   * position moves on every map click; `zero` is taken from the first GPS fix
   * and is what the fusion's alignment matrix is expressed against. Anchoring
   * anywhere else means the camera and the city disagree by however far the
   * two have drifted. See `ar-origin.ts`.
   */
  /**
   * The geoid, decoded once and only if AR is used.
   *
   * LAZY BY DESIGN: the grid is ~170 KB behind its own entry point precisely so
   * an app that never needs absolute heights never pays for it, and the desktop
   * path never does. Owner decision 2026-08-12 chose `egm96Geoid()` over a
   * regional constant -- it is the C# reference sampled to 1 degree, and at
   * Cologne its worst case is 0.59 m against a DEM that is metres out.
   */
  let geoidModel: GeoidModel | undefined;
  /**
   * A DYNAMIC import, which is what makes the claim above true.
   *
   * The first version imported `egm96Geoid` statically and deferred only the
   * decode — so every desktop page load shipped the ~176 KB base64 grid it
   * never uses, while the comment claimed the opposite. `egm96.ts` statically
   * imports the grid module, so nothing short of a dynamic import keeps it out
   * of the main chunk.
   *
   * Awaited on the AR path only, where one module fetch is invisible against a
   * WebXR session start.
   */
  const geoid = async (): Promise<GeoidModel> => {
    if (geoidModel === undefined) {
      const { egm96Geoid } = await import("osm-h3/elevation/egm96");
      geoidModel = egm96Geoid();
    }
    return geoidModel;
  };

  /**
   * The geoid undulation AR is currently using, or `undefined` on the desktop.
   *
   * **THE DEMO'S ONE ANSWER TO "what is the terrain measured from?"**, and it
   * has to be one answer because two consumers now ask: the terrain load, which
   * samples the field against it, and the mesh build, which must declare the
   * same datum so the worker's gate can tell a matching field from a stale one.
   *
   * **Resolved BEFORE the AR entry pass, which is the whole point.** The geoid
   * is a dynamic import; the first version sampled it inline in the terrain
   * request, so the terrain path awaited a module fetch while the mesh build
   * posted immediately — the mesh was therefore built against the desktop
   * field, with its window-centre datum, while the camera was lifted to
   * ellipsoidal height. The owner saw that as flying ~50 m above the buildings
   * on first entry and landing within ~4 m on the second, the second being
   * right only because the AR field was by then already held.
   */
  let arUndulationM: number | undefined;

  /**
   * Whether THIS AR session's entry pass has settled (DEC-M1).
   *
   * The entry veil holds until it has, so the user never meets the city built
   * against the desktop datum. Three things about its lifecycle are load-bearing
   * and each was a cold-review finding:
   *
   * - **Cleared when an entry STARTS**, not only when one ends. A second entry
   *   in the same page session would otherwise inherit the first one's `true`
   *   and the veil would gate on the alignment alone.
   * - **Set from the promise `startWalking` created**, held in a local — never
   *   by reading `currentPass` later, which three other paths reassign.
   * - **Set on BOTH settle paths.** A failed fetch that left this `false` would
   *   hold every entry to the ceiling for the rest of the page's life.
   *
   * The two paths that never reach `startWalking` — the geoid import failing,
   * and the session ending inside that await — both end the session, so neither
   * can strand the veil.
   */
  let arContentReady = false;

  /**
   * Which AR entry the readiness flag belongs to.
   *
   * Bumped by every press, and captured by the entry pass's own `finally`, so a
   * pass belonging to an abandoned entry cannot mark a later one ready. See the
   * capture site in `startWalking` for the failure it prevents.
   *
   * The same shape as `gps-registration.ts`'s `startGeneration`, and a cousin
   * of `latest-only.ts` — which wraps an async function rather than guarding a
   * later callback, so it does not fit here. Cross-referenced rather than
   * merged.
   */
  let arEntryGeneration = 0;

  let arSupport: ArSupport = "checking";
  let arSession: ArMode | undefined;
  /**
   * Follows the user while AR runs (milestone 3). `undefined` means the
   * position subscriber takes its ordinary, ungated path.
   *
   * SEPARATE FROM `arSession` rather than derived from it, because the two have
   * genuinely different lifetimes at the edges: the session exists for the
   * moment between `startArMode` resolving and `startWalking` being called, and
   * a fix arriving in that window must take the ungated path rather than be
   * dropped.
   */
  let arWalk: ArWalk | undefined;
  /**
   * The only surface a message can reach an immersed user on.
   *
   * INSIDE `#ar-root`, which is what `initAR` hands WebXR as `domOverlay.root`
   * — the browser composites only that subtree over the camera feed. The
   * header's status line is outside it, so anything written there during a
   * session is invisible for exactly as long as it matters (r509 review).
   */
  const arToast = createArToast(el("ar-root"));
  // THE 2D ERROR CHANNEL (N3, DEC-U10). Until this existed every non-AR
  // message went to the header status line, which is why the header had to
  // pop itself open on every error: a message written into a collapsed
  // header is a message nobody sees. This is what lets that rule retire.
  const toast = createToast(el("toast-root"));

  /**
   * Whether an AR press is still waiting for the fix it asked for (DEC-W2).
   *
   * OWNED HERE RATHER THAN IN `ar-entry.ts` because it is the one part of the
   * decision that is a lifetime rather than a rule: it has to be set by the
   * press, read by the fix that follows, and dropped on anything that
   * supersedes the intent. An offer that outlives the user's interest — or one
   * that appears because they pressed the GPS button — is a worse bug than the
   * one this replaces.
   *
   * Cleared on: entering AR, exiting AR, pressing AR again, the offer being
   * taken or dismissed, and **a locate failure** — the operation the press
   * asked for is then spent, so the offer it was waiting for must never come.
   *
   * NOT cleared by a map click or a city jump made DURING the wait, and that is
   * a deliberate gap rather than an oversight: the arriving fix re-centres the
   * view, so `shouldOfferAr` re-asks `arPressAction` at the moment that
   * matters and answers correctly either way. `syncArOffer` covers the same
   * ground once the prompt is actually on screen.
   */
  let awaitingArFix = false;

  const currentPressAction = (): ArPressAction =>
    arPressAction({
      sessionRunning: arSession !== undefined,
      hasOrigin: canEnterAr(selectZeroReference(store.getState())),
      // THE NEVER-CLEARED ONE. See its declaration for why the readout's
      // variable is the wrong one to gate entry on.
      lastFix: lastKnownFixPosition,
      viewPosition: selectOsmView(store.getState()).position,
    });

  /**
   * The last painted state, so the DOM is written only when it CHANGES.
   *
   * This runs on every dispatch, and the demo dispatches a ~931-cell snapshot
   * three times per click. The derivation is four branches and a memoised
   * selector — genuinely cheap — but `textContent =` is not a no-op even when
   * the string is identical: it tears down and recreates the text node and
   * dirties that element's layout. Guarding on the derived state rather than
   * subscribing to one slice is what makes this correct AND cheap, since the
   * button depends on framework state the demo's own change-only `subscribe`
   * helper cannot select.
   */
  let paintedAr = "";

  const paintArButton = (): void => {
    // BEFORE THE CHANGE GUARD BELOW. The offer can go stale while the button's
    // own derived state does not change at all — moving the view away turns
    // "enter" into "locate", which changes `willLocateFirst`, but a later paint
    // with an unchanged key must not leave a stale prompt on screen either.
    syncArOffer();
    const state = arButtonState({
      support: arSupport,
      willLocateFirst: currentPressAction().kind === "locate",
      active: arSession !== undefined,
    });
    const key = `${String(state.hidden)}|${String(state.disabled)}|${state.label}|${state.hint ?? ""}`;
    if (key === paintedAr) return;
    paintedAr = key;

    arButton.hidden = state.hidden;
    if (arControlWrapper !== undefined) arControlWrapper.hidden = state.hidden;
    arButton.disabled = state.disabled;
    // THE GLYPH IS CONSTANT; THE WORDING MOVES TO THE ACCESSIBLE NAME (F3a).
    //
    // The button is a 2 rem square now, and "Exit AR" does not fit one without
    // making it grow — which is the resizing defect being removed elsewhere in
    // this round. So the face always reads "AR" and `aria-label` carries the
    // state, exactly as `.locate-button` does: on touch a `title` never shows,
    // so the accessible name is the only thing that reaches everyone.
    arButton.textContent = "AR";
    // THE HINT GOES IN THE NAME, not only in `title`. "Supported but no GPS
    // fix yet" is the one state `arButtonState` distinguishes hidden from
    // disabled for — and without this its accessible name is just "AR",
    // identical to every other state, so the distinction the whole type exists
    // for never reaches anyone. `title` alone cannot carry it: this file
    // argues three lines up that a title never shows on touch.
    arButton.setAttribute(
      "aria-label",
      state.hint === undefined ? state.label : `${state.label} — ${state.hint}`,
    );
    arButton.dataset["arActive"] = String(arSession !== undefined);
    schemeSwitch.setArActive(arSession !== undefined);
    // Cleared rather than left stale: the hint explains a DISABLED state, and
    // a tooltip surviving into the enabled one describes a condition that no
    // longer holds.
    if (state.hint === undefined) arButton.title = state.label;
    else arButton.title = `${state.label} — ${state.hint}`;
  };

  const arOffer = el("ar-offer");

  /**
   * Takes the offer down.
   *
   * IDEMPOTENT AND CALLED LIBERALLY. The failure mode being designed against is
   * an offer that outlives the intent behind it, so every path that could make
   * it stale calls this rather than reasoning about whether it is showing.
   */
  const clearArOffer = (): void => {
    arOffer.hidden = true;
    awaitingArFix = false;
  };

  /**
   * Offers AR entry, if a press asked for the fix that just arrived.
   *
   * A REAL CONTROL, NOT A TOAST, and the difference is the point. A toast fades
   * on its own; this is the second half of an action the user started, so it
   * has to still be there when they look back at the screen after walking
   * outside to get a fix.
   */
  const maybeOfferAr = (): void => {
    if (
      !shouldOfferAr({
        awaitingFix: awaitingArFix,
        sessionRunning: arSession !== undefined,
        hasOrigin: canEnterAr(selectZeroReference(store.getState())),
        lastFix: lastKnownFixPosition,
        viewPosition: selectOsmView(store.getState()).position,
      })
    ) {
      return;
    }
    arOffer.hidden = false;
    paintArButton();
  };

  /**
   * Takes a showing offer down once it has stopped being true.
   *
   * The offer says "enter AR now", so it may not survive the view being moved
   * somewhere else — a map click or a jump to another city between the fix
   * landing and the user looking at the screen. Asking `arPressAction` again is
   * what keeps the prompt and the button from ever disagreeing.
   */
  const syncArOffer = (): void => {
    if (arOffer.hidden) return;
    if (currentPressAction().kind !== "enter") clearArOffer();
  };

  // The probe is a promise and the button starts hidden, so this resolves into
  // a repaint rather than blocking boot.
  void probeImmersiveArSupport().then((supported) => {
    arSupport = supported ? "supported" : "unsupported";
    paintArButton();
  });
  // A fix can land at any time, and `zero` is set by the framework rather than
  // by anything this file dispatches — so the button follows the STORE, not the
  // locate control's callback.
  store.subscribe(paintArButton);
  paintArButton();

  /**
   * Load terrain with the datum the CURRENT mode needs.
   *
   * ABSOLUTE HEIGHTS WHILE AR IS RUNNING, relief otherwise. Sent as a number
   * because the request crosses a structured clone and a GeoidModel is a
   * function. Sampled at the FRAME ORIGIN rather than per post: N varies about
   * 1 m per 100 km, so one value is uniform to ~5 cm across a 4.8 km city.
   *
   * Desktop keeps the window-centre datum: its camera is framed relative to
   * that same moving surface, so absolute heights there would put the ground
   * metres from where the view expects it.
   */
  const loadTerrainForCurrentMode = async (centre: LatLng): Promise<void> => {
    await loadTerrain({
      centre,
      frameOrigin: anchors.origin,
      // READ FROM THE HELD VALUE rather than re-sampled here (2026-08-14). The
      // mesh build must state the SAME datum in its own request or the worker's
      // gate cannot tell whether the held field matches, and two independent
      // `undulationMetres` calls are two chances to disagree. `arUndulationM`
      // is resolved once on AR entry, before the entry pass runs.
      ...(arUndulationM === undefined
        ? {}
        : { geoidUndulationM: arUndulationM }),
    });
  };

  /**
   * Resample terrain because the MODE changed, not because the user moved.
   *
   * THE DATUM ONLY CHANGES WHEN THE TERRAIN IS RESAMPLED, and entering or
   * leaving AR is exactly when it changes. Every other loadTerrain call is
   * driven by a position change -- and all three dispatchers of one (locate,
   * map click, place picker) need the 2D map, which the immersive overlay
   * replaces. Without this the geoid was plumbed all the way through and never
   * sent, so AR rendered the city ~100 m below the user.
   */
  const reloadTerrainForMode = (): void => {
    void loadTerrainForCurrentMode(selectOsmView(store.getState()).position);
  };

  /**
   * The pass a position change starts: terrain and scoring, from ONE position.
   *
   * **HOISTED OUT OF THE SUBSCRIBER SO THE AR CONTROLLER CAN AWAIT IT** (r509
   * review). The gate reopens when the pass is finished, and nothing else can
   * say when that is: `loading.phase` returns to `idle` after every ring while
   * more are still coming, and the subscriber's old `void` calls threw the
   * handles away.
   *
   * `allSettled`, NOT `all`. `Promise.all` rejects on the FIRST rejection, so a
   * failing terrain load — a dynamic `egm96` import, say — would settle this
   * while the refresh was still running, reopen the gate, and let the next fix
   * abort the run that was about to publish. That is the one thing the gate
   * exists to prevent.
   */
  const runPassFor = async (position: LatLng): Promise<void> => {
    // BOTH AT ONCE (W3). These used to be chained — `loadTerrain(p).finally(()
    // => refresh())` — so a ~55 000-post DEM grid was sampled, transferred and
    // applied before the fetch and the scoring even started. They are
    // independent work on the same worker and the wait was pure latency.
    //
    // The mesh still cannot be built on the wrong ground: the worker joins them
    // on the far side, holding the mesh build until the terrain for THAT
    // POSITION has settled (`worker/terrain-gate.ts`).
    await Promise.allSettled([loadTerrainForCurrentMode(position), refresh()]);
  };

  /**
   * The pass the position subscriber most recently started.
   *
   * How the AR controller awaits work it did not start itself: it dispatches
   * the position change, the subscriber runs synchronously and replaces this,
   * and the controller awaits what came back.
   */
  let currentPass: Promise<void> = Promise.resolve();

  /**
   * Start following the user for this session (AR milestone 3).
   *
   * THE WATCH AND THE CONTROLLER ARE STARTED TOGETHER, and that pairing is the
   * safety property rather than a convenience. A `watch: true` locate with no
   * controller behind it starves the refresh cycle - ~1 Hz fixes into a
   * `latestOnly` refresh, every run aborted by the next, nothing ever
   * published, and no error to show for it.
   */
  const startWalking = (origin: LatLng): void => {
    arWalk = startArWalk({
      origin,
      // WHERE THE DATA IN THE SCENE ACTUALLY IS, which is NOT `origin` (r509
      // review). `zero` is the first locate fix and immutable; the scene's data
      // was fetched for the store position, which a map click or a picker
      // choice moves without touching `zero`. Seeding from `origin` meant that
      // after "locate, then click 2 km away, then enter AR", every real fix was
      // ~0 m from the seed — the gate never opened and AR showed the city from
      // 2 km away, indefinitely and with no error.
      dataAt: selectOsmView(store.getState()).position,
      // THE CONTROLLER DISPATCHES THE POSITION CHANGE. Everything downstream —
      // the URL, the map marker, the anchor, the camera, the fetch — hangs off
      // that one action, so a gated fix must produce it and a rejected one must
      // not. `currentPass` is what the subscriber just started.
      refetch: async (position) => {
        store.dispatch(actions.positionChanged(position));
        await currentPass;
      },
      warn: (message) => arToast.show(message),
    });
    locateControl.startWatch();
    // AND THE FIXES NOW REACH THE FUSION, not only the fetcher (2026-08-14).
    // Started here rather than in `ar-mode.ts` on purpose: `startWalking` /
    // `stopWalking` already own the watch lifecycle and are already proven to
    // run on the Android back gesture, so the registration cannot outlive the
    // watch that feeds it. Fire-and-forget because the only awaited step is the
    // orientation permission, which must not delay the first fetch pass below.
    void gpsRegistration.start();
    // HIDDEN BUT RESIDENT. The desktop view stops drawing and hides, but
    // keeps its GL context, its compiled programs and its uploaded geometry —
    // so leaving AR is instant rather than a 2.8 km mesh rebuild. Two live
    // contexts on the phone is the accepted cost of that.
    buildingView.suspend();
    // ONE PASS ON ENTRY, AND IT IS NOT OPTIONAL (r509 review). The absolute
    // datum is baked into the building/tree/POI VERTICES by the worker, and
    // that only happens in the `update` handler — the `terrain` handler just
    // replaces the field and settles the gate. So `reloadTerrainForMode()`
    // alone moved the ground plane (which AR does not even draw) and left
    // every building at the window-centre datum: a ~98 m vertical error
    // disguised as a fusion bug. Without this the datum would first apply
    // after 100 m of walking, and never for a user who stands still.
    const entryPass = runPassFor(selectOsmView(store.getState()).position);
    currentPass = entryPass;
    // THE VEIL'S SECOND CONDITION (DEC-M1), taken from the promise created HERE
    // rather than from `currentPass`, which the position subscriber and the
    // session teardown both reassign. `finally`, so a failed fetch opens the
    // gate too: holding the veil to its ceiling on every entry would be a worse
    // outcome than showing a city one ring short.
    //
    // ⚠️ AND KEYED ON THE ENTRY THAT STARTED IT (milestone review, finding 1).
    // Clearing the flag in `enterAr` does not cancel the PREVIOUS entry's
    // pending pass, and backing out of a slow entry to try again is the common
    // case — `ar-mode.ts` says so by name. Without this generation check, entry
    // #1's pass settling would open entry #2's veil while ITS rebuild was still
    // running: the desktop-datum city uncovered, which is the whole failure
    // DEC-M1 exists to prevent, on the one path most likely to hit it.
    const generation = arEntryGeneration;
    void entryPass.finally(() => {
      if (generation !== arEntryGeneration) return;
      arContentReady = true;
    });
  };

  /** Stop following. Idempotent, and safe when AR never started. */
  const stopWalking = (): void => {
    locateControl.stopWatch();
    // PAIRED WITH THE START, in the same function, for the same reason the
    // suspend/resume pair is: the back gesture must not be able to restore one
    // without the other. Ending the session is what stops later desktop locate
    // fixes from dispatching GPS events against a null AR pose — `AnchorStarter`
    // omits this and gets away with it only because it never leaves AR.
    gpsRegistration.stop();
    // BACK TO THE WINDOW-CENTRE DATUM, cleared here so the exit pass below
    // rebuilds against it. Leaving this set would keep the desktop view's
    // buildings at ellipsoidal heights while its camera is framed relative to a
    // moving surface — the mirror of the AR-entry bug, and the gate now catches
    // it because the datum is part of the field's identity.
    arUndulationM = undefined;
    // Paired with the `suspend` in `startWalking`, and in the same function, so
    // the back gesture cannot restore one without the other — leaving the
    // desktop pane hidden after a session is a blank map with no error.
    buildingView.resume();
    arWalk?.dispose();
    arWalk = undefined;
    arToast.clear();
  };

  const enterAr = (): void => {
    awaitingArFix = false;
    clearArOffer();
    // THIS ENTRY'S OWN READINESS, cleared before the session is asked for
    // (DEC-M1). A second entry in the same page session would otherwise start
    // with the first one's `true` and uncover before its rebuild had run — and
    // the generation bump is what stops the FIRST entry's still-pending pass
    // from setting it again a moment later.
    arContentReady = false;
    arEntryGeneration += 1;
    // IN THE GESTURE, not after an await: the permission prompts WebXR raises
    // are only allowed synchronously from a user gesture.
    //
    // THE OFFER'S BUTTON IS A SECOND, FRESH GESTURE, which is what keeps that
    // true on the locate-first path as well (DEC-W2). Nothing calls this from a
    // timer or from the fix callback — the offer is shown there, and the user
    // presses it.
    void startArMode({
      container: el("ar-root"),
      store,
      buildingView,
      origin: selectZeroReference(store.getState()),
      // The CITY's frame, distinct from the GPS origin above — the mesh is
      // authored about the scene anchor and `ar-mode.ts` applies the offset.
      sceneAnchor: anchors.origin,
      enuFrameAt,
      onError: (message) => store.dispatch(actions.nonFatalError(message)),
      // The AR toast, not the store's error line: that one is outside the AR
      // overlay. The framework logs the error itself.
      onRenderError: () =>
        arToast.show(
          "The city cannot be drawn right now. If it stays away, leave AR and start it again.",
        ),
      // THE ENGAGEMENT STAMP (owner decision, 2026-08-23) — an instrument for a
      // question no gate can answer: how long the elevation estimator takes to
      // engage while a user STANDS STILL. DEC-L2's 12 s fly-in was argued partly
      // from that number, and nobody has ever measured it.
      //
      // A TOAST FIRST, because the measurement has to be taken in the field,
      // on a phone, where a console line needs a cable and a laptop — i.e.
      // where it would never actually be read. The AR readout's row is
      // width-constrained (DEC-J8), so a transient line is also the only place
      // this fits. Same reasoning as DEC-K6's trust-gate acknowledgement.
      //
      // AND ITS ABSENCE IS THE OTHER HALF OF THE MEASUREMENT: no toast in a
      // whole session means the estimator never engaged at all. Which is why
      // the console copy below is not redundant: this stamp and the entry
      // stamp share ONE single-slot toast, so whichever fires second evicts
      // the first, and a superseded stamp would read as that false "never
      // engaged". The console line survives supersession (PR #349 review);
      // the diagnostics note is the durable copy, inert in this demo today.
      onEstimateEngaged: (afterS) => {
        const line = `Elevation estimate engaged after ${afterS.toFixed(1)} s`;
        console.info(line);
        arToast.show(line);
        store.dispatch(
          recordDiagnostic({
            kind: "ar-elevation-estimate-engaged",
            atMs: nowEpochMs(),
            detail: { afterS },
          }),
        );
      },
      // WHETHER THE ENTRY REBUILD HAS SETTLED (DEC-M1). The entry veil holds
      // until this says yes, so the user never meets the city built for the
      // DESKTOP datum — which is the same ~100 m error the entry pass exists to
      // remove, and which `startWalking`'s own comment calls "not optional".
      //
      // A GETTER, read per frame, for the reason `liveMeasurements` is one: the
      // pass it reports on is started by `startWalking`, which runs AFTER this
      // object is built.
      entryContentReady: () => arContentReady,
      // AND HOW LONG THAT ACTUALLY TOOK (DEC-M1a), on the same channel and for
      // the same reason as the engagement stamp above: `ENTRY_READY_MAX_WAIT_S`
      // is a guess, and a session that reports `aligned: false` or
      // `contentReady: false` here is one where the ceiling — not the readiness
      // — ended the black screen. That is the measurement the next field run
      // has to bring back, and a console line on a phone would never be read.
      onEntryReady: ({ afterS, aligned, contentReady }) => {
        const held = [
          aligned ? undefined : "no alignment",
          contentReady ? undefined : "no content",
        ].filter((part) => part !== undefined);
        const line =
          held.length === 0
            ? `Entry ready after ${afterS.toFixed(1)} s`
            : `Entry gave up waiting after ${afterS.toFixed(1)} s (${held.join(", ")})`;
        // The console copy survives toast supersession — see the comment on
        // `onEstimateEngaged` above.
        console.info(line);
        arToast.show(line);
        // BOTH FLAGS TRAVEL WITH THE TIME, for the reason `onEntryReady` gives:
        // the duration alone cannot distinguish "ready at 2 s" from "gave up at
        // the ceiling", and that distinction is the entire measurement.
        store.dispatch(
          recordDiagnostic({
            kind: "ar-entry-ready",
            atMs: nowEpochMs(),
            detail: { afterS, aligned, contentReady },
          }),
        );
      },
      // THE AUTO ELEVATION OFFSET. Presence is the switch: the whole group is
      // omitted when the URL kill switch (`?autoElevation=off`) is set, read
      // HERE at entry so a field A/B is one reload. The sampler shares
      // `terrainReadout`'s two gates with the HUD's terrain line — the datum
      // gate matters most, because between AR entry and the entry pass
      // landing the held field is the DESKTOP one, whose `heightAt` returns
      // relief rather than an ellipsoidal height. `terrain`/`arUndulationM`
      // are read per call, like `liveMeasurements` below and safely for the
      // same reason: the closure only runs long after this body evaluated.
      ...(autoElevationEnabled(window.location.search)
        ? {
            autoElevation: {
              terrainHeightM: (enu: { x: number; y: number }) =>
                terrainReadout(terrain, enu, arUndulationM).terrainHeightM,
            },
          }
        : {}),
      // THE AR SUN SHADOW PROTOTYPE (`?sunShadow=1`): OFF unless asked for,
      // read at entry like the switch above.
      sunShadow: sunShadowEnabled(window.location.search),
      // M4. Pulled at the readout's own cadence rather than pushed, because
      // fixes arrive ~1 Hz while draw cost changes every frame.
      //
      // MEASURED FROM `zero`, the same point the far-travel warning uses: the
      // number worth watching is the drift from the frame the alignment matrix
      // is expressed against, not from the scene anchor.
      liveMeasurements: () => {
        const zero = selectZeroReference(store.getState());
        const here = lastFixPosition;
        // THE DEM UNDER THE USER (DEC-H1). `terrain` is declared further down
        // this function body, which is safe because this closure only ever RUNS
        // from a frame callback — long after the whole body has been evaluated.
        // Sampling costs one bilinear array read, twice a second — and it is
        // ACTUALLY twice a second only since the PR review of P4/P5. This
        // closure used to be called on every XR frame, with `sample` throwing
        // ~29 of every 30 results away; `ar-mode.ts` now asks the HUD whether
        // it is `due` before building any of this. The sentence above was in
        // the file, describing a cadence the code did not have, the whole time.
        //
        // `hasData` is passed through rather than folded in: `heightfieldFrom`
        // samples FLAT ZERO for a failed load, so the height alone cannot
        // distinguish "sea level" from "no DEM" and the readout must.
        const field = terrain;
        const enuHere =
          here === undefined
            ? undefined
            : enuFrameAt(anchors.origin).toEnu({
                lat: here.lat,
                lng: here.lng,
              });
        return {
          fixAccuracyM: lastFixAccuracyM,
          altitudeM: lastAltitudeM,
          altitudeAccuracyM: lastAltitudeAccuracyM,
          // TWO GATES, NOT ONE — see `terrainReadout`, which owns the reason
          // and the tests. The height keeps the datum gate from PR #311's
          // finding 3; `terrainHasData` deliberately does NOT, because a failed
          // load is `flat()` whose datum is 0 whatever undulation was asked
          // for, so gating it hid `no DEM` for exactly the fields it describes
          // (PR #312 review).
          ...terrainReadout(field, enuHere, arUndulationM),
          // THE COMPOSITION'S IDENTITY, not per-sample provenance — the
          // provider seam cannot say which member answered a given post, so
          // the readout names what was asked. See `ar-measurements.ts`.
          ...(demSourceId === undefined ? {} : { demSourceId }),
          // AND WHAT ANSWERED, in aggregate: the worker's snapshot of the
          // provider's serving counters, applied atomically with the field.
          // The HUD renders the primary's share from this.
          ...(demStats === undefined ? {} : { demStats }),
          // THE SESSION CONSTANT that makes the ZERO_GEOID trap visible. It does
          // not move while walking; it is on screen so that a `0` announces
          // itself rather than putting the whole scene ~46 m out in silence.
          ...(arUndulationM === undefined
            ? {}
            : { geoidUndulationM: arUndulationM }),
          // WHICH MODEL PRODUCED THAT NUMBER (H7). The undulation alone cannot
          // expose the `ZERO_GEOID` trap the line above exists for: a zero
          // undulation from a real model and a zero from "no geoid loaded" print
          // identically, and only the second puts the whole scene tens of metres
          // out. `describeGeoid` is the library's own answer, and for
          // `ZERO_GEOID` it returns a full warning SENTENCE rather than an id —
          // which is deliberate on its side and is why this line can never be
          // merged with another.
          //
          // Read from the resolved model, never re-derived: `geoidModel` is
          // populated by the same lazy import that produced `arUndulationM`, so
          // an absent model here means the readout says nothing rather than
          // naming a model that did not serve.
          ...(geoidModel === undefined
            ? {}
            : { geoidModelId: describeGeoid(geoidModel) }),
          ...(here === undefined
            ? {}
            : { position: { lat: here.lat, lng: here.lng } }),
          ...(lastFixAtMs === undefined
            ? {}
            : { fixAgeMs: Date.now() - lastFixAtMs }),
          metresFromAnchor:
            zero === null || here === undefined
              ? undefined
              : greatCircleDistance(
                  [zero.lat, zero.lon],
                  [here.lat, here.lng],
                  UNITS.m,
                ),
        };
      },
      onCompassSettings: (settings) => {
        // SEVEN DISPATCHES, NOT ONE (DEC-E2, extended round four).
        // `compass-influence.ts` holds why the first three cannot be collapsed:
        // "influence 0" is not "vote weight 0" — at weight 0 the steady-state
        // formula is `1 − observability`, a FULL override exactly when yaw is
        // poorly observable, and switching the prior off falls through to the
        // cold-start override, whose curve is identical.
        //
        // DISPATCH ORDER DOES NOT DECIDE PRECEDENCE HERE (corrected after
        // the PR #400 review): all seven actions write independent state
        // fields, and the library derives the alignment config from the
        // FINAL state (`alignmentConfigFromState`). The experiment combo
        // (`setCompassExperimentEnabled`) is deliberately NOT among them
        // since 2026-09-02: every key it writes is dispatched standalone
        // below, so it was config-neutral with the prior on and forced the
        // prior back on with it off - see `compass-influence.ts`.
        store.dispatch(
          setCompassRotationPriorEnabled(settings.rotationPriorEnabled),
        );
        store.dispatch(
          setColdStartOverrideEnabled(settings.coldStartOverrideEnabled),
        );
        store.dispatch(setCompassVoteWeight(settings.voteWeight));
        store.dispatch(setCompassTrustGateMode(settings.trustGateMode));
        store.dispatch(
          setCompassPairSelectionEnabled(settings.pairSelectionEnabled),
        );
        store.dispatch(
          setCompassTrustAgreeToleranceDeg(settings.trustToleranceDeg),
        );
        store.dispatch(
          setCompassWebXRConsistencyEnabled(settings.webXRConsistencyEnabled),
        );
      },
      onEnded: () => {
        // Fires for the Android back gesture too, where nothing called
        // `dispose()` — so the button has to be repainted from here as well as
        // from the click handler above.
        arSession = undefined;
        // AND THE WATCH STOPPED FROM HERE TOO. The back gesture is the whole
        // reason this is not only in the click handler: a GPS watch left
        // running after the session would keep draining the battery and keep
        // resampling terrain against an AR datum the desktop view no longer
        // uses.
        stopWalking();
        paintArButton();
        // A FULL PASS, NOT A TERRAIN RELOAD. Leaving AR changes the datum back,
        // and the datum is baked into the building/tree/POI VERTICES by the
        // worker's `update` handler — the `terrain` handler only replaces the
        // field. `reloadTerrainForMode()` here moved the ground plane and left
        // every building at the AR datum (r509 review).
        currentPass = runPassFor(selectOsmView(store.getState()).position);
        void currentPass;
      },
    }).then(async (mode) => {
      // ONLY IF A SESSION ACTUALLY STARTED. `startArMode` resolves to an inert
      // handle on a refused permission or a missing scene — assigning that
      // unconditionally left the user looking at an error toast AND a button
      // reading "Exit AR" with no session behind it, which is a state nobody
      // designed and exactly what `ar-button-state.ts` exists to prevent.
      //
      // `started` is the handle's own answer rather than a second flag here,
      // so the two cannot disagree.
      if (mode.started) {
        arSession = mode;
      }
      paintArButton();
      // WALKING STARTS ONLY WITH A REAL SESSION, and it is anchored to the same
      // `zero` the scene is — not to `anchors.origin`. The far-travel warning
      // is about drift from the GPS frame the alignment is expressed against,
      // which is the framework's `zero`; the scene anchor is a different point
      // and using it would report the wrong distance.
      //
      // Non-null whenever `started` is true: `canEnterAr` refused otherwise.
      //
      // `startWalking` ALSO RUNS THE ENTRY PASS that applies the AR datum —
      // which is why the old `reloadTerrainForMode()` is gone from here rather
      // than sitting alongside it. See the note there: a terrain load on its
      // own never rebuilds the building geometry the datum is baked into.
      const zero = selectZeroReference(store.getState());
      if (mode.started && zero !== null) {
        // THE DATUM IS RESOLVED BEFORE THE ENTRY PASS, not during it. Awaiting
        // the geoid here — once, on a path that has just started a WebXR
        // session — is invisible; awaiting it inside the terrain request let
        // the mesh build overtake it and stand on the desktop field. See
        // `arUndulationM`.
        // A REJECTED IMPORT MUST NOT LEAVE A LIVE SESSION WITH NO WALK
        // (r517 review). `geoid()` is `await import(...)` of a ~176 KB chunk
        // over whatever mobile data the phone has — the one runtime this mode
        // runs on, on the one entry the comment above calls "a cold cache". An
        // unhandled rejection here skips `startWalking` entirely while
        // `arSession = mode` and the "Exit AR" repaint have already happened:
        // no GPS registration, so `recordGpsEvent` never fires, so the
        // alignment never leaves identity. That is the ORIGINAL bug this whole
        // change set fixed, reintroduced through a network failure.
        //
        // REPORTED AND REFUSED rather than degraded: without the geoid the
        // terrain datum cannot be computed, and continuing would draw the city
        // ~47 m out vertically — a confidently wrong placement, which is the
        // one outcome this demo consistently refuses (see the alignment gate
        // and the DEM-outage policy). Ending the session is honest and the
        // user can simply re-enter.
        let undulation: number;
        try {
          undulation = (await geoid()).undulationMetres(anchors.origin);
        } catch (error) {
          reportFailure("The elevation reference", error, () => {
            arToast.show(
              "Could not load the elevation reference. Leaving AR — please try again.",
            );
          });
          arSession?.dispose();
          return;
        }
        // THE SESSION CAN END INSIDE THAT AWAIT, and before this guard it did
        // not have to be a rare race (r515 review). The geoid is a ~176 KB
        // dynamic import, this is the first AR entry on a cold cache, and
        // `onSessionEnd` is armed strictly before `startArMode` resolves — so
        // the Android back gesture, the headset coming off, or ARCore dropping
        // the session all land in the gap.
        //
        // Resuming blind would run `startWalking` AFTER its own teardown:
        // `buildingView.suspend()` with nothing to resume it — the "blank map
        // with no error" `stopWalking` names — plus a locate watch and a GPS
        // registration started after their stop, an `arWalk` nothing will
        // dispose, and the AR datum left applied to the desktop view.
        //
        // `arSession !== mode` is the honest test rather than a new flag: the
        // teardown clears it, so this asks "is the session I started still the
        // live one?" and cannot drift from what `onEnded` actually does.
        if (arSession !== mode) return;
        arUndulationM = undulation;
        startWalking({ lat: zero.lat, lng: zero.lon });
      } else {
        // The session did not start, so nothing changed the datum — but the
        // entry attempt may still have raised an error worth leaving on screen,
        // and the desktop view is still the live one. Resample only.
        reloadTerrainForMode();
      }
    });
  };

  arButton.addEventListener("click", () => {
    const action = currentPressAction();

    if (action.kind === "exit") {
      arSession?.dispose();
      arSession = undefined;
      stopWalking();
      awaitingArFix = false;
      clearArOffer();
      paintArButton();
      return;
    }

    if (action.kind === "locate") {
      // THE PRESS BECOMES THE GPS BUTTON (G6, DEC-W2). The app does not
      // currently show where the user is — either no fix has ever arrived, or
      // the view has been moved away from the last one — and AR anchored to a
      // place they are not is half of what was reported. When the fix lands,
      // `maybeOfferAr` offers entry, so the second tap is offered rather than
      // remembered.
      //
      // NOT BOTH AT ONCE, which was planned first and abandoned: `startArMode`
      // refuses without an origin, so "both" would have been locate plus
      // nothing. See `ar-entry.ts` for the three invariants that rule out the
      // alternative of re-anchoring afterwards.
      // CLEARED FIRST, THEN ARMED — and the order is load-bearing, because
      // `clearArOffer` drops the intent as well as hiding the prompt. Armed
      // first, the clear immediately disarmed it and the offer never came.
      clearArOffer();
      awaitingArFix = true;
      // THE IN-PROGRESS STATE IS THE LOCATE BUTTON'S OWN, not a second one
      // invented here. `locateControl.start()` moves it to "Locating…" and back,
      // and that control is the thing actually working — a spinner on the AR
      // button as well would be two indicators for one operation.
      locateControl.start();
      paintArButton();
      return;
    }

    enterAr();
  });

  // THE OFFER'S OWN GESTURE. This click is what carries the transient user
  // activation `navigator.xr.requestSession()` needs — which is the reason the
  // "press AR, it locates, then offers" shape works where "do both at once"
  // could not: the session is requested from a fresh press, not from a fix
  // callback, and no permission prompt is ever raised inside a running session.
  el("ar-offer-enter").addEventListener("click", () => {
    enterAr();
  });
  el("ar-offer-dismiss").addEventListener("click", () => {
    clearArOffer();
    paintArButton();
  });
  // The switches report a whole next set; `toggleLayer` is the only thing that
  // knows how to build a valid one (see `osm-view-slice.ts` for why the action
  // replaces the set rather than patching one layer).
  const layerToggles = attachLayerToggles({
    container: el("layers"),
    // THE CELL LAYER STAYS IN THE BAR, beside the category picker it draws;
    // every other switch is in a drawer section.
    bar: el("bar-analysis"),
    onChange: (next) => store.dispatch(actions.layersChanged(next)),
    // The perf panel is a diagnostic and belongs beside the height ramp, but it
    // draws nothing in the scene so it is deliberately not a layer (W15,
    // DEC-R3-18). Handing the element over puts it in the right group without a
    // second registry or DOM moved after the fact.
    //
    // `show-below` joins the AFFORDANCE group the same way (DEC-R6b-5). It is
    // not a layer either — it changes which cells an existing layer draws — but
    // it is a property of the affordance heat grid and belongs with its
    // switches. Being a real child of `#layer-group-overlays` rather than a
    // sibling styled to look adjacent is what makes it collapse and expand with
    // that block, which is the behaviour the sixth session asked for.
    //
    // THE SUN SECTION sits between the city look and the view settings; it
    // is not a layer group, so it is handed over whole.
    sectionsBefore: { diagnostics: [el("sun-group")] },
    extrasBefore: {
      // THE CITY LOOK. The colour scheme, invented roofs and zebras are build
      // choices nobody switches often, so they sit with the furniture switch
      // in their own section. The scheme first, since it changes the whole
      // picture; each status stays beside its control.
      look: [el("colour-scheme-label"), el("colour-scheme-status")],
    },
    extrasAfter: {
      diagnostics: [el("perf-stats-label"), el("render-distance-label")],
      // LAST, after the two switches: it changes which cells `cells` draws, so
      // it reads as a qualifier on the switch above it rather than a third peer.
      overlays: [showBelowLabel],
      // THE GROUND PICKER JOINS `world` (J2, DEC-J5).
      //
      // `world` rather than a block of its own: the group answers "what is in
      // the world", and the ground mode chooses which surface is drawn as the
      // ground. It is not a layer (`ALL_LAYERS` means things drawn
      // independently; this is one thing drawn three ways and is exclusive),
      // which is exactly why it needs the extras seam rather than the registry.
      // THE FORESTS SWITCH too: what the world holds, not how it is drawn.
      world: [
        el("ground-mode-label"),
        el("forests-label"),
        el("forests-status"),
      ],
      look: [
        el("invented-roofs-label"),
        el("invented-roofs-status"),
        el("markings-label"),
        el("markings-status"),
      ],
    },
  });
  /**
   * DEC-U9: the below-threshold checkbox is hidden while `cells` is off.
   *
   * ITS OWN FUNCTION BECAUSE THE SUBSCRIBER IS NOT ENOUGH, and the first
   * version of this shipped that bug. `subscribe` captures the current value at
   * registration and fires only when it CHANGES, so a control painted only from
   * there is never painted at all until the user touches something — and
   * `cells` is OFF in `DEFAULT_LAYERS`, which is precisely the state that should
   * hide this. The checkbox was therefore visible on every fresh load, in the
   * one configuration DEC-U9 exists to cover.
   */
  const paintShowBelow = (layers: LayerSet): void => {
    showBelowLabel.hidden = !layers.cells;
  };

  layerToggles.render(selectLayers(store.getState()));

  /**
   * The render-distance dial (r541 Q9/Q10, owner decision 2026-08-21).
   *
   * THE ARITHMETIC LIVES HERE, NOT IN THE VIEW, and the import direction is
   * why: `render-distance.ts` reads `FAR_PLANE_M` from `building-view.ts`, so
   * the view importing it back would be a cycle and `check:cycles` would
   * reject it. `BuildingView.setFarPlane` therefore takes plain metres.
   */
  const renderDistanceInput = el<HTMLInputElement>("render-distance");
  const applyRenderDistance = (): void => {
    const multiplier = Number.parseFloat(renderDistanceInput.value);
    buildingView.setFarPlane(renderDistanceFor(multiplier).farPlaneM);
    paintRenderDistance();
  };
  renderDistanceInput.addEventListener("input", applyRenderDistance);
  // APPLIED AT BOOT, NOT MERELY PAINTED (DEC-K2). The markup's `value` is the
  // single source for the starting multiplier, so the camera has to be moved to
  // match it before the first paint.
  //
  // IT USED TO CALL `paintRenderDistance()` HERE, which was correct only while
  // the default was 1x: the applied and un-applied far planes were the same
  // number, so nothing could disagree. At any other default that line leaves the
  // thumb and the drawn distance apart, and — because the readout reads the
  // CAMERA rather than the slider — the text agrees with the camera and the
  // whole screen looks consistent. `render-distance-markup.test.ts` pins the
  // markup half; the e2e boot assertion pins this half.
  applyRenderDistance();
  paintShowBelow(selectLayers(store.getState()));
  // THE SAME FIRST-PAINT GAP AS `paintShowBelow`, one control over. The readout
  // is written only by `paintGeoEventButton`, which is reached from
  // change-subscribers and from `setBusy` — so before the first press it was
  // present, empty and visible, holding open a gap in the bar's flex row.
  paintGeoEventButton();

  // --- state out ----------------------------------------------------------

  /**
   * The last mesh build's counters, for the status line.
   *
   * Kept here rather than in the store because they are a property of the DRAW,
   * not of the data — the store holds what was scored, and a three.js triangle
   * count is not that.
   */
  let mesh: BuildingStats | undefined;

  /**
   * The city as the worker has built it so far, one part per map cell.
   *
   * Not in the store: it is `Float32Array` vertex data, which RTK's
   * serialisability scan rejects and devtools would try to serialise on every
   * action. Set by the refresh cycle immediately BEFORE `snapshotReady` is
   * dispatched, so the 3D view's snapshot subscriber never draws a snapshot
   * against the previous position's buildings.
   *
   * Its plain fields (`owed`, `cells`, `trouble`) stay beside the data: they
   * say what these buffers lack, and one reply changes both. In the store they
   * would be a second copy, in which a subscriber could read a part as drawn
   * before it is, or as owed after. Only the worker's answers change them, no user does.
   */
  let city: HeldCity = EMPTY_CITY;

  /**
   * Terrain under the current position, or `undefined` while it is flat.
   *
   * Loaded once per position rather than per render: the DEM does not change
   * when the category does, and re-fetching it on every category switch would
   * be tiles requested for ground that has not moved.
   */
  let terrain: Heightfield | undefined;
  /** Which heights those are, for the worker (`DrawnCityKeys.heights`). */
  let heightsVersion: number | undefined;
  let terrainNote = "";
  // Which DEM composition sampled `terrain` — the worker's own `sourceId`,
  // applied atomically with the field so the AR readout can never label a
  // field with a provider that did not produce it.
  let demSourceId: string | undefined;
  // Which member of that composition actually SERVED, as position counts —
  // applied atomically with the field for the same reason. The HUD derives
  // the primary's share from this; absent keeps the composed-id-only label.
  let demStats: RacingProviderStats | undefined;

  // Coalesced, exactly like `refresh` — the two are driven by the same click and
  // must agree about which position is current. See `terrain-cycle.ts` for the
  // interleaving that made an older heightfield win.
  //
  // The SAMPLING happens in the worker; what comes back is `HeightfieldData`, and
  // `heightfieldFrom` rebuilds the synchronous sampler here. The worker keeps its
  // own copy because the mesh build needs it — one owner per side, and the same
  // numbers on both, so the surface the buildings stand on cannot disagree with
  // the surface the ground plane draws.
  /**
   * Publishes the scene's frame state onto `#scene`, for the e2e to read.
   *
   * WHY THIS EXISTS. "The scene does not jump" needs a MACHINE-READABLE
   * definition, and the obvious ones do not work: a screenshot diff also passes
   * for a scene that renders nothing, and comparing full canvases across a
   * position change is wrong by construction — the user moved, so the picture
   * must change. What must NOT change is the frame those pixels are expressed
   * in, and that is not otherwise observable from outside.
   *
   * Two values, because they answer opposite halves of the same question:
   *
   * - `data-frame-origin` must be UNCHANGED across a step. Every published
   *   vertex is expressed in this frame, so if it holds, nothing moved
   *   underneath the user.
   * - `data-ground-centre` must FOLLOW the user. Without this counterweight
   *   "the frame never moves" would also pass for a scene that stopped
   *   sampling the ground the user is standing on.
   *
   * A third, `data-ground-reach`, says how far the ground goes from there,
   * metres: the worker may refuse the far ground, and that shows nowhere else.
   *
   * Attributes rather than a `window` global: this app already uses `data-*` to
   * expose state the e2e asserts on (`data-state` on the locate button,
   * `data-busy` on the bar's settings button), and an attribute cannot be read before it
   * is written by mistake.
   */
  const publishFrameState = (
    origin: { lat: number; lng: number },
    centreEnu: { x: number; y: number } | undefined,
  ): void => {
    const scene = document.querySelector("#scene");
    if (!(scene instanceof HTMLElement)) return;
    scene.dataset["frameOrigin"] =
      `${origin.lat.toFixed(6)},${origin.lng.toFixed(6)}`;
    // Whole metres: the assertion is about hundreds of metres of drift, and a
    // full-precision float would make the attribute churn on every repaint.
    scene.dataset["groundCentre"] =
      centreEnu === undefined
        ? "none"
        : `${Math.round(centreEnu.x)},${Math.round(centreEnu.y)}`;
    scene.dataset["groundReach"] = String(terrain?.extentM ?? TERRAIN_EXTENT_M);
  };

  /**
   * Draw the held quest's beacons against the terrain field as it stands NOW
   * (N6, DEC-K4, re-derived by DEC-M4).
   *
   * **WHY THIS IS A FUNCTION AND NOT A LINE IN THE SUBSCRIBER.** It used to be
   * one, and that was the defect the eighteenth field session reported: the
   * marks were placed once, when the quest was found, against the field as it
   * stood at that moment. Entering AR replaces that field with one on a
   * different datum — `heightAt` returns an ellipsoidal height there and relief
   * on the desktop — and rebuilds every building, tree and POI against it. The
   * marks kept the old datum and hung `N + window-centre height` below the
   * city: ~100 m, the same number this file names elsewhere as the datum error
   * the entry pass exists to remove.
   *
   * So the marks are re-derived wherever their INPUT changes, which is both
   * when the quest changes and when the field is replaced — the latter also
   * covering an ordinary walk past the refetch distance, a map click and a
   * place-picker choice, each of which used to leave the mark on stale ground
   * with its stalk reaching for a surface that had moved.
   *
   * **The event comes from the store**, so there is no second copy of "which
   * quest is held" to keep in step.
   */
  const drawQuestBeacons = (): void => {
    const event = selectOsmView(store.getState()).geoEvent;
    buildingView.setQuestBeacons(
      event === undefined
        ? []
        : questBeaconPlacements(
            event.picks,
            enuFrameAt(anchors.origin),
            terrain,
          ),
    );
  };

  const loadTerrain = createTerrainCycle({
    worker,
    extentM: TERRAIN_EXTENT_M,
    spacingM: TERRAIN_SPACING_M,
    // The ground under the neighbour ring, where its heights can be had.
    outer: OUTER_RING,
    onFailed: reportFailed("terrain"),
    onUpgradeFailed: reportFailed("loading the finer ground"),
    onHeightsMissing: () => {
      // Also in the AR view: a session composites nothing else of the page.
      if (arSession !== undefined) arToast.show(HEIGHTS_MISSING_NOTICE);
      store.dispatch(actions.nonFatalError(HEIGHTS_MISSING_NOTICE));
    },
    apply: ({
      field,
      note,
      centreEnu,
      demSourceId: loadedSourceId,
      demStats: loadedStats,
      heightsVersion: loadedVersion,
      meshOutdated,
    }) => {
      terrainNote = note;
      demSourceId = loadedSourceId;
      demStats = loadedStats;
      // `centreEnu` PASSED SEPARATELY, because a DEM outage leaves `field`
      // undefined while the window still has a place — and the ground plane has
      // to follow it either way, or a walk during an outage takes the user off
      // the edge of a finite plane.
      takeGround(field, centreEnu, loadedVersion);
      // THE PARTS ALREADY DRAWN FOLLOW IN THE SAME TURN: their heights are
      // measured from the old ground's reference, and one frame on the new
      // ground would show the city floating or sunk by the difference.
      redrawCity();
      // The elevation credits go into the map footer's Credits view, and only
      // while terrain is in use; why that placement suffices is in
      // `attribution-view.ts.md`.
      // BOTH sources, unconditionally: the composition falls back per tile, so
      // any session may be standing on either DEM. See `dem-provider.ts` for
      // why the credit is a constant rather than the provider's own field.
      // AN EMPTY LIST, not `undefined`, when there is no terrain — the line
      // simply stops naming the elevation sources. The OSM credit is not this
      // caller's to add or remove; `MapView` always carries it.
      mapView.setTerrainAttribution(
        terrain === undefined ? [] : DEM_ATTRIBUTION_ENTRIES,
      );
      // THE REPORTED CENTRE, not the field's — they are the same on a good
      // load, and only the former exists during an outage.
      publishFrameState(anchors.origin, centreEnu);
      // THE LATE-TERRAIN REBUILD (F1d). The worker owns the decision — it is
      // the only side that knows the terrain stamp and what the standing mesh
      // was built against (see `worker/terrain-arrival.ts`); all that is left
      // here is to act on it.
      //
      // THE `busy` CHECK IS NOT BELT AND BRACES, even though the worker already
      // suppresses the signal while an update is in flight. The two guards
      // watch different windows: the worker's closes when the update handler's
      // reply is posted, this one when the page has finished applying it. A
      // terrain reply delivered in that gap would otherwise call a `latestOnly`
      // `refresh` mid-run and abort the Overpass fetch it is waiting on — the
      // regression this whole milestone was re-planned to avoid.
      if (meshOutdated === true && !refresh.busy) void refresh();
    },
  });

  /**
   * The heat scale for a snapshot — the ONE derivation both views read.
   *
   * The map returns its scale so the legend can paint the same ramp; the 3D
   * view needs it too, for the areas. Deriving it twice is the shape of
   * defect this demo keeps finding: two computations that agree today and have
   * nothing asserting they always will.
   */
  function scaleFor(snapshot: DemoSnapshot) {
    // READ, NOT DERIVED (round 10, stage B). This used to map every cell's
    // score and take the maximum — which is the ONLY thing the default
    // configuration did with the cell array, since the `cells` layer is off and
    // the regions are computed in the worker. So ~24 000 cells crossed the
    // boundary, three times per move at a measured 27–35 ms each, to produce
    // one number. The worker now sends the number.
    //
    // Still the ONE derivation both views read; it simply arrives instead of
    // being recomputed here.
    // NOW A CONSTANT (DEC-H5). It used to be the maximum score on screen, so a
    // cell's colour depended on cells the user could not see — walk far enough
    // and everything brightened with no change in its own data. The snapshot
    // still reports `observedMax`, but only so the legend can describe the
    // data; nothing colours by it.
    //
    // The category-mismatch hazard this comment used to describe is much
    // narrower, not gone — and the first version of this sentence said "gone",
    // which overreached (r513 review).
    //
    // `fixedScale` fixes the ramp's TOP. Its BOTTOM is still
    // `thresholdFor(table, category)`, filled per column from the live sheet, so
    // a `__threshold__` row would give categories different ramps again and the
    // stale-snapshot window would matter again. The shipped table has no such
    // row, so every category sits at `DEFAULT_THRESHOLD` and the mismatch is
    // currently impossible **by accident of the sheet** — which is exactly the
    // shape of the `max <= threshold` test this same change had to replace,
    // because that one "only ever worked BECAUSE the max was observed".
    //
    // Reading the threshold from the SNAPSHOT rather than from `view.category`
    // is what keeps it structural rather than accidental, and that is why it
    // stays.
    return fixedScale(snapshot.threshold);
  }

  function drawMap(snapshot: DemoSnapshot | undefined): void {
    const view = selectOsmView(store.getState());
    if (snapshot === undefined) {
      // A failed refresh must not leave the previous category's cells claiming
      // to be current. Clearing is the whole of W1 — and the legend goes with
      // them, because a legend without a map explains nothing.
      mapView.clear();
      legendView.clear();
      return;
    }
    const layers = selectLayers(store.getState());
    // DERIVED FROM THE WHOLE SNAPSHOT, not from what this view happens to draw
    // (W12). The cells handed to the map are filtered by the layer switch, and
    // deriving the scale from them made switching `cells` off collapse the legend
    // to "1 to 1" and colour the 2D regions on an empty ramp while the 3D areas
    // used a different one.
    // EVERYTHING DRAWN COMES FROM ONE SNAPSHOT (raised in review on #254).
    // `heatMax` is computed for `snapshot.category`, so colouring by
    // `view.category` mismatches the ramp in one real window: a category change
    // dispatches `categoryChanged`, which fires `refresh()` and leaves the
    // PREVIOUS snapshot in the store for the length of the fetch -- up to 18 s.
    // Toggling a layer or `showBelowThreshold` in that window would colour the
    // new category's scores against the old category's ramp.
    //
    // Reading it from the snapshot makes the consistency structural rather than
    // timing-dependent. Before stage B this was masked, because `scaleFor` took
    // the category and recomputed the max from the cell array every draw.
    const drawnCategory = snapshot.category;
    const scale = scaleFor(snapshot);
    // THE REGISTRY REACHES BOTH VIEWS. Gating only the 3D side would leave the map
    // drawing a layer the store says is off — the cross-view disagreement the store
    // exists to prevent, reintroduced by the mechanism meant to prevent it.
    mapView.render(
      isLayerEnabled(layers, "cells") ? snapshot.cells : [],
      snapshot.regions,
      drawnCategory,
      snapshot.threshold,
      scale,
      view.showBelowThreshold,
      // The same switch that draws the 3D areas. One claim, both views.
      isLayerEnabled(layers, "areas"),
    );
    // The excluded features, so a reader can judge WHICH 13 % vanished rather
    // than only how many. Gated like every other layer: the registry reaches
    // both views or neither.
    mapView.renderUnderground(
      isLayerEnabled(layers, "underground") ? snapshot.undergroundOutlines : [],
    );
    // The red box: what Overpass was actually asked for, drawn so "one res-7
    // tile" stops being an abstraction. See `fetch-extent.ts` for why the box
    // and the hexagon differ and why that gap is worth showing.
    mapView.renderFetchTiles(snapshot.loadedTiles);
    // Rendered from the SAME scale the map just painted with, so the two cannot
    // drift — the one way a legend becomes an active lie.
    // The counts come from the SNAPSHOT, not from what this view drew — same
    // rule as `scaleFor`. Deriving them from the filtered cell array made
    // switching the `cells` layer off collapse the legend, which is the defect
    // W12 fixed; the fixed ramp does not reintroduce it, and neither does this.
    legendView.render(scale, drawnCategory, view.showBelowThreshold, {
      aboveThresholdCount: snapshot.aboveThresholdCount,
      observedMax: snapshot.observedMax,
    });
  }

  /**
   * The grid build, coalesced (W8).
   *
   * Declared here rather than beside the other cycles because it is the only one
   * whose input is assembled inside `drawGrid`: six different triggers rebuild
   * the grid and three of them are a checkbox, so `latestOnly` is what stops an
   * older build landing last and painting a grid the store no longer describes.
   */
  const buildGrid = createCellMeshCycle({
    worker,
    apply: (grid) => {
      renderPass("3D view", () => {
        buildingView.renderCells(grid);
      });
    },
    onFailed: reportFailed("grid", notices.isNew),
  });

  /** Draws the held city again where it stands now, if a place is shown. */
  function redrawCity(): void {
    const snapshot = selectOsmView(store.getState()).snapshot;
    if (snapshot === undefined) return;
    renderPass("3D view", () => {
      drawCity(snapshot);
    });
  }

  /** What coordinates and heights mean in the scene of now. */
  const cityPlacementNow = (): CityPlacement => ({
    frameOrigin: anchors.origin,
    ...(terrain === undefined ? {} : { referenceHeightM: terrain.datum }),
  });

  /** The city's parts and paint, placed for the frame and ground of now. */
  function drawCity(snapshot: DemoSnapshot): void {
    const layers = selectLayers(store.getState());
    city = inFrame(city, anchors.origin);
    // `city` OUTLIVES THE DRAW: a layer switch has no new snapshot behind it
    // and draws from the parts the last replies brought.
    //
    // The height ramp is not applied here: it is an appearance of the ground
    // mode, and the ground subscription below is the only place that knows
    // whether there is a plane to colour at all.
    // ASKED OF THE TABLE, not hand-listed. Both of these used to enumerate the
    // three mesh layers by name, so adding one meant remembering two places and
    // forgetting either gave a layer that toggles in the UI but never draws.
    const wantsMeshLayers = wantsAnyMeshLayer(layers);
    // THE AREAS ALONE ARE A CITY TOO: they are there before the first house.
    const holdsAny = city.parts.length > 0 || city.slabs !== undefined;
    if (holdsAny && wantsMeshLayers) {
      // ONE SCALE, BOTH VIEWS, derived in one place: two derivations of the
      // same thing would differ one day, and silently, because each view
      // stays consistent with itself.
      const scale = scaleFor(snapshot);
      const placed = placedCity(city, cityPlacementNow());
      surroundings?.setCity(placed, enuFrameAt(anchors.origin));
      mesh = buildingView.render(
        placed,
        city.ground?.tint,
        meshLayerSelection(layers),
        {
          colourForScore: (score) => {
            const { r, g, b } = heatColour(score, scale);
            return (r << 16) | (g << 8) | b;
          },
          treeForm: woodsKnobs.treeForm,
        },
      );
    } else if (!wantsMeshLayers) {
      buildingView.clearScene();
      mesh = undefined;
    }

    const { openWater, near: details } = city;
    buildingView.renderWater(
      openWater?.built,
      openWater === undefined
        ? undefined
        : {
            placement: openWater,
            shift: partShift(openWater, cityPlacementNow()),
          },
      isLayerEnabled(layers, "poi"),
    );
    buildingView.renderNear(
      details?.built,
      details === undefined
        ? undefined
        : partShift(details, cityPlacementNow()),
      isLayerEnabled(layers, "roads"),
    );

    // The below-surface outlines, in ENU, packed by the worker alongside every
    // other piece of scene geometry. Gated on the SAME switch the map reads, or
    // the two views would disagree about what was excluded: the cross-view
    // divergence the layer registry exists to prevent.
    //
    // OUTSIDE the `wantsMeshLayers` branch: this is a diagnostic about what is
    // NOT in the scene, so it must still draw when every world layer is off.
    buildingView.renderUnderground(
      isLayerEnabled(layers, "underground") ? city.underground : [],
    );
  }

  function drawScene(snapshot: DemoSnapshot | undefined): void {
    if (snapshot === undefined) {
      buildingView.clearScene();
      buildingView.renderCells(EMPTY_CELL_MESH);
      mesh = undefined;
      city = EMPTY_CITY;
      return;
    }
    drawCity(snapshot);
    drawGrid(snapshot);
  }

  /** Builds the cell grid on the ground of now, or takes it away. */
  function drawGrid(snapshot: DemoSnapshot): void {
    const view = selectOsmView(store.getState());
    const layers = selectLayers(store.getState());
    // THE GRID IS BUILT IN THE WORKER NOW (W8). It was `buildCellMesh` inline —
    // one `cellToBoundary` per drawn cell, thousands of H3 calls on the thread
    // that also has to stay responsive, on every publish. The builder itself is
    // unchanged and unmoved in spirit: the same cells, bands and colours the map
    // just drew, from the same functions, so the two views cannot disagree about
    // what a cell scores (finding M3).
    //
    // Switching the layer OFF is synchronous, deliberately. An empty grid needs
    // no arithmetic, and routing it through the RPC would leave the old grid on
    // screen until a round trip completed — a checkbox that visibly lags.
    if (!isLayerEnabled(layers, "cells")) {
      buildingView.renderCells(EMPTY_CELL_MESH);
    } else {
      void buildGrid({
        cells: snapshot.cells.map((cell) => ({
          cell: cell.cell,
          // Resolved HERE rather than in the worker: the category is already
          // known on this side, and sending every category's score for every
          // cell would be most of the payload for data the grid cannot use.
          // THE SNAPSHOT'S category, not the view's -- the scores being read
          // are this snapshot's, and during a category change the store holds
          // the previous one for the length of the fetch (#254).
          score: cell.scores[snapshot.category] ?? 1,
        })),
        centre: snapshot.position,
        // THE SCENE'S ANCHOR, not the user. The grid is the fourth thing built
        // through the worker's `meshOptions`, and the one missed when the frame
        // was fixed — so the overlay stayed pinned to the user while the
        // buildings under it did not, the two sliding apart by the walked
        // distance.
        frameOrigin: anchors.origin,
        threshold: snapshot.threshold,
        // THE SAME DERIVATION AS THE MAP AND THE LEGEND (W12). This was a third
        // copy of the same expression; three copies agreeing today is three
        // chances to disagree tomorrow, and the disagreement would be silent
        // because each view stays self-consistent.
        scale: scaleFor(snapshot),
        showBelowThreshold: view.showBelowThreshold,
        // THE TWO GEOMETRY AXES OF THE LOOK PRESET. Read from the module
        // holder rather than the store: the preset is a local experiment
        // control, like the perf overlay, and nothing else has to agree about
        // it. If it ever becomes a shared setting it moves to the store, as the
        // ground mode did.
        extrude: activePreset.extrude,
        heightByScore: activePreset.heightByScore,
      });
    }
  }

  function writeStatus(): void {
    const view = selectOsmView(store.getState());
    // THE ERROR PHASE IS NOT RENDERED HERE ANY MORE (DEC-U10). Errors go to
    // the toast, which is visible whether or not the header is collapsed.
    // Writing them here as well would be the second channel DEC-R2-15
    // existed to prevent, and it is what forced the header to expand itself.
    //
    // The line falls through to the ordinary summary instead of blanking:
    // during a failed refetch the previous snapshot is still what is on
    // screen, so describing it is accurate. A blank line would read as
    // 'nothing loaded', which is a stronger claim than the failure supports.
    if (view.loading.phase !== "idle" && view.loading.phase !== "error") {
      status.textContent = view.loading.message;
      return;
    }
    const snapshot = view.snapshot;
    if (snapshot === undefined) {
      status.textContent = tableNote;
      return;
    }
    const terrainCost = buildingView.terrainCost();
    status.textContent = [
      // FIRST, because it qualifies every count after it (F42). Scoring widens
      // over three rings and publishes after each, and `snapshotReady` sets
      // `loading: idle` every time — so this line used to present ring 2's cell,
      // region and triangle counts exactly as it presents the final ones, and a
      // user watched a settled-looking answer silently change twice with no
      // indication that more was coming. The numbers were never wrong; the
      // impression that they were final was.
      isFinalRing(snapshot.radius) ? "" : "widening…",
      // Its counters are of the areas alone then.
      selectHousesDue(store.getState()) ? "building the houses…" : "",
      `${snapshot.cellCount} cells`,
      // ALWAYS SHOWN, even with the layer off: the exclusion is otherwise
      // invisible, and an absurd count is the cheapest signal that the
      // predicate has become too eager — the mirror bug, where nothing looks
      // broken and there is simply less map.
      `${snapshot.undergroundCount} underground`,
      // The snapshot's category: these ARE its regions, counted for it.
      `${snapshot.regions.length} ${snapshot.category} regions`,
      `${snapshot.stats.chunksScored} chunks scored / ${snapshot.stats.chunksReused} reused`,
      mesh === undefined
        ? ""
        : `${mesh.volumes} volumes (${mesh.parts} parts, ${mesh.guessedHeights} guessed building heights, ${mesh.inventedRoofCount} invented roofs)`,
      // Buildings drawn simpler than planned (a roof that could not be built,
      // drawn as a lid or plain): one such building no longer fails the city,
      // so this note is where a viewer learns of it. Shown only when some are.
      mesh === undefined
        ? ""
        : fallbackBuildingsNote(fallbackBuildingsOf(city)),
      // Reported only when there are some, like the plate and POI counts: a
      // zero would be noise at every site with no mapped walls, and the
      // interesting reading is "this walled site drew none".
      mesh === undefined || mesh.barriers === 0
        ? ""
        : `${mesh.barriers} barriers`,
      mesh === undefined ? "" : `${mesh.triangles} triangles`,
      mesh === undefined || mesh.plates === 0
        ? ""
        : `${mesh.plates} ground areas (${mesh.plateTriangles} tri)`,
      // Reported for the same reason as the plate count: a layer switched on that
      // silently produces nothing is indistinguishable from one that produced
      // nothing because there is nothing there.
      mesh === undefined || mesh.poi === 0 ? "" : `${mesh.poi} POI`,
      // The forests' trees drawn, reported like the POI: a count is how a
      // user tells "switched off" from "no woods here".
      forestTreesNote(buildingView.forestTreesDrawn()),
      // The furniture layer's lamps and bollards, the same way;
      // the count is what was built, the 80 m cut decides what a frame draws.
      mesh === undefined || mesh.furniture === 0
        ? ""
        : `${mesh.furniture} furniture`,
      mesh === undefined || mesh.roadTriangles === 0
        ? ""
        : `${mesh.roads} roads (${mesh.roadTriangles} tri)`,
      mesh === undefined || mesh.areas === 0 ? "" : `${mesh.areas} areas`,
      // What the last terrain cost to draw, as a number.
      `ground ${terrainCost.mode} ${terrainCost.ms} ms`,
      // WHICH LOOK IS ACTIVE. Reported for the same reason the ground mode
      // is: an experiment you cannot name is an experiment whose result you
      // cannot record. It also lets the e2e assert WHICH preset is showing
      // separately from whether it reached the screen — conflating the two
      // would make a failure ambiguous.
      `tiles ${activePreset.name}`,
      // W10 (N5). Every other counter here describes what was BUILT; this is
      // what the GPU was actually asked to do, which is the number R4-17's
      // "are the meshes as efficient as possible" turns on and the one Stage 3
      // trades against when it chunks the geometry for culling.
      describeDrawCost(buildingView.drawCost()),
      describeExtent(snapshot.loadedTiles),
      terrainNote,
      tableNote,
      cityTroubleNote(city),
      skipNeighbours
        ? "data saver on: only this part of the map is loaded"
        : "",
      snapshot.missingTiles.length > 0
        ? `⚠ ${snapshot.missingTiles.length} tile(s) unavailable`
        : "",
    ]
      .filter((part) => part !== "")
      .join(" · ");
  }

  /**
   * Redraws both views from the snapshot already in hand.
   *
   * PRESENTATION-ONLY CHANGES USE THIS: the layer toggles and the
   * below-threshold checkbox change WHAT IS DRAWN, not what was scored, so there
   * is no refetch and no rescore. Redrawing from the held snapshot is the whole
   * benefit of keeping it in the store.
   *
   * Shared rather than repeated per subscriber: two copies is what `check:dup`
   * caught when the layer subscriber was added, and the duplication mattered —
   * both copies wrap each view in its own `renderSafely`, and a future edit that
   * fixed the guard in one place only would silently let a throwing 3D view take
   * the map down with it.
   */
  function redrawFromSnapshot(): void {
    const snapshot = selectOsmView(store.getState()).snapshot;
    // The user changed what is drawn: a view that is still broken says so.
    notices.startOver();
    renderPass("map", () => {
      drawMap(snapshot);
    });
    renderPass("3D view", () => {
      drawScene(snapshot);
    });
    // THE STATUS LINE HAS TO FOLLOW. Its mesh counters describe what was drawn, so
    // leaving it stale after a layer switch would have it reporting 21 volumes over
    // a scene with no buildings in it — the status line contradicting the picture,
    // which is the exact defect round 1 was about. A test caught this.
    writeStatus();
  }

  subscribe(
    (view) => view.snapshot,
    (snapshot) => {
      // Each view draws inside its own guard: a three.js failure must not blank
      // a correct map, and must not stop the next subscriber from running.
      renderPass("map", () => {
        drawMap(snapshot);
      });
      renderPass("3D view", () => {
        drawScene(snapshot);
      });
      writeStatus();
      // THE MAP NOW HAS SOMETHING ON IT, so the "loading" toast has nothing
      // left to say — owner decision: "instantly hide it once the data is
      // loaded". The `busy` flag cannot serve here: it stays true through four
      // more rings of widening, long after this first snapshot drew.
      //
      // GUARDED, AND THE GUARD IS THE WHOLE CORRECTNESS OF THE SITE PICKER.
      // This subscriber fires on any CHANGE to the snapshot, and two actions
      // change it to `undefined`: `placeChanged` and `fetchFailed`. Unguarded,
      // a site pick made while a refresh was already running cancelled its own
      // announcement — `arm()` started the countdown, the `placeChanged`
      // dispatch two lines later read as "data arrived" and killed it, and the
      // longest wait in the demo went unannounced under a collapsed header.
      // Found in cold review; the e2e below drives exactly that sequence.
      if (snapshot !== undefined) loadingAnnouncer.dataArrived();
    },
  );

  subscribe(
    (view) => view.loading,
    (loading) => {
      writeStatus();
      if (loading.phase === "fetching") notices.startOver();
      // ERRORS GO TO THE TOAST ALONE. The status line is inside a panel that
      // is mostly closed, so `writeStatus` does not render the error phase.
      // The cost: a toast goes by itself, so an error can be missed.
      if (loading.phase === "error") showError(loading.message);
    },
  );
  // A DATA FAILURE ends a switch in progress; its echo will not come. A switch
  // whose own build failed was reverted by `onBuildFailed`. A notice of
  // another flow ends none: the rebuild goes on, and the switch waits for it.
  onDataFailed(() => {
    endBuildSwitches();
  });

  subscribe(
    (view) => view.position,
    (position) => {
      mapView.setPosition(position);
      sitePicker.leaveCity();
      // THE ANCHOR MOVES FIRST, AND EXACTLY ONCE. Everything below reads the
      // holder, so all three consumers of the frame — the camera, the terrain
      // load and the refresh — necessarily agree about which frame this position
      // is drawn in. While the refresh owned this decision it ran LAST, and the
      // two above it used the outgoing anchor on every re-anchor.
      //
      // READ AND CLEARED, so a declared place change re-anchors exactly once and
      // the next ordinary step is treated as travel again.
      const declared = placeChangeDeclared;
      const siteId = declaredSiteId;
      placeChangeDeclared = false;
      declaredSiteId = undefined;
      // THE URL IS WRITTEN HERE AND NOWHERE ELSE (DEC-R12-5), because this is
      // the one place every way of moving converges — picker, map click, locate
      // button. Writing it at each call site would be three writers racing to
      // describe one position, and the site jump would be overwritten by the
      // coordinates of the same jump.
      writePlace(placeUrl, { position, siteId });
      // `frozen` WHILE AR IS LIVE, and it is not the same as leaving
      // `declared` unset. `nextAnchor` re-anchors on DISTANCE independently
      // past 5 km, so a long walk or one wild fix would move the scene frame
      // while the framework's `zero` — which is immutable for the session —
      // stayed put. Two disagreeing origins is the exact failure the
      // fixed-origin work removed, and the city would jump by kilometres.
      const anchor = anchors.advance(position, {
        declared,
        frozen: arSession !== undefined,
      });
      // A RE-ANCHOR INVALIDATES THE ROUTE, AND ONLY A RE-ANCHOR DOES (stage 4).
      // Every point on the drawn polyline is expressed in the scene's ENU
      // frame; an ordinary step leaves that frame alone — that is round 5B's
      // whole guarantee — so the route survives a walk across the map and is
      // taken down exactly when its coordinates stop meaning anything.
      //
      // The agent goes with it. It is standing where the user WAS, and after a
      // teleport that is a different city.
      if (anchor.reanchored) buildingView.clearRoute();
      // The forests move with the frame: placements only, no tile refetched.
      if (anchor.reanchored) forestLayer.setFrame(enuFrameAt(anchors.origin));
      // The old ground must not stand at the new place until the new one came.
      if (anchor.reanchored) buildingView.placeChanged();
      // The paint's noise stays on the ground: its offset follows the anchor.
      if (anchor.reanchored) buildingView.setGroundPaintOrigin(anchors.origin);
      // AND SO DOES THE CITY, in the same turn: the parts built in the old
      // frame stay on their places until new ones replace them.
      if (anchor.reanchored) redrawCity();
      // THE SUN FOLLOWS THE ANCHOR, keeping its phase (the same elevation on
      // the same limb): golden hour in Cologne stays golden hour in Tokyo.
      if (anchor.reanchored) {
        // Not a hand on the controls: a running driver keeps running there,
        // and under the real clock the sun is the clock's there at once.
        sunFollow.placeMoved({
          lat: anchors.origin.lat,
          lng: anchors.origin.lng,
        });
      }
      // W11 (R4-12). A click must bring the chosen point back to the middle of
      // the 3D view without spinning it: `MapControls` pans camera and target
      // together, so after any pan the pivot is somewhere else entirely and the
      // clicked point renders off-centre or off screen. Translation only — the
      // camera is never rotated, which is the invariant the feedback states
      // outright.
      //
      // ON THE USER, not on the origin. Those were the same point while the ENU
      // frame was rebuilt at the user on every publish; `scene-anchor.ts` fixed
      // the frame, so recentring on the origin would drag the camera back to the
      // session start on every step.
      buildingView.recentre(
        enuFrameAt(anchors.origin).toEnu(
          selectOsmView(store.getState()).position,
        ),
      );
      // BOTH AT ONCE (W3). These used to be chained — `loadTerrain(p).finally(()
      // => refresh())` — so a ~55 000-post DEM grid was sampled, transferred and
      // applied before the fetch and the scoring even started. They are
      // independent work on the same worker and the wait was pure latency.
      //
      // The mesh still cannot be built on the wrong ground: the worker joins
      // them on the far side, holding the mesh build until the terrain for THAT
      // POSITION has settled (`worker/terrain-gate.ts`). The join is keyed on the
      // position rather than on the order these two calls post, because
      // `loadTerrain` is coalesced and only QUEUES while a load is in flight —
      // so `refresh` can genuinely reach the worker first.
      //
      // NOT GATED HERE, and the first version of milestone 3 had it here (r509
      // review). Gating at the BOTTOM of this subscriber let every fix dispatch
      // `positionChanged` and then skip the fetch — which advances the store
      // position past a position whose terrain was never loaded, and
      // `demo-worker.ts` states the opposite as a safety invariant. The gate
      // moved up into `onLocated`, so a rejected fix never becomes a position
      // change at all and everything above stays true.
      currentPass = runPassFor(position);
      void currentPass;
    },
  );

  // THE COLOUR SCHEME'S CHANGE: an ordinary refresh rebuilds it, because the
  // name is in the worker's build key; the link follows (the default writes
  // nothing). A plain store subscription: the scheme lives outside the
  // `osmView` slice. THE LINK SHOWS THE SCHEME THE PAGE SHOWS, from boot: an
  // unknown name (already reported once) or the default's own name is removed
  // at once.
  let shownScheme = selectColourScheme(store.getState());
  const schemeUrl = browserPlaceUrl(window);
  writeScheme(schemeUrl, lookLinkValue(shownScheme));
  store.subscribe(() => {
    const scheme = selectColourScheme(store.getState());
    if (scheme === shownScheme) return;
    shownScheme = scheme;
    schemeSwitch.show(scheme);
    writeScheme(schemeUrl, lookLinkValue(scheme));
    // The scheme's own light follows it; what the viewer set stays.
    lightDialog.setDefaults(lightDefaultsFor(scheme));
    void refresh();
  });

  subscribe(
    (view) => view.category,
    () => {
      void refresh();
      // THE RESTART HALF OF DEC-U13. The decision is "cancel and restart", and
      // only the cancel half existed: the cycle refuses to publish a result
      // whose category has moved on, which leaves the user with no quest AND
      // no running search — the picker live, the map empty, and nothing
      // happening until they press again.
      //
      // Gated on `busy` so a category change with no search in flight does not
      // start one uninvited; the search is a real cost (it can score hundreds
      // of chunks and download a tile), which is why it is a button in the
      // first place.
      if (findGeoEvent.busy) void findGeoEvent(undefined);
    },
  );

  subscribe(
    (view) => view.layers,
    (layers, previousLayers) => {
      layerToggles.render(layers);
      // HIDDEN, NOT DIMMED (DEC-U9), and that reverses two recorded decisions.
      //
      // `.layer-toggle.layer-busy` says "dimmed and non-interactive, never
      // hidden — a control that disappears reads as a bug", and `index.html`
      // separately records `show-below` being moved INTO this group so that it
      // stays visible, after the sixth session complained it was the only
      // setting that collapsed. The owner chose hidden knowing both.
      //
      // WHAT MAKES THAT DEFENSIBLE is that the triggers differ. The sixth
      // session's complaint was about COLLAPSE hiding a setting that still
      // applied; this hides one that does not apply at all, and collapsing
      // still keeps it while `cells` is on. The `.layer-busy` comment is
      // narrowed to say exactly that — busy stays visible, inapplicable goes.
      paintShowBelow(layers);
      // The land-use tint is a uniform on the ground, not a mesh layer, so it
      // follows the switch here rather than through a redraw.
      buildingView.setLandUseTint(isLayerEnabled(layers, "tint"));
      // TURNING THE CELL LAYER ON HAS TO FETCH THE CELLS (round 10, stage B).
      // Every other layer only changes what is drawn from data already held, so
      // a redraw is enough; `cells` is different because the snapshot
      // deliberately arrives WITHOUT the array while that layer is off.
      //
      // HERE RATHER THAN IN THE TOGGLE CALLBACK, and that is the point of
      // extracting the rule at all. This subscriber fires on EVERY
      // `layersChanged` dispatch and is handed `(current, previous)` -- exactly
      // `needsRefetch`s signature -- so a future dispatcher (URL sync, a
      // preset, a site-picker default) cannot reintroduce the defect by
      // forgetting to ask. The toggle callback owned it for one commit, which
      // left the transition unowned again the moment a second dispatcher
      // appeared. Raised in review on #254.
      // ...AND ONLY IF WE DO NOT ALREADY HOLD THEM. Switching `cells` OFF does
      // not refetch (the rule is one-way) and dispatches nothing that replaces
      // the snapshot, so the held array survives. Without this an off/on flick
      // within one position pays a whole progressive refresh -- three rings, a
      // worker mesh build, up to 18 s -- to arrive at data already in hand,
      // where before stage B it was an instant redraw.
      //
      // AT THE CALL SITE rather than inside `needsRefetch`, which keeps the
      // layer rule pure: the rule answers "does this change need data", the
      // caller answers "and do we lack it". Raised in review on #254.
      const heldSnapshot = selectOsmView(store.getState()).snapshot;
      // `?? 0` because NO SNAPSHOT means nothing is held -- the strongest case
      // for refetching, not the weakest. An earlier version read
      // `snapshot?.cells.length === 0`, i.e. `undefined === 0`, i.e. false, so a
      // dead worker or an Overpass 429 left the toggle doing nothing at all.
      const needData =
        previousLayers === undefined
          ? []
          : layersNeedingData(previousLayers, layers, {
              cells: heldSnapshot?.cells.length ?? 0,
              underground: heldSnapshot?.undergroundOutlines.length ?? 0,
            });
      if (needData.length > 0) {
        // IN PROGRESS, because this is not a redraw. Measured at 1880 ms with
        // the tiles already held (F58), so without a cue the switch looks inert
        // for close to two seconds -- which the root CLAUDE.md requires feedback
        // for, and which the round-10 summary wrongly estimated was under the
        // threshold.
        //
        // EVERY LAYER THAT NEEDS THE FETCH, not a hard-coded name.
        // `layersNeedingData` returns names rather than a boolean precisely so
        // the caller can say WHICH — and while `cells` was the only gated layer
        // the literal was indistinguishable from the right answer.
        void withLayerBusy(layerToggles, needData, refresh);
      }
      redrawFromSnapshot();
    },
  );

  subscribe((view) => view.showBelowThreshold, redrawFromSnapshot);

  /**
   * The geo-event markers, drawn like every other overlay: from the store.
   *
   * They used to go straight from the worker into `mapView`'s event layer,
   * which made them the ONE overlay here that was not a projection of state —
   * so a category switch left the previous category's events sitting over the
   * new category's cells, a failed refresh blanked everything except them, and
   * no control could take them down. Now `geoEventFound` is the only way in and
   * `categoryChanged` / `fetchFailed` are the ways out.
   */
  subscribe(
    (view) => view.geoEvent,
    (event) => {
      mapView.renderGeoEvent(event);
      paintGeoEventButton();
      // AND IN 3D (N6, DEC-K4). Same source of truth as the map, in the same
      // subscriber, so the two views cannot disagree about which quests exist
      // — which is the whole reason this milestone was asked for.
      //
      // NOT A TOGGLE: "Show Quests" is a one-shot search holding a single
      // event, so the beacons appear when one is held and are cleared when it
      // goes (a category change clears it).
      // THROUGH THE SHARED DRAW (DEC-M4), which reads the held event back from
      // the store rather than taking the one this subscriber was handed. The
      // two are the same value — this subscriber fires BECAUSE that slice
      // changed — and going through one function is what keeps the quest's own
      // change and the terrain's change producing identical placements.
      drawQuestBeacons();
    },
  );
  // The label's distance is measured from where the user is NOW, so walking
  // towards an event counts it down instead of leaving a stale "640 m NE" up.
  subscribe(
    (view) => view.position,
    () => paintGeoEventButton(),
  );

  /**
   * Puts the view in line with a ground mode: drawn or not, and the colouring.
   */
  const applyGroundMode = (mode: string): void => {
    const ground = parseGroundMode(mode);
    groundPicker.value = ground;
    buildingView.setGroundDisplacement(groundStrategy(ground));
    // THE APPEARANCE, not a boolean: there are four of them.
    buildingView.setGroundAppearance(groundAppearance(ground));
    // The status line reports `ground <mode> <ms>`, so it has
    // to follow the picker and not only the last terrain load.
    writeStatus();
  };

  // A change of the picker is a switch the perf log lists; the boot's call
  // below is not, so it goes through `applyGroundMode` alone.
  subscribe(
    (view) => view.groundMode,
    (mode) => {
      applyGroundMode(mode);
      buildingView.noteGroundSwitch();
    },
  );

  // AND ONCE AT BOOT: `subscribe` fires on CHANGE only, and the boot mode is
  // neither `GROUND_MODES[0]` (what a `<select>` shows when nothing sets its
  // value) nor `building-view`'s own initial field.
  applyGroundMode(selectOsmView(store.getState()).groundMode);
  buildingView.setLandUseTint(
    isLayerEnabled(selectLayers(store.getState()), "tint"),
  );

  /**
   * The details panel follows the selection, from whichever view produced it.
   *
   * The explanation is recomputed on demand rather than stored: the per-tag
   * breakdown for every (cell, feature, category) would multiply the index's
   * memory by the average tag count and be paid on every cell whether or not
   * anyone looks (DEC-6). The covering feature set comes from the provenance
   * map, never re-derived from geometry — see `explain-cell.ts.md`.
   *
   * IT IS NOW AN RPC, and that is the point rather than an inconvenience. The
   * explanation needs the merged features and the rule table, both of which live
   * in the worker; answering it here would mean shipping ~21 MB of features
   * across the boundary to explain one cell. Asking the side that already holds
   * them is the whole reason the split is worth having.
   *
   * Fire-and-forget with a guard: by the time the answer arrives the user may
   * have selected something else, and rendering a stale explanation into the
   * panel is exactly the kind of quiet disagreement the store exists to prevent.
   */
  const explainSelected = createExplainCycle({
    store,
    actions,
    worker,
    // Wrapped so a throwing panel reports as a view failure rather than
    // escaping into the store subscriber that called it.
    render: (explanation) => {
      renderSafely(access, "details panel", () => {
        detailsPanel.render(explanation);
      });
    },
    clear: () => {
      detailsPanel.clear();
    },
    // Wrapped like `render` above, and for the same reason: this one also
    // builds DOM, so a throw here must report as a view failure rather than
    // escape into the store subscriber that called it.
    unavailable: (cell) => {
      renderSafely(access, "details panel", () => {
        detailsPanel.renderUnavailable(cell);
      });
    },
  });

  subscribe(
    (view) => view.selectedCell,
    (cell) => void explainSelected(cell),
  );
  // The FEATURE half of the same panel (W12). Two subscribers rather than one
  // over a union, because the two selections are mutually exclusive in the
  // reducer — selecting either clears the other — so each subscriber only ever
  // has to handle "mine arrived" and "mine went away". A single subscriber over
  // both would have to re-derive which one won, which is where the two could
  // disagree with the store.
  subscribe(
    (view) => view.selectedFeature,
    (feature) => {
      if (feature === undefined) {
        // Only clear if no cell took over, or a cell selection would blank the
        // panel it just filled: both subscribers fire on the same dispatch.
        if (selectOsmView(store.getState()).selectedCell === undefined) {
          detailsPanel.clear();
        }
        return;
      }
      detailsPanel.renderFeature(feature);
    },
  );
  /**
   * The REGION half of the same panel (DEC-R7b-3a).
   *
   * A third subscriber, for the reason the second one gives: the three
   * selections are mutually exclusive in the reducer, so each subscriber only
   * ever handles "mine arrived" and "mine went away".
   *
   * WHY IT RESOLVES THE ID RATHER THAN HOLDING THE REGION. A region id is the
   * lowest-sorting cell in it, and `region-builder.ts` documents that two
   * regions merging as more data loads changes BOTH their ids. The store holds
   * the id; the panel is rendered from whatever the CURRENT snapshot says that
   * id means. When the id is gone — merged away, or scored out — the selection
   * is dropped rather than left showing numbers for a region that no longer
   * exists. Stale numbers in a details panel are worse than no panel, because
   * they look authoritative.
   */
  const showRegion = (id: string | undefined): void => {
    if (id === undefined) {
      const view = selectOsmView(store.getState());
      // Only clear if nothing else took over: all three subscribers fire on the
      // same dispatch.
      if (
        view.selectedCell === undefined &&
        view.selectedFeature === undefined
      ) {
        detailsPanel.clear();
      }
      return;
    }
    const snapshot = selectOsmView(store.getState()).snapshot;
    const region = snapshot?.regions.find((candidate) => candidate.id === id);
    if (region === undefined) {
      store.dispatch(actions.regionSelected(undefined));
      return;
    }
    detailsPanel.renderRegion(summariseRegion(region));
  };
  subscribe(
    (view) => view.selectedRegion,
    (id) => {
      showRegion(id);
    },
  );
  // A new snapshot or a new category re-explains whatever is still selected,
  // so the panel can never describe a cell in a category the map is no longer
  // showing — the disagreement the store exists to make impossible.
  subscribe(
    (view) => view.snapshot,
    () => {
      void explainSelected(selectOsmView(store.getState()).selectedCell);
      // A region's id can change under it when regions merge, so the selection
      // is re-resolved rather than assumed still valid.
      showRegion(selectOsmView(store.getState()).selectedRegion);
    },
  );
  subscribe(
    (view) => view.category,
    () => {
      void explainSelected(selectOsmView(store.getState()).selectedCell);
    },
  );

  // Concurrent at boot too, for the same reason and with the same guarantee: the
  // worker holds the first mesh build until the start position's terrain has
  // settled. `Promise.all` rather than two bare `void`s because `main` should not
  // resolve while the first picture is still being assembled.
  // The holder was seeded with `start`, so this reads the same origin the first
  // refresh will send — the two cannot disagree about the opening scene.
  // THE COLD START ANNOUNCES ITSELF (owner, 2026-09-22, after seeing it live).
  //
  // This reverses the decision taken an hour earlier, and the reversal is the
  // interesting part: asked in the abstract whether opening the page counts as
  // a gesture, the answer was no - nobody clicked anything, and the status
  // line's dot is visible at startup because the header begins open. Asked
  // again after actually opening the app, the answer was the opposite. Opening
  // the page IS the intent, it is the longest wait the app has, and a small dot
  // is not what someone watching an empty scene for thirty seconds needs.
  //
  // `arm()` rather than a special case inside the announcer: the boot is a
  // gesture like any other, and the latch it sets is consumed by the refresh
  // below exactly as a map click's would be.
  loadingAnnouncer.arm();
  const world = !worldShown
    ? undefined
    : openWorld({
        runSeconds: worldRunSeconds(window.location.search),
        standAtM: startCamera?.distanceM,
        view: buildingView,
        anchor: () => anchors.origin,
        sunMs: () => selectSun(store.getState()).instantMs,
        coarsePointer,
        surroundings,
        nightBase,
        season,
        liveClouds: liveCloudsAtBoot(window.location.search),
        cloudsBefore: cloudsBeforeAtBoot(window.location.search),
        savesData: savesData(navigator),
      });
  linkDistanceM = () => world?.linkDistanceM();
  if (waitsForGlobe(linkDistanceM())) {
    // A globe that fails moves no camera, so nothing else would write where
    // the page then stands.
    world?.whenDrawn(() => writeCameraView(buildingView.cameraView()));
  }
  const boot = Promise.all([
    loadTerrain({ centre: start, frameOrigin: anchors.origin }),
    refresh(),
  ]);
  const firstLoad: FirstLoad = {
    boot,
    forests: forestsSettled,
    progress: () => ({
      state: forestLayer.state,
      tiles: forestLayer.tiles,
      pending: forestLayer.stats().pending,
    }),
  };
  // Filled before any reply can land: `onCity` runs after the worker's await.
  // The governor first, so the orbit's frames are judged afresh.
  afterLoad.push(startWoodsOverAfterLoad({ ...firstLoad, view: buildingView }));
  if (world !== undefined) {
    afterLoad.push(startWorldAfterLoad({ ...firstLoad, world }));
  }
  if (orbitSeconds !== undefined) {
    const orbit = startOrbitAfterBoot({
      ...firstLoad,
      // The turn's frames are the globe's from the first.
      view:
        world === undefined
          ? buildingView
          : orbitBesideGlobe(buildingView, world),
      seconds: orbitSeconds,
      ...(groundSwitchS === undefined
        ? {}
        : {
            cue: {
              atS: groundSwitchS,
              run: () =>
                store.dispatch(actions.groundModeChanged("cpu-painted")),
            },
          }),
    });
    afterLoad.push(orbit);
  }
  await boot;
}

/** The hands-off run's seconds; an `orbit` in the link comes instead of it. */
function worldRunSeconds(search: string): number | undefined {
  return orbitSecondsAtBoot(search) === undefined
    ? zoomRunSecondsAtBoot(search)
    : undefined;
}

/**
 * The globe's code and the coarse land around the page's place beside the
 * worker's start: they are the first thing to look at. The trial asks for the
 * code again and handles its failure.
 */
function fetchGlobeAhead(): void {
  const search = window.location.search;
  void import("./world-globe.js").catch(() => undefined);
  // Without a distance in the link the page opens near the ground.
  fetchLandAhead(
    parseStartPosition(search),
    parseCameraTarget(search)?.distanceM ?? 0,
  );
}

/** Gives the view the trial, which loads the globe. */
function openWorld(options: {
  readonly runSeconds: number | undefined;
  readonly standAtM: number | undefined;
  readonly view: BuildingView;
  readonly anchor: () => LatLng;
  readonly sunMs: () => number;
  readonly coarsePointer: boolean;
  readonly surroundings: CitySurroundings | undefined;
  readonly nightBase: NightBase | undefined;
  readonly season: CitySeason | undefined;
  readonly liveClouds: boolean;
  readonly cloudsBefore: boolean;
  readonly savesData: boolean;
}): WorldTrial {
  const { runSeconds, standAtM, view, ...globe } = options;
  return view.setWorld((parts, requestFrame) =>
    createWorldTrial({
      runSeconds,
      standAtM,
      parts,
      requestFrame,
      globe,
      loadGlobe: async () =>
        (await import("./world-globe.js")).createWorldGlobe,
    }),
  );
}

// THE ONLY FAILURE CHANNEL BEFORE THE STORE EXISTS (raised in review on #233).
//
// `reportFatal` is installed inside `main`, and the worker's `onFatal` only
// covers worker-LEVEL failures — an `error` event from a module that would not
// load. A throw inside the `init` handler is different: the worker catches it and
// replies `ok: false`, which rejects that one call. With a bare `void main()`
// that rejection had nowhere to go, so the status line sat on "Loading the rule
// table…" forever and the demo looked like a slow network rather than a failure.
//
// Written straight to the DOM because the store, and therefore the error action,
// may not exist yet — that is precisely the window this covers.
void main().catch((error: unknown) => {
  const status = document.getElementById("status");
  if (status === null) return;
  status.textContent = `Failed: ${error instanceof Error ? error.message : String(error)}`;
});
