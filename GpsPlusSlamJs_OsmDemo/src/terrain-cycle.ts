/**
 * The terrain cycle: a position in, one heightfield out, coalesced.
 *
 * WHY THIS IS ITS OWN MODULE RATHER THAN A CLOSURE IN `main.ts`. It is the
 * demo's SECOND async action, and it was the only one not coalesced. `refresh`
 * goes through `latestOnly`; the terrain load did not, so the two could disagree
 * about which position is current: `TerrariumProvider` caches decoded tiles, so
 * a second click can resolve from cache while the first is still fetching, and
 * the older load then lands LAST and wins. The result is buildings for the new
 * position standing on the relief of the old one, with a status line confidently
 * reporting the old one's `reliefM`. Nothing about that points at concurrency.
 *
 * Latest-wins rather than a lock, for the same reason `refresh-cycle.ts` gives:
 * refusing a click while a fetch is in flight would make the map feel broken.
 * The intermediate load is what gets dropped, never the user's final intent.
 *
 * WHY IT REPORTS THROUGH A CALLBACK instead of returning the field. The caller
 * has to update four things at once — the heightfield the 3D view stands on, the
 * status-line note, the view's own copy, and the attribution — and they must
 * move together or the screen says one thing while it draws another. One `apply`
 * makes that atomic by construction.
 *
 * WHAT CHANGED WITH THE WORKER. The sampling itself moved (~55 000 posts once the
 * terrain covers the rendered extent), so this file is now the coalescing wrapper
 * around an RPC call rather than around the sampler. The coalescing is still
 * needed for exactly the reason above — the worker's tile cache makes a second
 * request resolve faster than the first just as readily as the provider's did.
 *
 * @see terrain-cycle.ts.md
 */

import { type LatLng, type OuterRing, type RacingProviderStats } from "osm-h3";

import type { HeightfieldData } from "osm-h3";
import { latestOnly, type LatestOnly } from "./latest-only.js";
import { RETRY_PAUSES_MS } from "./retry-pauses.js";
import type { TerrainResult } from "./worker/protocol.js";

/** Everything one finished load produces, applied as a unit. */
export interface TerrainState {
  /**
   * The loaded relief as PLAIN DATA, or `undefined` when the ground stays FLAT.
   *
   * Never a sea-level field: `hasData: false` rendered as zero height would be
   * a hole shaped exactly like the DEM outage, which reads as terrain rather
   * than as a failure and buries the buildings standing in it.
   *
   * `HeightfieldData`, not `Heightfield`: this arrives from the worker, and
   * `heightAt` is a method that structured clone drops **silently** — leaving an
   * object that looks right until the first call. The caller rebuilds the sampler
   * with `heightfieldFrom`.
   */
  readonly field: HeightfieldData | undefined;
  /** One phrase for the status line, never empty. */
  readonly note: string;
  /**
   * Which DEM composition sampled `field` — the worker provider's `sourceId`.
   *
   * Applied atomically with the field for the same reason the note is: a
   * label that arrived on its own could describe a provider the current
   * field was never sampled through.
   */
  readonly demSourceId: string;
  /** Which heights `field` holds (`DrawnCityKeys.heights`). */
  readonly heightsVersion?: number | undefined;
  /**
   * Which member of the composition served, as position counts — the worker's
   * snapshot of the provider's cumulative stats at this load.
   *
   * Applied atomically with the field and the source id, and for the same
   * reason: the HUD's "which DEM actually served" suffix must describe the
   * field on screen, never a snapshot from another load. Absent when the
   * worker did not report one; the HUD then shows the composed id alone.
   */
  readonly demStats?: RacingProviderStats | undefined;
  /**
   * The worker's verdict that this field arrived too late for the mesh already
   * drawn, so a refresh is warranted (F1d).
   *
   * The caller decides whether to act: `main.ts` declines while a refresh is
   * already running, because `refresh` is `latestOnly` and would abort it. See
   * `worker/terrain-arrival.ts`.
   */
  readonly meshOutdated?: boolean | undefined;
  /**
   * Whether a better DEM answer is still in flight for this field.
   *
   * The page's cue to issue `terrainUpgrade`. Without it the DEM race is a
   * silent no-op — the loser lands after this reply was sent, and the protocol
   * has one unsolicited worker-to-page message, `WorkerNotice`, which carries
   * live wait state only; a result the page must apply rides a reply.
   */
  readonly upgradePending?: boolean | undefined;
  /**
   * Which heights did not come at all (`TerrainResult.heightsMissing`): the
   * cue to ask again.
   */
  readonly heightsMissing?: "near" | "part" | "far" | undefined;
  /** Posts holding an invented height. Carried, not yet displayed. */
  readonly meanFilledPosts?: number | undefined;
  /**
   * Where the window was sampled, in the scene's frame — even on failure.
   *
   * Carried separately from `field` precisely because `field` is `undefined`
   * during a DEM outage. The ground plane follows this centre, and the plane is
   * finite: leaving it behind during an outage means a user who walks past its
   * extent has no ground under them at all.
   */
  readonly centreEnu: { readonly x: number; readonly y: number };
}

