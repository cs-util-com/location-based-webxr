/**
 * The demo's main-thread ↔ worker contract, as data.
 *
 * WHY A WORKER AT ALL. Everything expensive in this demo ran on the UI thread:
 * an Overpass response measured at ~21 MB of JSON to parse, a 19-chunk scoring
 * pass, a mesh build, and (since the terrain extent grew) ~55 000 DEM samples.
 * `osm-h3` was designed for this from the start — it documents itself
 * as worker-safe in six places, its public types are deliberately
 * structured-cloneable, and its mesh output is `Float32Array` specifically so it
 * can **transfer** rather than copy — but no consumer had ever exercised any of
 * it. This is the first one, so treat every claim here as newly tested rather
 * than long-established.
 *
 * WHY THE PROTOCOL IS ITS OWN MODULE. It is the one part of the boundary that is
 * pure data and can be checked without a worker, a browser or a GPU. The client
 * (`rpc-client.ts`) is tested against an in-process fake transport, and the
 * worker entry (`demo-worker.ts`) is the only file that needs a real one.
 *
 * WHAT MUST NOT BE PUT IN HERE. Anything non-cloneable: class instances,
 * functions, `Map`/`Set` of non-cloneable values, getters. A `Heightfield`
 * exposes a **method** (`heightAt`), so it cannot cross — the transferable form
 * carries the posts plus the geometry needed to rebuild the sampler on the other
 * side. Getting this wrong throws `DataCloneError` at runtime and never at
 * compile time, which is why `worker-round-trip.test.ts` exists.
 *
 * @see protocol.ts.md
 */

import type { ForestTileReply } from "osm-h3";
import type {
  GroundTint,
  MeshChunk,
  CellExplanation,
  RacingProviderStats,
  LatLng,
  AreaTiles,
  PoiMarker,
  TreePlacement,
  FurniturePlacement,
  FountainJet,
  CityDetails,
  WaterSurfaceMesh,
} from "osm-h3";

import type { RoutePoint } from "../agent-route.js";
import type { CityDetail } from "../city-detail.js";
import type { DemoSnapshot } from "../demo-pipeline.js";
import type { WorkerStageTimings } from "../click-timings.js";
import type { GeoEventAnswer } from "../geo-event-stats.js";
import type { HeightfieldData, OuterRing } from "osm-h3";
import type { HeapMemory } from "../forest-perf.js";
import type { RingStatus } from "./ring-cells.js";

/**
 * The geometry the page's layer table draws, plus the counters the status
 * line reports: one cell's share of it inside a `CityPart`, with the region
 * areas of the pass.
 *
 * Trees cross as `TreePlacement`, the package's own ENU form, rather than as
 * scene coordinates. The ENU to scene reflection is a real trap (`+y` north
 * becomes `-z` north, and getting it wrong renders a forest 100 m from the
 * buildings it stands beside), but the package's own `packInstances` applies
 * it, and that is where its test lives. Converting here would drag the
 * reflection into a module that must not import `three` and would separate it
 * from its test for no gain.
 */
export interface TransferableMesh {
  /**
   * Buildings, batched into spatial CHUNKS rather than one merged mesh (W20).
   *
   * three frustum-culls per `Object3D`, so one mesh spanning a 2.8 km tile is
   * all-or-nothing: distance and frustum culling were unavailable by
   * construction, which is what R4-16 saw as geometry kilometres away still
   * being drawn. A list of chunks is a list of things that can be culled.
   */
  readonly buildings: readonly MeshChunk[];
  readonly trees: readonly TreePlacement[];
  /**
   * Mapped street lamps and bollards (`City.furniture`, input order), drawn
   * by the `furniture` layer. Benches and bins are not here: the POI layer
   * draws them.
   */
  readonly furniture: readonly FurniturePlacement[];
  /**
   * Points of light at night (`buildStreetLights`, its values per light), also
   * those of what another part draws: the page joins them;
   * absent unless the request asked for them.
   */
  readonly streetLights?: Float32Array;
  /**
   * Ground areas, CHUNKED like the buildings and for the same reason (W20).
   *
   * This said "one merged mesh" until PR #239, which is what it was before W20:
   * a working set has hundreds of small areas and a draw call each would
   * dominate the frame, so they were merged into one. W20 reversed exactly that
   * rationale — one mesh is one cull unit, so a merged tile could not be culled
   * at all. Chunks trade a handful of draw calls back for the ability to drop
   * the ones off screen.
   */
  readonly plates: readonly MeshChunk[];
  readonly plateCount: number;
  /**
   * POI markers (W12), as placements for the same reason trees are.
   *
   * They carry `feature`, `kind` and `label` as well as a position, because a
   * marker the app cannot name is a dot — and naming it is the entire feature.
   * Deriving the label again on this side from tags the worker still holds would
   * be a second source of truth for what a POI is called.
   */
  readonly poi: readonly PoiMarker[];
  /**
   * Markers that an earlier cell draws and this one knows better
   * (`edge-markers.ts`): the page draws them in place of the other cell's, and
   * does not count them. Absent when there are none.
   */
  readonly settledPoi?: readonly PoiMarker[];
  /**
   * Roads (W13), CHUNKED like the plates and for the same reason (W20).
   *
   * Also said "one merged mesh" until PR #239. See `plates` above: merging was
   * right when a draw call per way was the cost that mattered, and wrong once
   * the cost that mattered was drawing a kilometre of road behind the camera.
   */
  readonly roads: readonly MeshChunk[];
  readonly roadCount: number;
  /**
   * Merged affordance regions as tiles, one entry per region.
   *
   * ONE ENTRY PER REGION, and NOT chunked like the plates and the roads. The
   * reason is the colour: every region is drawn in the shade of its own
   * `medianScore`, so batching them would need per-vertex colours computed
   * against a scale the worker does not have. There are a handful of regions per
   * working set, not hundreds, so a draw call each is affordable — but note
   * that means a very large region is still one uncullable object (F27).
   *
   * The score rides along UNCOLOURED on purpose: the page owns the one scale
   * that the 2D map and the 3D view share.
   */
  readonly regions: readonly RegionSlabData[];
  readonly volumes: number;
  readonly parts: number;
  readonly guessedHeights: number;
  readonly approximateRoofs: number;
  /** Volumes whose pitched roof was invented (`roofIsInvented`). */
  readonly inventedRoofCount: number;
  /**
   * Buildings not drawn as built (`City.fallbackBuildings`): a roof drawn as
   * a flat lid because its mesh did not close, or an outline drawn plain or
   * skipped because its build threw. The status line names them, so one
   * building that could not be built is visible without failing the city.
   */
  readonly fallbackBuildings: number;
  /**
   * Solid barriers drawn (DEC-R11-2).
   *
   * **Counted because DEC-R11-11 gave up the other way of checking.** Barriers
   * draw with the buildings, with no toggle and no distinct colour, so there is
   * no way to isolate them on screen — the count is what tells a walled site
   * apart from one where the barrier builder silently produced nothing.
   */
  readonly barriers: number;
}

