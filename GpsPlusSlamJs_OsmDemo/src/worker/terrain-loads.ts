/**
 * The worker's terrain loads: the near heights, the ground beyond them, and
 * the one later call that brings what came too late.
 *
 * Outside `demo-worker.ts` because a test cannot import that file.
 *
 * @see terrain-loads.ts.md
 */

import {
  enuFrameAt,
  heightfieldFrom,
  terrainWindowFor,
  type ElevationProvider,
  type HeightfieldData,
  type LatLng,
  type OuterRing,
  type RacingElevationProvider,
  type TerrainField,
} from "osm-h3";

import { nowMs } from "../monotonic-clock.js";
import { describeTerrain } from "../terrain-note.js";
import { groundCentre } from "./build-window.js";
import type { HeldTerrain } from "./held-terrain.js";
import {
  readOuterHeights,
  withOuterPart,
  type OuterHeight,
} from "./outer-heights.js";
import { readRimHeights, RIM_BAND_M, withRim } from "./rim-blend.js";
import type {
  TerrainLoadTimes,
  TerrainResult,
  WorkerCalls,
} from "./protocol.js";
import { sameGateCentre, type GateCentre } from "./terrain-gate.js";

/**
 * How long finished near heights wait for the outer ones, ms. The outer ones
 * came at most 164 ms after them in 17 loads without an upgrade due.
 */
export const OUTER_WAIT_MS = 300;

export type TerrainRequest = WorkerCalls["terrain"]["request"];

export interface TerrainLoads {
  /** Loads the heights around a position and holds their grid. */
  load(request: TerrainRequest, signal: AbortSignal): Promise<TerrainResult>;
  /**
   * Waits for the heights still due for the held place, then holds the better
   * grid. Starts no load, which would cancel the very requests it waits for.
   */
  upgrade(request: TerrainRequest, signal: AbortSignal): Promise<TerrainResult>;
  /**
   * Which position the held grid belongs to, also when the grid is empty: it
   * answers "is the terrain question resolved here?", not "is there relief?".
   */
  readonly centre: GateCentre | undefined;
  /** The frame origin the held grid was sampled in: what its x and y mean. */
  readonly frameOrigin: LatLng | undefined;
}

export interface TerrainLoadsOptions {
  readonly terrainField: Pick<
    TerrainField,
    "ensureAround" | "sampleGrid" | "meanFilledCount"
  >;
  readonly demProvider: Pick<
    RacingElevationProvider,
    "sourceId" | "stats" | "upgradesPending" | "awaitUpgrades"
  >;
  /** The source of the ground beyond the near square. */
  readonly outerProvider: ElevationProvider;
  /**
   * The globe's own source, beside the globe only: the outer part's rim is
   * brought to its heights (`rim-blend.ts`). Absent: no blend, no download.
   */
  readonly rimProvider?: ElevationProvider | undefined;
  readonly held: HeldTerrain;
  /** `update` handlers now running (`TerrainArrival.updatesInFlight`). */
  readonly updatesInFlight: () => number;
  /** Told how long each load took whose grid is now held. */
  readonly loaded: (times: TerrainLoadTimes) => void;
}

/** One load's reading of the outer heights. */
interface OuterRead {
  /** Whether the answer is there, a failed one included. */
  settled: boolean;
  /** The heights; `undefined` until they are there, and when one is missing. */
  heights: readonly OuterHeight[] | undefined;
  /** The globe's heights at the rim, there with `heights` or never. */
  rim: readonly number[] | undefined;
  /** Resolves with the answer, never rejects. */
  readonly done: Promise<void>;
  stop(): void;
}