/** Narrowed so `terrain-cycle.test.ts` can drive this without a worker. */
interface TerrainWorker {
  call(
    kind: "terrain" | "terrainUpgrade",
    payload: {
      centre: LatLng;
      frameOrigin: LatLng;
      extentM: number;
      spacingM: number;
      outer?: OuterRing;
    },
    options: { signal: AbortSignal },
  ): Promise<TerrainResult>;
}

/**
 * One load's inputs: where the user is, and what the numbers will mean.
 *
 * TWO VALUES, NOT ONE, and that is the whole of round 5B's first half. They were
 * a single `centre` while the frame followed the user, so nothing could
 * disagree; once the scene got a fixed anchor the heightfield kept being sampled
 * in the user's frame while the buildings standing on it moved to the scene's,
 * and the ground slid under the city by the step distance on every step.
 */
export interface TerrainLoad {
  /** Where the user is — what the window is for. */
  readonly centre: LatLng;
  /** Where the scene's ENU frame is anchored — what the heights mean. */
  readonly frameOrigin: LatLng;
  /**
   * Geoid undulation N at the frame origin, metres. AR mode only.
   *
   * PRESENT means "give me absolute heights against the ellipsoid"; absent
   * means the desktop behaviour, relief against the window centre. AR cannot
   * use the default because the window follows the user, so that datum moves
   * mid-session and takes the scene Y baseline with it.
   */
  readonly geoidUndulationM?: number;
}

export interface TerrainCycleOptions {
  readonly worker: TerrainWorker;
  /** Half-width of the sampled square, metres. */
  readonly extentM: number;
  /** Distance between posts, metres. Match the DEM's own resolution. */
  readonly spacingM: number;
  /** The ground beyond that square; absent asks for the square alone. */
  readonly outer?: OuterRing;
  /** Called once per surviving load, with everything the UI needs. */
  readonly apply: (state: TerrainState) => void;
  /**
   * Told of a load that threw, never of a superseded one. A missing DEM is
   * not a failure here: it arrives as a flat ground, and is asked for again.
   */
  readonly onFailed: (error: unknown) => void;
  /**
   * Told of an upgrade that threw, never of a superseded one, once per try.
   * The load's ground stays as it is, flat if it had none, and the place is
   * asked for again like after a last reply that lacks heights.
   */
  readonly onUpgradeFailed: (error: unknown) => void;
  /**
   * Told once per place when no try is left and the ground under the user
   * still has no heights at all, so it is flat. Not told when only some of it
   * lacks them, nor for the ground farther out: a tile over open sea may not
   * exist, and the city stands right.
   */
  readonly onHeightsMissing: () => void;
}

/**
 * Builds the coalesced terrain loader.
 *
 * The returned wrapper never rejects (an error goes to `onFailed` or
 * `onUpgradeFailed`, and the old ground stays), and `apply` is called exactly
 * once per load that is not superseded, and once per later answer of it.
 *
 * MISSING HEIGHTS ARE ASKED FOR AGAIN after each of `RETRY_PAUSES_MS`, as a
 * load of the same place, and each new place starts anew. `apply` hears of a
 * further try only when there is ground: each call redraws the city. Pass a
 * new object per load, as the same one counts as a further try.
 *
 * THE STATUS PHRASE IS BUILT IN THE WORKER (`demo-worker.ts`), beside the posts
 * it describes. Deriving it here instead would be a second place that could
 * describe a field it did not compute — and the number's whole job is to
 * distinguish "this ground is flat" from "the DEM did not load", which is exactly
 * the claim that must not be made by something holding stale data.
 */