/**
 * What the coordinates of a built thing mean: the place its frame is anchored
 * at, and the height its own heights are measured from. The page moves what
 * it drew before by the difference to the present ones, so nothing has to be
 * built again for it (`held-city.ts`).
 */
export interface CityPlacement {
  readonly frameOrigin: LatLng;
  /**
   * The reference height (`datum`) of the height grid it was sampled on;
   * absent when it was built without terrain data.
   */
  readonly referenceHeightM?: number;
}

/**
 * One map cell's share of the city: everything built from that cell's data
 * that no earlier cell of the order draws.
 */
export interface CityPart
  extends Omit<TransferableMesh, "regions">, CityPlacement {
  /** The map cell this part draws. */
  readonly cell: string;
  /**
   * The identity of this build. The page sends the keys of the parts it draws
   * with every request (`DrawnCityKeys`), so the worker sees what is missing
   * or outdated there, also after a reply that was dropped on the way.
   */
  readonly buildKey: string;
  /**
   * Set when this part's houses came in a step before it: the key of the part
   * that brought them. `buildings` is empty then, and the page keeps the ones
   * it has (`held-city.ts`).
   */
  readonly housesAhead?: string;
  /** Set for houses that came ahead: the rest of the cell is still built. */
  readonly restIsDue?: true;
  /**
   * The colour scheme this part was BUILT in: the page applies that scheme's
   * ground, plates and trim, and the dropdown's switch ends on it. Absent
   * means the default.
   */
  readonly colourScheme?: string;
  /**
   * Whether this part was built with invented roofs; the layer list's switch
   * ends on it. Absent means `true`, the library default.
   */
  readonly inventedRoofs?: boolean;
  /**
   * Whether this part was built with zebras and pedestrian areas; the layer
   * list's switch ends on it. Absent means `true`, the library default.
   */
  readonly markings?: boolean;
}

/** The builds the page draws, as a request names them. */
export interface DrawnCityKeys {
  /** The `buildKey` of each drawn part, by its cell. */
  readonly parts: Readonly<Record<string, string>>;
  /** The key of the drawn ground paint; absent when there is none. */
  readonly ground?: string;
  /** The `buildKey` of the drawn border squares; absent when there are none. */
  readonly squares?: string;
  /** The key of the drawn open water; absent when there is none. */
  readonly openWater?: string;
  /** The key of the drawn details near the camera; absent without any. */
  readonly near?: string;
  /** The `version` of the heights the ground has; absent before the first. */
  readonly heights?: number;
}

/** The heights of the ground, with what tells them from others. */
export interface DrawnHeights {
  readonly version: number;
  readonly field: HeightfieldData;
}

/** The land-use paint of the ground. */
export interface PaintedGround {
  readonly key: string;
  /** The origin of the frame `tint` lies in. */
  readonly frameOrigin: LatLng;
  /**
   * Absent when there is nothing to paint (AR, or no window), and the page
   * then drops the one it has. Cloneable: a typed array, numbers and the
   * palette as plain objects. COPIED, not moved: at the 2 m texel and the
   * largest window it is about 2 MB.
   */
  readonly tint?: GroundTint;
}

/** The city's details near the camera: lines, steps, jetties, gravestones. */
export interface NearThings extends CityPlacement {
  readonly key: string;
  /** Absent when the page asked for none, and it then drops what it has. */
  readonly built?: CityDetails;
}

/** The exact water of the city and its fountains' jets. */
export interface OpenWater extends CityPlacement {
  readonly key: string;
  /** Absent when the page asked for none, and it then drops what it has. */
  readonly built?: {
    readonly surface: WaterSurfaceMesh;
    readonly jets: readonly FountainJet[];
  };
}

/** What a reply changes about the city's parts and its ground paint. */
export interface CityUpdate {
  /** One newly built part; absent when none was due or its build failed. */
  readonly part?: CityPart;
  /** A cell whose build failed. Everything else of the reply is sound. */
  readonly failed?: CityBuildFailure;
  /** Cells still in view but excluded from the build order after a failure. */
  readonly failedCells?: readonly string[];
  /** The cells the city counts now, in the order they are built. */
  readonly cells: readonly string[];
  /** How many of `cells` the page still has to ask for. */
  readonly owed: number;
  /** The land-use paint, only when its key is not the one the page draws. */
  readonly ground?: PaintedGround;
  /** Why the ground could not be painted; the page keeps the paint it has. */
  readonly paintFailed?: string;
  /**
   * The pedestrian squares that reach over a cell's edge (`open-squares.ts`),
   * one part for all of them whose `cell` names no cell. Only when they are
   * not the ones the page draws, and then they replace those.
   */
  readonly squares?: CityPart;
  /** Why they could not be built; the page keeps the ones it has. */
  readonly squaresFailed?: string;
  /** The exact water (`city-water.ts`), only when the page draws another. */
  readonly openWater?: OpenWater;
  /** Why it could not be built; the page keeps what it has. */
  readonly waterFailed?: string;
  /** What is seen near by only (`city-near.ts`), when the page draws another. */
  readonly near?: NearThings;
  /** Why it could not be built; the page keeps what it has. */
  readonly nearFailed?: string;
  /**
   * The ground this city stands on, only when the page draws another: the map
   * brings water after the terrain was sent, and the ground under it is
   * levelled then (`ground-level.ts`).
   */
  readonly heights?: DrawnHeights;
}