export function createTerrainLoads(options: TerrainLoadsOptions): TerrainLoads {
  const { terrainField, demProvider, held } = options;
  let centre: GateCentre | undefined;
  let frameOrigin: LatLng | undefined;
  /** The held place's outer heights; a new load drops them. */
  let outer: OuterRead | undefined;

  const startOuter = (
    request: TerrainRequest,
    ring: OuterRing,
    signal: AbortSignal,
  ): OuterRead => {
    const { frame, sampleCentreEnu } = windowOf(request);
    const stopper = new AbortController();
    const stop = (): void => stopper.abort();
    if (signal.aborted) stop();
    signal.addEventListener("abort", stop, { once: true });
    const near = {
      side: Math.round((request.extentM * 2) / request.spacingM) + 1,
      extentM: request.extentM,
      centreEnu: sampleCentreEnu,
    };
    const { rimProvider } = options;
    const read: OuterRead = {
      settled: false,
      heights: undefined,
      rim: undefined,
      stop,
      // Both at once, and joined at once: one rebuild of the city, not two.
      done: Promise.all([
        readOuterHeights(
          options.outerProvider,
          frame,
          near,
          ring,
          stopper.signal,
        ),
        rimProvider === undefined
          ? undefined
          : readRimHeights(rimProvider, frame, near, ring, stopper.signal),
      ])
        .then(
          ([heights, rim]) => {
            read.heights = heights;
            read.rim = rim;
          },
          () => undefined,
        )
        .finally(() => {
          read.settled = true;
          signal.removeEventListener("abort", stop);
        }),
    };
    return read;
  };

  /**
   * The near grid from the store as it is now, with the outer part of `read`
   * if it fits, and that part's rim at the globe's heights if they are there.
   */
  const sample = (
    request: TerrainRequest,
    read: OuterRead | undefined,
  ): HeightfieldData => {
    const { frame, sampleCentreEnu } = windowOf(request);
    const { extentM, spacingM, geoidUndulationM } = request;
    const near = terrainField.sampleGrid({
      frame,
      centreEnu: sampleCentreEnu,
      extentM,
      spacingM,
      // AR only: heights above the ellipsoid, not above the window's centre
      // (`geoidUndulationM` in `protocol.ts`).
      ...(geoidUndulationM === undefined
        ? {}
        : { absoluteDatum: { undulationMetres: geoidUndulationM } }),
    });
    if (request.outer === undefined) return near;
    const whole = withRim(
      withOuterPart(near, request.outer, read?.heights),
      read?.rim,
      RIM_BAND_M,
    );
    return geoidUndulationM === undefined
      ? measuredFrom(whole, frame.toEnu(request.centre))
      : whole;
  };

  /**
   * Holds `field` and describes it.
   *
   * SYNCHRONOUS, FROM THE CALLER'S ABORT CHECK TO HERE. An abort message is
   * only delivered between turns, so a superseded load cannot write last and
   * leave the city on one place's relief and the ground on another's.
   */
  const hold = (
    request: TerrainRequest,
    field: HeightfieldData,
  ): TerrainResult => {
    // Held and recorded even when empty: a later build must not stand on the
    // previous place's relief, nor wait for terrain that will not come.
    // THE FRAME FIRST: the water under the grid is found by it.
    frameOrigin = request.frameOrigin ?? request.centre;
    centre = keyOf(request);
    held.hold(field.hasData ? field : undefined);
    // Read after the load, so it counts what this load left open.
    const upgradePending =
      demProvider.upgradesPending > 0 || outer?.settled === false;
    const meanFilledPosts = terrainField.meanFilledCount;
    return {
      field: held.grid,
      heightsVersion: held.version,
      note: describeTerrain(field),
      demSourceId: demProvider.sourceId,
      // After `hold`, so it compares the stamp a rebuild would use.
      meshOutdated: held.meshOutdated({
        centre: request.centre,
        updatesInFlight: options.updatesInFlight(),
      }),
      upgradePending,
      heightsMissing: upgradePending
        ? undefined
        : missingFrom(field, meanFilledPosts, outer),
      meanFilledPosts,
      // Copied: the provider goes on counting.
      demStats: { ...demProvider.stats },
      // Also without a field: the ground plane follows this centre.
      centreEnu: windowOf(request).sampleCentreEnu,
    };
  };

  return {
    get centre() {
      return centre;
    },
    get frameOrigin() {
      return frameOrigin;
    },

    async load(request, signal) {
      outer?.stop();
      const read =
        request.outer === undefined
          ? undefined
          : startOuter(request, request.outer, signal);
      outer = read;
      const { fetchCentre, fetchRadiusM } = windowOf(request);
      const start = nowMs();
      // With the signal, so an abandoned load's downloads stop too.
      await terrainField.ensureAround(fetchCentre, fetchRadiusM, signal);
      if (read?.settled === false) await atMost(OUTER_WAIT_MS, read.done);
      throwIfAborted(signal);
      // Only here and not in `hold`: an upgrade that brought nothing must not
      // pass for changed heights.
      held.heightsChanged();
      const there = nowMs();
      // Also while better near heights are due. On a walk they are due at every
      // step, and without the outer ones the far ground would go and come back.
      const field = sample(request, read);
      const result = hold(request, field);
      options.loaded({
        waitMs: Math.max(0, there - start),
        sampleMs: Math.max(0, nowMs() - there),
        extentM: field.extentM,
        spacingM: request.spacingM,
      });
      return result;
    },

    async upgrade(request, signal) {
      const read = outer;
      if (demProvider.upgradesPending > 0) {
        await demProvider.awaitUpgrades();
        // A stalled far tile must not hold back better near heights. The reply
        // then says that more is due, and the page asks again.
        if (read?.settled === false) await atMost(OUTER_WAIT_MS, read.done);
      } else {
        await read?.done;
      }
      throwIfAborted(signal);
      // A load for another place, or for the same place with other heights in
      // mind, may have come meanwhile; its grid must stay.
      if (outer !== read || !sameGateCentre(centre, keyOf(request))) {
        throw new DOMException("Terrain upgrade superseded", "AbortError");
      }
      const field = sample(request, read);
      // Better near heights moved the stamp when they reached the store. The
      // outer part does it here, and only when the ground now reaches farther
      // or less far than the held one.
      if (field.hasData && field.extentM !== held.grid?.extentM) {
        held.heightsChanged();
      }
      return hold(request, field);
    },
  };
}