export function createTerrainCycle(
  options: TerrainCycleOptions,
): LatestOnly<TerrainLoad> {
  const {
    worker,
    extentM,
    spacingM,
    outer,
    apply,
    onFailed,
    onUpgradeFailed,
    onHeightsMissing,
  } = options;

  const payloadFor = (
    load: TerrainLoad,
  ): {
    centre: LatLng;
    frameOrigin: LatLng;
    extentM: number;
    spacingM: number;
    outer?: OuterRing;
    geoidUndulationM?: number;
  } => ({
    centre: load.centre,
    // SENT SEPARATELY, and it must be the anchor this position will actually
    // be drawn in — not the one held before the position change was handled.
    // See `scene-anchor.ts`'s holder for why that distinction has teeth.
    frameOrigin: load.frameOrigin,
    extentM,
    spacingM,
    ...(outer === undefined ? {} : { outer }),
    ...(load.geoidUndulationM === undefined
      ? {}
      : { geoidUndulationM: load.geoidUndulationM }),
  });

  /**
   * The load this cycle is currently working on, or last finished.
   *
   * Compared by IDENTITY: an outstanding upgrade can tell that it has been
   * overtaken (see `collectUpgrade`), and a further try from a new place.
   */
  let currentLoad: TerrainLoad | undefined;
  /** Further tries started for `currentLoad`. */
  let tries = 0;
  let nextTry: ReturnType<typeof setTimeout> | undefined;
  /** The last reply for `currentLoad`, shown or not. */
  let lastReply: TerrainState | undefined;

  /**
   * Applies a reply, except a further try's without ground: that one leaves
   * the view as it is.
   *
   * EVERY reply with ground, also when it looks like the ground on screen: the
   * worker builds on its new grid from then on, and only its `meshOutdated`
   * says that the standing city does not fit that grid.
   */
  const show = (state: TerrainState): void => {
    lastReply = state;
    if (tries === 0 || state.field !== undefined) apply(state);
  };

  /** `load` has all it will get: asks again for what is missing. */
  const finished = (load: TerrainLoad, state: TerrainState): void => {
    if (state.heightsMissing === undefined) return;
    const pauseMs = RETRY_PAUSES_MS[tries];
    if (pauseMs === undefined) {
      if (state.heightsMissing === "near") onHeightsMissing();
      return;
    }
    nextTry = setTimeout(() => {
      tries += 1;
      void loadTerrain(load);
    }, pauseMs);
  };

  /**
   * Collecting the DEM race's slower, better answer — on its OWN cycle.
   *
   * SEPARATE FROM THE LOAD CYCLE ON PURPOSE. This call can wait tens of
   * seconds for the preferred source, and running it inside the load cycle
   * would hold that cycle `busy` for the whole wait — delaying the next
   * position's terrain and making every readout keyed on `busy` claim the view
   * is still loading when it has been complete for half a minute.
   *
   * **THAT SEPARATION IS ALSO WHY SUPERSESSION HAS TO BE CHECKED BY HAND.**
   * This is a DIFFERENT `latestOnly` with its own controller, so a new LOAD
   * cannot abort it. It is superseded only by another `collectUpgrade`, which
   * only happens if the new load ALSO reports an upgrade pending, and on
   * cached tiles the preferred source wins outright and it does not. The
   * outstanding call for the old window then survives and calls `apply` with
   * the old window's field, moving the ground back under a view that had
   * already moved on.
   *
   * Hence the identity check below. The worker carries the same guard on its
   * own side, because either end alone leaves the other's state stale.
   */
  const collectUpgrade = latestOnly(
    async (load: TerrainLoad, signal) => {
      // Again while the reply says that more is due: better near heights do not
      // wait for a stalled far tile, which then comes with a later reply.
      let more = true;
      while (more) {
        const upgraded = await worker.call("terrainUpgrade", payloadFor(load), {
          signal,
        });
        if (signal.aborted) return;
        if (currentLoad !== load) return;
        show(upgraded);
        more = upgraded.upgradePending === true;
        if (!more) finished(load, upgraded);
      }
    },
    (error, load) => {
      // The worker refuses an upgrade that a newer load overtook, and the refusal
      // is a plain error on a signal nobody aborted. The same check as above.
      if (currentLoad !== load) return;
      onUpgradeFailed(error);
      // ANY OTHER FAILURE ENDS THE LOAD like a last reply, or nothing would ask
      // again. A reply with an upgrade pending names no missing heights, but
      // something was due: one without ground counts as missing the near ones,
      // one with ground as missing a part, which asks again without a notice.
      // A reply with nothing pending that names none (`apply` threw on it)
      // lacks nothing.
      if (lastReply === undefined) return;
      finished(load, {
        ...lastReply,
        heightsMissing:
          lastReply.heightsMissing ??
          (lastReply.upgradePending !== true
            ? undefined
            : lastReply.field === undefined
              ? "near"
              : "part"),
      });
    },
  );

  const loadTerrain = latestOnly(
    async (load: TerrainLoad, signal) => {
      clearTimeout(nextTry);
      if (currentLoad !== load) tries = 0;
      // Recorded BEFORE the await, so an upgrade outstanding from a previous
      // load is already stale by the time this one's reply lands.
      currentLoad = load;
      const state = await worker.call("terrain", payloadFor(load), { signal });
      // NOTHING IS APPLIED FOR A SUPERSEDED LOAD, the same guard `refresh-cycle.ts`
      // carries, and it matters more here. Usually the abort rejects the call before
      // it resolves; but if the reply has ALREADY landed when the newer position
      // arrives, the cancellation has nothing left to cancel and this continuation
      // runs anyway. `apply` would then hand the UI the superseded centre's field:
      // the 3D view's buildings on one position's relief with the status line
      // reporting the other's, which is by name the interleaving this whole module
      // exists to prevent.
      if (signal.aborted) return;
      show(state);
      // THE TRIGGER FOR THE UPGRADE, and the whole race depends on this line.
      // The preferred DEM settles after the reply above was built, and every
      // result the protocol delivers rides a reply (its one push, `WorkerNotice`,
      // carries live wait state only), so if the page does not ask here,
      // nothing ever asks, the better heights are applied where nothing can see
      // them, and the race is a no-op that passes every other assertion.
      //
      // NOT AWAITED: the load is complete, and the upgrade has its own cycle.
      if (state.upgradePending === true) void collectUpgrade(load);
      else finished(load, state);
    },
    (error) => onFailed(error),
  );
  return loadTerrain;
}