/** The answer to one `cityPart` request. */
export type CityPartReply =
  /**
   * Nothing was planned: an `update` is running, which plans the city
   * itself.
   */
  | { readonly kind: "busy" }
  | {
      readonly kind: "built";
      readonly city: CityUpdate;
      /** Worker time of the build, ms. */
      readonly buildMs: number;
      readonly ring?: RingStatus;
      readonly memory?: WorkerMemory;
      readonly stepTimes?: WorkerStepTimes;
    };

/**
 * A city build that failed. A part of the reply and not a rejected call, so
 * the pass keeps its SNAPSHOT: the map and the cells are drawn from it, and
 * one city that cannot be built does not blank the map too.
 */
export interface CityBuildFailure {
  readonly cell: string;
  readonly message: string;
  readonly stack?: string;
  /** The choices it was built with, as on a failed reply. */
  readonly failedBuild: MeshBuildChoices;
}

/**
 * The regions of a pass, each as its tiles. They belong to no cell and are built anew with
 * every pass, because they are a product of the scoring.
 */
export interface RegionSlabs extends CityPlacement {
  readonly regions: readonly RegionSlabData[];
}

/**
 * One region's tiles, with the score the main thread colours it by.
 *
 * Not exported: it is reachable as `TransferableMesh["regions"][number]`, which
 * is how every other consumer in this demo names a member of a transferred
 * array, and knip is right that a second public name earns nothing.
 */
interface RegionSlabData {
  readonly medianScore: number;
  /** So a click on it resolves back to the region it draws. */
  readonly id: string;
  readonly tiles: AreaTiles;
}

/** What the worker reports once its rule table is loaded. */
interface InitResult {
  readonly categories: readonly string[];
  readonly tier: string;
  readonly degradedBecause?: string;
}

/** One finished data cycle. */
export interface UpdateResult {
  readonly snapshot: DemoSnapshot;
  /**
   * The city's parts: at most the one of the cell under the user, so a tap
   * never waits for a second cell's build.
   */
  readonly city: CityUpdate;
  /** Absent, like `underground`, when a step of the same call brought them. */
  readonly slabs?: RegionSlabs;
  /**
   * The below-surface features' outlines, in ENU, packed x,y per point.
   *
   * HERE RATHER THAN IN THE SNAPSHOT because the frame lives in the worker, as
   * it does for every other piece of scene geometry. Sent by every pass, like
   * the areas: toggling the layer refreshes at the same place, where no part
   * is due.
   *
   * EMPTY UNLESS THE LAYER IS ON: a diagnostic that is off by default should
   * not be built or transferred for nobody.
   */
  readonly underground?: readonly Float32Array[];
  /**
   * Stages 6–7 and the worker's own wall clock.
   *
   * **Beside the snapshot rather than on it**, because `DemoPipeline.update`
   * builds the snapshot before either stage has happened — the terrain join and
   * the mesh build are the handler's work, not the pipeline's. Putting them on
   * the snapshot would mean mutating it after the fact, and the point of the
   * split is that each object records what its own producer measured.
   */
  readonly workerTimings: WorkerStageTimings;
  /**
   * Where the neighbour ring stands as this pass drew it; absent with
   * `ring=off`.
   */
  readonly ring?: RingStatus;
  /** The worker's memory, only when the request asked (`reportMemory`). */
  readonly memory?: WorkerMemory;
  /** How long its steps took, under the same condition. */
  readonly stepTimes?: WorkerStepTimes;
}

/**
 * What an `update` has ready before its reply: the areas are scored seconds
 * before the houses of the cell are built, and nobody should wait for those.
 *
 * A step has `snapshot`, `scene` or both. The snapshot and the areas come at
 * most once per call. A later `scene` has the city alone, with the houses of
 * the user's cell, when nothing of that cell is on screen: its streets take as
 * long again.
 */
export interface UpdateStep {
  /** The scored areas, for the flat map. */
  readonly snapshot?: DemoSnapshot;
  /** The same areas standing on their ground, for the 3D view. */
  readonly scene?: Pick<UpdateScene, "city"> & Partial<UpdateScene>;
}

/** What a pass draws in 3D before the user's cell is built. */
export interface UpdateScene {
  /** The cells and heights of this place, and no part yet. */
  readonly city: CityUpdate;
  readonly slabs: RegionSlabs;
  readonly underground: readonly Float32Array[];
}

/** One terrain load, in worker time, ms (`worker-times.ts`). */
export interface TerrainLoadTimes {
  /** Until the heights were there: downloads, and other work meanwhile. */
  readonly waitMs: number;
  /** Sampling the grid the builders read, then. */
  readonly sampleMs: number;
  /** How far the held grid reaches, and the spacing of its near square. */
  readonly extentM: number;
  readonly spacingM: number;
}

/** How long the worker's long steps took, for the perf log. */
export interface WorkerStepTimes {
  /** The last load; absent until one ended. */
  readonly terrain?: TerrainLoadTimes;
  /** Every cell build so far: their number, and the newest ones' times. */
  readonly cells: { readonly built: number; readonly ms: readonly number[] };
  /** The last ground paint; absent until one ended. */
  readonly paintMs?: number;
  /** The last open water; absent until one was built. */
  readonly waterMs?: number;
  /** The last details near the camera; absent until they were built. */
  readonly nearMs?: number;
  /** Writing the downloaded map cells to the store, all so far. */
  readonly cellWrites: CellWriteTimes;
}

/** The map cells' cache writes, which no reply waits for. */
export interface CellWriteTimes {
  readonly stored: number;
  readonly failed: number;
  /** What all of them took, ms: the worker's own time and the disk's. */
  readonly ms: number;
}

/**
 * What the worker can say about its own memory, for the perf log.
 *
 * `heap` is Chrome's `performance.memory` read inside the worker, absent
 * where the browser does not offer it there; it is the worker's JS heap
 * only (no GPU or decoded buffers). The feature counts are the proxy every
 * browser has: what the index and the ring hold.
 */