/**
 * Which heights a finished load lacks (`TerrainResult.heightsMissing`).
 *
 * Posts the store holds nothing for are counted in `field.missing`, those it
 * holds a made-up height for only in `meanFilledPosts`.
 */
function missingFrom(
  field: HeightfieldData,
  meanFilledPosts: number,
  outer: OuterRead | undefined,
): TerrainResult["heightsMissing"] {
  if (!field.hasData) return "near";
  if (field.missing > 0 || meanFilledPosts > 0) return "part";
  return outer !== undefined && outer.heights === undefined ? "far" : undefined;
}

/**
 * The grid with its zero on the ground at `point`.
 *
 * UNDER THE USER, not under the middle of the grid: the camera turns round a
 * point at height zero, and on a slope the two lie far apart.
 */
function measuredFrom(
  field: HeightfieldData,
  point: { readonly x: number; readonly y: number },
): HeightfieldData {
  const overOldZero = heightfieldFrom(field).heightAt(point);
  return { ...field, datum: field.datum + overOldZero };
}

/** The place as the gate and the mesh name it: the user's own, unmoved. */
function keyOf(request: TerrainRequest): GateCentre {
  return { ...request.centre, undulationM: request.geoidUndulationM };
}

/**
 * The square to fetch and to sample.
 *
 * With an outer part it lies around the user's map cell (`groundCentre`), not
 * around the user: the whole city is built again for other heights, and a
 * square that went with the user would give every point of its seam other ones. Its
 * centre is the next point of a lattice of the outer spacing, fixed in the
 * scene's frame.
 */
function windowOf(
  request: TerrainRequest,
): ReturnType<typeof terrainWindowFor> {
  const { centre, frameOrigin = centre, extentM, outer } = request;
  if (outer === undefined) {
    return terrainWindowFor({ frameOrigin, centre, extentM });
  }
  const frame = enuFrameAt(frameOrigin);
  const onLattice = (metres: number): number =>
    Math.round(metres / outer.spacingM) * outer.spacingM;
  const { x, y } = frame.toEnu(groundCentre(centre));
  return terrainWindowFor({
    frameOrigin,
    centre: frame.toLatLng({ x: onLattice(x), y: onLattice(y) }),
    extentM,
  });
}

/** Resolves with `done`, or after `ms` without it. */
async function atMost(ms: number, done: Promise<void>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms);
  });
  await Promise.race([done, late]);
  clearTimeout(timer);
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw new DOMException("Aborted", "AbortError");
}