interface WorkerMemory {
  readonly heap?: HeapMemory;
  readonly indexFeatures: number;
  readonly ringFeatures: number;
  /** The last full city build's; absent until one ran while asked for. */
  readonly meshBuild?: MeshBuildMemory;
}

/** What building and posting the city took (`build-memory.ts`). */
export interface MeshBuildMemory {
  /** The worker's JS heap right before and after; absent like `heap`. */
  readonly heapBefore?: HeapMemory;
  readonly heapAfter?: HeapMemory;
  /** The buffers of the largest mesh reply so far, moved or copied. */
  readonly largestReplyBytes: number;
}

export interface TerrainResult {
  /**
   * `undefined` when the ground stays FLAT — never a sea-level field.
   *
   * `HeightfieldData` rather than `Heightfield`: the latter exposes `heightAt` as
   * a **method**, and structured clone drops methods silently, leaving an object
   * that looks right until the first call. The main thread rebuilds the sampler
   * with `heightfieldFrom`.
   */
  readonly field: HeightfieldData | undefined;
  /** One phrase for the status line, never empty. */
  readonly note: string;
  /**
   * The worker provider's own `sourceId` — e.g. `mapterhorn+terrarium`.
   *
   * ON THE RESULT, NOT A CONSTANT SHARED WITH THE PAGE, so the label the AR
   * readout renders can only ever describe the provider that actually sampled
   * this field: a constant imported on both sides would keep agreeing with
   * itself after the worker's wiring changed. Composed, never per-sample —
   * the `ElevationProvider` seam carries no per-position provenance (see
   * `dem-provider.ts`).
   */
  readonly demSourceId: string;
  /** Which heights these are (`DrawnCityKeys.heights`). */
  readonly heightsVersion?: number;
  /**
   * Which source the field in this result came from, plus how the race has
   * been going — a snapshot of the provider's `stats`, taken when this result
   * was built.
   *
   * CHANGED WITH THE RACE (2026-08-19). This used to be three position counts
   * — primary-answered, fallback-answered, unanswered — and the HUD rendered
   * the primary's share of them. That share was only meaningful because
   * `fallbackProvider` guaranteed the two sources answered DISJOINT positions;
   * under a race both answer every position, so the ratio stops partitioning
   * anything and the percentage becomes arithmetically undefined rather than
   * merely stale. `servedBy` names the source the current field came from,
   * which is what stays true and is what a reader actually wants.
   *
   * Optional so a worker (or test fake) that predates the stats keeps its
   * behaviour — the HUD falls back to the composed id alone.
   */
  readonly demStats?: RacingProviderStats;
  /**
   * Whether a better DEM answer is still in flight for this field.
   *
   * THE TRIGGER FOR `terrainUpgrade`, and without it the race is a silent
   * no-op: the loser lands after this reply is sent, and nothing else would
   * ever tell the page to ask. Absent or `false` means the published heights
   * are already the best available and no extra call is needed.
   */
  readonly upgradePending?: boolean;
  /**
   * Which heights did not come at all, once nothing is due any more: `near`,
   * the ground under the user, which is then flat; `part`, some of that
   * ground, which then takes the mean of the rest; `far`, only the ground
   * beyond the near square. Absent when all are there, when some are still
   * due (`upgradePending`), or when the far ones came and do not fit.
   *
   * The page's cue to ask again: no other field tells a failed tile from
   * heights that would be the same on every try.
   */
  readonly heightsMissing?: "near" | "part" | "far" | undefined;
  /**
   * Posts in this field holding an INVENTED height — the mean of whatever
   * answered in their batch — rather than a measured one.
   *
   * REPORTED BUT NOT YET SHOWN ANYWHERE, and that is deliberate rather than an
   * oversight. Nothing distinguished an invented post from a measured one in
   * the data or in any readout, which is how a permanent wrong height could sit
   * unnoticed; carrying the count across the boundary is what makes it
   * observable at all. Putting it on screen is a separate decision, and the
   * twelfth testing session asked for LESS diagnostic text rather than more —
   * so the surface is filed rather than assumed.
   */
  readonly meanFilledPosts?: number;
  /**
   * Whether this field arrived too late for the mesh already on screen (F1d).
   *
   * **A WORKER DECISION CARRIED ON THE REPLY, not a fact the page could
   * derive.** Two of its three inputs — the terrain stamp, and what the
   * standing mesh was built against — are worker module state that nothing
   * else crosses the boundary. A page-side copy of them would be a second
   * source of truth for "what is the geometry standing on", which is the
   * divergence `worker/terrain-gate.ts` exists to prevent.
   *
   * **It rides this reply rather than a push**, because calls are
   * request/reply keyed on `id` (`isWorkerReply` rejects anything without
   * one) and this boolean already has a message going the right way. The one
   * push that exists, {@link WorkerNotice}, carries live wait state that no
   * reply could deliver in time; this answer is part of the reply itself.
   *
   * `true` means "please refresh"; the page still declines while a refresh is
   * in flight. See `worker/terrain-arrival.ts` for why the decision is biased
   * so heavily towards staying quiet — a spurious `true` aborts a live 15–90 s
   * Overpass fetch, which is worse than the stall it was written to fix.
   *
   * Optional so a fake worker in a test that predates it keeps its behaviour.
   */
  readonly meshOutdated?: boolean;
  /**
   * Where the window was sampled, in the scene's frame — **reported even when
   * `field` is `undefined`.**
   *
   * A failed load still has to say WHERE it was asked to look. The ground plane
   * follows this centre, and the plane is finite: without heights it reaches
   * `TERRAIN_EXTENT_M` and stops. Leaving it where it was during an outage
   * means a user who walks past that ends up off the edge of it with no ground
   * beneath them, and the 5 km re-anchor threshold puts that well inside one
   * anchor.
   */
  readonly centreEnu: { readonly x: number; readonly y: number };
}

/** Payload shape per request kind, and the result each one produces. */
export interface WorkerCalls {
  readonly init: {
    readonly request: {
      /**
       * Ask the static tile host before the Overpass race (`tiles=off` in
       * the URL makes it false; absent counts as off).
       */
      readonly staticTiles?: boolean;
      /**
       * Trees a hectare in a wood for the forest tiles (the `forestdensity`
       * boot knob); absent means the tile generator's default.
       */
      readonly forestDensityPerHa?: number;
      /** A few trees in parks without any; omitted means none. */
      readonly parkTrees?: boolean;
      /** A few dark trees in cemeteries without any; omitted means none. */
      readonly cemeteryTrees?: boolean;
      /**
       * Draw the six neighbour fetch cells beside the loaded one: true
       * unless the link says `ring=off` or the data saver is on
       * (`ringAtBoot`). The page holds that default; here absent counts as
       * off.
       */
      readonly ring?: boolean;
      /**
       * Do not fetch the neighbour cells into the cache either (the data
       * saver), except one the scoring near the border needs. Absent is off:
       * without a ring they are still fetched.
       */
      readonly skipNeighbours?: boolean;
      /**
       * The globe may stand around the city (`world` in the URL): the ground
       * beyond the near square is then read a zoom finer. Absent is off.
       */
      readonly besideGlobe?: boolean;
      /**
       * Where the first `update` will be: its map cell is fetched while the
       * rule sheet is on its way.
       */
      readonly startAt: LatLng;
    };
    readonly result: InitResult;
  };
  readonly update: {
    readonly request: {
      readonly position: LatLng;
      /**
       * Where the scene's ENU frame is anchored.
       *
       * **SEPARATE FROM `position`, and that separation is the point.** The
       * frame used to be derived from `position` on every publish, so every
       * vertex in the scene moved whenever the user did — which no AR content
       * can live with, because the framework's own origin is set once per
       * session and never again.
       *
       * `position` still says where the user is and therefore what to fetch and
       * what to clip to; this says what the coordinates MEAN. Conflating them
       * is the defect. See `scene-anchor.ts`.
       *
       * Omitted falls back to `position`, so a caller that has not adopted an
       * anchor yet behaves exactly as before.
       */
      readonly frameOrigin?: LatLng;
      /**
       * The datum this mesh must be built against — the geoid undulation for
       * AR, omitted for the desktop view.
       *
       * **NOT a duplicate of `terrain`'s field of the same name; it is the
       * REQUEST side of the same fact** (2026-08-14). The terrain call says
       * "sample a field with this datum"; this says "do not build until the
       * held field HAS it". Without it the mesh build cannot tell an AR field
       * from a desktop one, and since AR entry does not move the user, the
       * gate saw an unchanged position and let the build proceed on ground
       * measured from a different zero — ~99 m out at Cologne.
       *
       * Omitted behaves exactly as before, so a caller that has not adopted AR
       * is unaffected.
       */
      readonly geoidUndulationM?: number;
      readonly category: string;
      /**
       * The colour scheme to build in, by NAME: the worker looks it up in the
       * table the page reads, so it is never handed an unvalidated scheme.
       * Omitted means the default; AR always sends the default.
       */
      readonly colourScheme?: string;
      /**
       * The builds the page DRAWS; absent when it draws none. The worker
       * builds whatever differs from them, so a dropped reply cannot leave
       * the page on an older build.
       */
      readonly drawn?: DrawnCityKeys;
      /**
       * Whether the full build includes the land-use ground tint. The page
       * sends `false` while AR runs, which draws no ground plane, so AR
       * pays neither the rasterise nor the texture. Omitted means `true`.
       * Part of the build key, so leaving AR rebuilds with the tint.
       */
      readonly groundTint?: boolean;
      /**
       * Whether the full build invents roofs for the buildings the map says
       * nothing about. Omitted means `true`. Part of the build key, so the
       * switch rebuilds the city.
       */
      readonly inventedRoofs?: boolean;
      /**
       * Whether the full build paints zebra crossings and draws the mapped
       * pedestrian areas (merged into the road buffers). Omitted means
       * `true`. Part of the build key, so the switch rebuilds the city.
       */
      readonly markings?: boolean;
      /**
       * Whether the exact water and the fountains' jets are built, and the
       * paint made for them. Omitted means `false`.
       */
      readonly water?: boolean;
      /**
       * The ground of towns and the things near the camera (`city-detail.ts`).
       * Omitted means none. Part of the build key.
       */
      readonly detail?: CityDetail;
      /**
       * How far mapped building colours are pulled into the look, 0 to 1, in
       * place of the scheme's own strength. Omitted keeps the scheme's. Part
       * of the build key.
       */
      readonly tagSoftening?: number;
      /**
       * Whether the build brings what is lit at night: each road vertex's glow
       * and the street lights. Omitted means `false`. Part of the build key.
       */
      readonly nightStreets?: boolean;
      /**
       * Rings of chunks to score (W16). Omitted means the first pass's radius.
       *
       * The progressive path is repeated `update` calls with a growing radius
       * rather than one call that streams — the RPC is request/response, and a
       * streaming reply would need a second channel plus its own ordering and
       * abort semantics. Repeated calls get all of that from `latestOnly` for
       * free, and a superseded ring is simply a call that never happens.
       */
      readonly radius?: number;
      /**
       * Whether the cell array travels back (round 10, stage B).
       *
       * Omitted means yes, so nothing that does not opt out changes. The demo
       * passes `false` whenever the `cells` layer is off -- the default -- and
       * the page then reads `observedMax`, `aboveThresholdCount` and
       * `cellCount` instead of deriving them
       * from ~24 000 cells it does not draw.
       */
      readonly includeCells?: boolean;
      /**
       * Whether the underground outlines are built and transferred.
       *
       * Omitted means NO, unlike `includeCells` — this layer has never been on
       * by default, so nothing existing expects the data.
       */
      readonly includeUnderground?: boolean;
      /**
       * Epoch ms at which the page POSTED this call — `nowEpochMs()`.
       *
       * The one field in this protocol that exists to be compared across the
       * boundary. The handler subtracts it from its own `nowEpochMs()` to get
       * the queue wait, which is otherwise invisible: it is neither in the
       * worker's own clock nor separable from the clone on the page side.
       */
      readonly postedAtEpochMs?: number;
      /**
       * Report the worker's memory and step times on the result (the page sends it with
       * `?perf=1` only). Absent means no.
       */
      readonly reportMemory?: boolean;
    };
    readonly result: UpdateResult;
    readonly step: UpdateStep;
  };
  /**
   * One more cell of the city, after an `update` said that some are owed.
   *
   * LIGHT: no fetch, no scoring, no regions. The page asks again until none is
   * owed, so any other request gets its turn between two cells.
   */
  readonly cityPart: {
    /** As on `update`; `position` is that of the last one. */
    readonly request: Pick<
      WorkerCalls["update"]["request"],
      | "position"
      | "frameOrigin"
      | "colourScheme"
      | "drawn"
      | "groundTint"
      | "inventedRoofs"
      | "markings"
      | "water"
      | "detail"
      | "tagSoftening"
      | "nightStreets"
      | "reportMemory"
    >;
    readonly result: CityPartReply;
  };
  /**
   * The affordance grid's buffers (W8, R4-13).
   *
   * WHY THIS IS A CALL RATHER THAN PART OF `update`. The grid depends on
   * presentation state — the category, the threshold, the heat scale and the
   * below-threshold switch — and three of those change with NO new snapshot
   * behind them. Folding it into `update` would make a checkbox trigger a
   * refetch; a call of its own makes it exactly as expensive as it needs to be.
   *
   * WHY IT MOVED OFF THE MAIN THREAD AT ALL. `buildCellMesh` calls
   * `cellToBoundary` once per drawn cell — an H3 library call, thousands of
   * times, on the thread that also has to stay responsive — and then fills three
   * typed arrays. It is pure arithmetic over cell ids and the output is
   * transferable, so it is the one piece of R4-13's "could this happen in the
   * background" that genuinely could.
   *
   * The CELLS come with the request rather than being read from the worker's own
   * scoring state, and that is deliberate: the demo draws the snapshot it holds,
   * and a grid built from whatever the worker happened to score last would be a
   * second source of truth for what is on screen.
   */
  readonly cellMesh: {
    readonly request: {
      readonly cells: readonly {
        readonly cell: string;
        readonly score: number;
      }[];
      readonly centre: LatLng;
      /**
       * Where the scene's ENU frame is anchored.
       *
       * The grid is the fourth thing built through `meshOptions`, and it was
       * missed when the frame was fixed — so the cell overlay stayed anchored on
       * the user while the buildings underneath it moved to the scene's anchor.
       * Optional and falling back to `centre`, exactly as the `update` and
       * `terrain` requests are.
       */
      readonly frameOrigin?: LatLng;
      readonly threshold: number;
      readonly scale: { readonly threshold: number; readonly max: number };
      readonly showBelowThreshold: boolean;
      /**
       * The look preset’s two geometry axes.
       *
       * Only the two that change the VERTEX BUFFERS cross the boundary.
       * Opacity, fog and the lift are material and transform settings the view
       * applies on its own, and sending them here would make every cosmetic
       * keypress wait on a worker republish.
       */
      readonly extrude?: boolean;
      readonly heightByScore?: boolean;
    };
    readonly result: TransferableCellMesh;
  };
  readonly explain: {
    readonly request: { readonly cell: string; readonly category: string };
    /** `undefined` when the cell is not in the current snapshot. */
    readonly result: CellExplanation | undefined;
  };
  /**
   * The geo-event for a moment and a place (round 9).
   *
   * IT RUNS IN THE WORKER, and it has to: the index is private inside
   * DemoPipeline inside the worker, the climb reads it through SYNCHRONOUS
   * callbacks that cannot cross a structured clone, and the ensure step needs
   * the same fetch machinery updates use. Only the finished result crosses.
   */
  readonly geoEvent: {
    readonly request: {
      readonly position: LatLng;
      readonly category: string;
      /**
       * Epoch ms. Passed in so a test can pin a quarter-hour — and, since W6,
       * so the user can: the picker sends the instant it was given rather than
       * "now".
       */
      readonly now: number;
      /**
       * The C#'s handover window, in minutes. Defaults to the production five.
       *
       * **THE PICKER SENDS ZERO, and that is the whole reason this crosses the
       * boundary.** The overlap models "I am arriving now, do not send me to a
       * spawn that is about to move", so it is applied BEFORE the rounding —
       * which means asking for exactly 18:00 resolves to 18:15. That is right
       * for a live search and wrong for an explicit pick, where "show me 18:00"
       * is a request for that slot. Without this the dialog would answer every
       * question with the quarter after the one asked.
       */
      readonly overlapMinutes?: number;
    };
    /**
     * The event, what finding it cost, and the map tile that did not load.
     *
     * MORE THAN JUST THE EVENT, because the cost is only observable
     * here: the counters live on the index and the phase timings on the pipeline,
     * both private inside the worker. Returning them is what makes DEC-G7's
     * "benchmark first" possible without a second RPC that would measure a
     * different search.
     */
    readonly result: GeoEventAnswer;
  };
  /**
   * A walkable route between two positions (stage 4, DEC-R11-16).
   *
   * IT RUNS IN THE WORKER, and it has to, for the same reason `geoEvent` does
   * one line up. `ObstacleIndex` exposes `obstaclesIn` as a **method** and holds
   * `Map`s, so it cannot be structured-cloned — the same trap this file's header
   * describes for `Heightfield.heightAt`. The index therefore cannot cross, and
   * the route is computed on the side that holds it. A click is a round trip.
   *
   * **AND IT RUNS SYNCHRONOUSLY.** `findStatePath` is a plain loop and a worker
   * handles one message at a time, so a route request delays the next `update`
   * — i.e. the publish. `agent-route.ts`'s expansion cap is therefore a
   * publish-latency bound as well as a freeze bound, which is an argument for
   * keeping it rather than raising it when a route turns out to be too long.
   * For the same reason an `abort` cannot preempt one: the search never yields
   * to check the signal, so a second click queues behind the first.
   */
  readonly planRoute: {
    readonly request: {
      /** Where the agent is standing now. */
      readonly from: LatLng;
      /** Where the user clicked. */
      readonly to: LatLng;
      /**
       * Where the scene's ENU frame is anchored — what the ground heights MEAN.
       *
       * REQUIRED, unlike the optional `frameOrigin` on the older calls. Those
       * default to their own `position`/`centre` so a caller predating the fixed
       * origin keeps its behaviour; nothing predates this one, and a route
       * silently planned in a frame the scene is not drawn in would put the
       * polyline somewhere the agent is not.
       */
      readonly frameOrigin: LatLng;
      /**
       * Whether the obstacle index takes the invented heights, as the drawn
       * city does. Omitted means `true`, as the build.
       */
      readonly inventedRoofs?: boolean;
    };
    /**
     * The route, or `undefined` when there is none.
     *
     * `undefined` deliberately merges "no route exists" with "the search hit its
     * cap" — see `agent-route.ts`. A UI has nothing to do with the difference,
     * and both mean "the agent is not going there".
     */
    readonly result: readonly RoutePoint[] | undefined;
  };
  /**
   * One forest tile (the library's `createForestProvider`), built from the worker's own
   * features and heights. Queued below mesh and terrain jobs, nearest
   * first; the page cancels a tile it stopped wanting with the ordinary
   * abort envelope. An `ok` reply's words are moved, not copied.
   */
  readonly forestTile: {
    readonly request: {
      /** A zoom-16 tile key, `16/x/y`. */
      readonly key: string;
      /** The smallest runs first: the page sends the distance in metres. */
      readonly priority: number;
    };
    readonly result: ForestTileReply;
  };
  readonly terrain: {
    readonly request: {
      /** Where the user is — what the sampled window is FOR. */
      readonly centre: LatLng;
      /**
       * Where the scene's ENU frame is anchored — what the heights MEAN.
       *
       * Optional, falling back to `centre`, so a caller that has not adopted an
       * anchor keeps the pre-5B behaviour rather than silently getting a frame
       * it did not ask for. `main.ts` always sends it.
       */
      readonly frameOrigin?: LatLng;
      readonly extentM: number;
      readonly spacingM: number;
      /**
       * Geoid undulation `N` at the frame origin, metres — AR mode only.
       *
       * **Present means "give me ABSOLUTE heights against the ellipsoid";
       * absent means the desktop behaviour** (relief against the window
       * centre). It is a plain number rather than a `GeoidModel` because a
       * model is a function and functions do not survive a structured clone —
       * the page samples it once at the origin and sends the value, which is
       * uniform to ~5 cm across a city since `N` varies about 1 m per 100 km.
       *
       * See `terrain-field.ts`'s `absoluteDatum` for why AR cannot use the
       * window-centre datum: the window follows the user, so that datum moves
       * mid-session and takes the whole scene's Y baseline with it.
       */
      readonly geoidUndulationM?: number;
      /**
       * The ground beyond the near square, how far and how fine. Absent: the
       * near square alone, centred on the user. Present: the square is
       * centred on a lattice of this spacing, and the reply's grid reaches
       * this far when the heights for it are there and fit
       * (`terrain-loads.ts`).
       */
      readonly outer?: OuterRing | undefined;
    };
    readonly result: TerrainResult;
  };
  /**
   * "The better DEM has landed — apply it and tell me."
   *
   * WHY A SECOND RPC AND NOT A PUSH. The loser of the DEM race settles AFTER
   * the `terrain` reply has already been sent. The one unsolicited
   * worker→page message, {@link WorkerNotice}, exists only for live wait
   * state that cannot ride a reply (a download starting mid-call), and it
   * settles nothing: calls stay request/reply keyed on `id`, and
   * {@link isWorkerReply} rejects anything without an `id`/`ok` pair. A result
   * the page must apply belongs on a reply, and a push for it would be real
   * protocol surface for one boolean. So the page ASKS, and it knows to ask because
   * {@link TerrainResult.upgradePending} told it to.
   *
   * WHY NOT REUSE `terrain`. That call starts a fresh load and would cancel
   * the very request whose result we are waiting for.
   *
   * It brings the ground beyond the near square too, when that came too late
   * for the first reply: one upgrade for both, after at most 45 s.
   *
   * The result is the same shape as `terrain`'s, so the page's existing
   * handling — including the `meshOutdated` rebuild — is reused rather than
   * duplicated. It resolves immediately when nothing is pending, so a
   * speculative ask cannot hang.
   */
  readonly terrainUpgrade: {
    /** The load whose heights are still due, as it was asked for. */
    readonly request: WorkerCalls["terrain"]["request"];
    readonly result: TerrainResult;
  };
}

/**
 * The grid, as buffers.
 *
 * Structurally `CellMesh` minus nothing — it is re-declared here rather than
 * imported so `protocol.ts` stays the single statement of what crosses the
 * boundary, and so a field added to `CellMesh` that is NOT transferable fails
 * here rather than at runtime.
 */
/* NOT exported: nothing outside this file names it — the demo side works in
 * `CellMesh`, which this is the transferable statement of. Exporting it would be
 * a second name for the same shape, and knip is right to say so. */
interface TransferableCellMesh {
  readonly cells: readonly string[];
  readonly positions: Float32Array;
  readonly colors: Float32Array;
  /** Per-vertex normals carrying the faked rim bevel (DEC-S2). */
  readonly normals: Float32Array;
  readonly indices: Uint32Array;
  readonly cellForTriangle: readonly string[];
  readonly linePositions: Float32Array;
  readonly lineColors: Float32Array;
}

export type WorkerCallKind = keyof WorkerCalls;

/** What a call of this kind may report before its reply; most report nothing. */
export type WorkerStepOf<K extends WorkerCallKind> = WorkerCalls[K] extends {
  readonly step: infer S;
}
  ? S
  : never;

/** What the main thread posts. `abort` carries the id it is cancelling. */
export type WorkerEnvelope =
  | {
      readonly id: number;
      readonly kind: WorkerCallKind;
      readonly payload: unknown;
    }
  | { readonly id: number; readonly kind: "abort"; readonly target: number };

/**
 * What the worker posts back.
 *
 * Deliberately a discriminated result rather than a thrown error: an exception
 * inside a worker does not reject anything on the main thread, so a failure that
 * is not turned into a message is a promise that never settles. A hung demo is
 * strictly worse than a reported failure, and it is the default outcome if this
 * shape is not respected.
 */
export type WorkerReply =
  | { readonly id: number; readonly ok: true; readonly value: unknown }
  | {
      readonly id: number;
      readonly ok: false;
      readonly message: string;
      /**
       * Set only when a city build failed: the choices it was built with, so
       * the page can tell a switch's own failure from an Overpass error
       * without reading the message.
       */
      readonly failedBuild?: MeshBuildChoices;
      /**
       * The worker-side stack of the error, when it had one: a stack rebuilt
       * on the page would point into the RPC client, not at the fault.
       */
      readonly stack?: string;
    };

/**
 * A part of a running call's answer that is ready before the rest. It has the
 * call's `id` and settles nothing: the {@link WorkerReply} still comes. After
 * an abort the page has forgotten the id, so a late step is dropped.
 */
export interface WorkerStep {
  readonly id: number;
  readonly step: unknown;
}

/** True for a {@link WorkerStep}; a reply (it has `ok`) is none. */
export function isWorkerStep(value: unknown): value is WorkerStep {
  if (typeof value !== "object" || value === null) return false;
  if (typeof (value as Partial<WorkerStep>).id !== "number") return false;
  return "step" in value && !("ok" in value);
}

/**
 * The worker's one UNSOLICITED message: something the page should know while
 * a call is still running. It carries no `id`, so `isWorkerReply` rejects it
 * and it can never settle a pending call.
 *
 * `downloadStarted`: a tile fetch someone is waiting on went past the OPFS
 * cache, so the wait now includes a download. Never posted for a cache hit or
 * for a background ring warm. The loading overlay names a download only after
 * this; local work (reading the cache, scoring, the mesh) is announced as
 * building.
 *
 * `ringChanged`: a neighbour cell's data arrived or failed; `ring` is the
 * ring's state now, whose `version` tells the page whether there is anything
 * new to draw. Never posted with `ring=off`.
 *
 * `ownCellArrived`: a cell the user's place needs, the one they stand in or
 * the next one near a border, was missing and can be had now, so the page
 * should refresh (`own-cell-retry.ts`).
 */
export type WorkerNotice =
  | { readonly notice: "downloadStarted" }
  | { readonly notice: "ownCellArrived" }
  | { readonly notice: "ringChanged"; readonly ring: RingStatus };

/**
 * True for a {@link WorkerNotice}. Guards the page's `message` event.
 *
 * Anything with an `id` is a reply, even with a stray `notice` field: the
 * client checks notices first, so taking one here would swallow the reply and
 * leave its call pending forever.
 */
export function isWorkerNotice(value: unknown): value is WorkerNotice {
  if (typeof value !== "object" || value === null) return false;
  if ("id" in value) return false;
  const { notice, ring } = value as { notice?: unknown; ring?: unknown };
  return (
    notice === "downloadStarted" ||
    notice === "ownCellArrived" ||
    (notice === "ringChanged" && typeof ring === "object" && ring !== null)
  );
}

/**
 * What the user chose to build, as the worker received it. Every switch that
 * changes the built city adds its field here and to the key of every part.
 */
export interface MeshBuildChoices {
  readonly colourScheme: string;
  readonly inventedRoofs: boolean;
  readonly markings: boolean;
}

/**
 * A city build that failed, thrown in the worker and carried across as the
 * reply's `failedBuild` (and back out of the RPC client as this class).
 */
export class MeshBuildError extends Error {
  readonly failedBuild: MeshBuildChoices;
  constructor(message: string, failedBuild: MeshBuildChoices) {
    super(message);
    this.name = "MeshBuildError";
    this.failedBuild = failedBuild;
  }
}

/** True for a value shaped like {@link MeshBuildChoices}; guards the reply. */
export function isMeshBuildChoices(value: unknown): value is MeshBuildChoices {
  if (typeof value !== "object" || value === null) return false;
  const choices = value as {
    colourScheme?: unknown;
    inventedRoofs?: unknown;
    markings?: unknown;
  };
  return (
    typeof choices.colourScheme === "string" &&
    typeof choices.inventedRoofs === "boolean" &&
    typeof choices.markings === "boolean"
  );
}

/** The failed build's choices, when `error` is a city build's failure. */
export function failedBuildOf(error: unknown): MeshBuildChoices | undefined {
  return error instanceof MeshBuildError ? error.failedBuild : undefined;
}

/** True for a value shaped like a reply. Guards the `message` event. */
export function isWorkerReply(value: unknown): value is WorkerReply {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<WorkerReply>;
  if (typeof candidate.id !== "number") return false;
  return typeof candidate.ok === "boolean";
}

/**
 * Every kind the worker accepts, as a runtime-checkable set. A `Record` over
 * the union, not a `satisfies WorkerCallKind[]` list: the list form only
 * checked that each entry WAS a kind, never that every kind was present, and
 * `terrainUpgrade` went missing that way (every upgrade silently dropped,
 * 2026-10-06).
 */
const CALL_KINDS = new Set<string>(
  Object.keys({
    init: true,
    update: true,
    cityPart: true,
    explain: true,
    geoEvent: true,
    terrain: true,
    terrainUpgrade: true,
    cellMesh: true,
    planRoute: true,
    forestTile: true,
  } satisfies Record<WorkerCallKind, true>),
);

/**
 * True for a value shaped like a request. Guards the worker's `message` event.
 *
 * The `Record` above is what keeps this honest: adding a kind to
 * {@link WorkerCalls} without adding it here would be a request the worker
 * silently ignores — a promise that never settles rather than a type error — so
 * the set is checked against the whole union at compile time.
 */
export function isWorkerEnvelope(value: unknown): value is WorkerEnvelope {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<WorkerEnvelope & { target: unknown }>;
  if (typeof candidate.id !== "number") return false;
  if (typeof candidate.kind !== "string") return false;
  if (candidate.kind === "abort") return typeof candidate.target === "number";
  return CALL_KINDS.has(candidate.kind);
}
