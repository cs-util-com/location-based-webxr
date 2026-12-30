/**
 * The refresh cycle: intent in the store, data out of the pipeline, phases back.
 *
 * WHY THE FAILURE PATH IS SPLIT IN TWO. The old `doRefresh` wrapped three steps
 * in one `try` — fetch-and-score, draw the map, draw the 3D scene — so an
 * Overpass 429 and a lost WebGL context arrived at the same `catch` and got the
 * same treatment: a `Failed: …` status line over whatever was already on screen.
 * Those are not the same event.
 *
 * - A **data** failure means nothing new was produced. Anything still drawn is a
 *   claim nothing supports — that is the stale map that prompted this work, and
 *   it must be cleared.
 * - A **view** failure means the snapshot is fine and the other view drew it
 *   correctly. Blanking that view to report a fault elsewhere destroys good
 *   information for nothing.
 *
 * So the data step lives here and reports `fetchFailed`; each view wraps its own
 * draw in {@link renderSafely} and reports `nonFatalError`. The classification is
 * made where it is actually known, rather than guessed from one `catch`.
 *
 * WHY THE CYCLE TAKES NO POSITION OR CATEGORY. Both are dispatched intent,
 * and a coalesced run may start long after the click that queued it. Reading
 * them from the store at call time means the run that survives coalescing always
 * fetches for the CURRENT intent — capturing them at call time would let a
 * superseded position win.
 *
 * THE CELLS AROUND THE USER ARE NOT ITS WORK. A pass brings the city's part
 * under the user; `city-loop.ts` asks for the others while no refresh runs.
 *
 * @see refresh-cycle.ts.md
 */

import { PROGRESSIVE_RADII, SCORE_DISK_MAX_RADIUS } from "osm-h3";

import {
  failedBuildError,
  reportFailedBuild,
  reportFailure,
} from "./failure-log.js";
import { latestOnly, type LatestOnly } from "./latest-only.js";
import {
  composeClickSummary,
  composeClickTimings,
  type ClickSummary,
  type ClickTimings,
} from "./click-timings.js";
import { nowMs, nowEpochMs } from "./monotonic-clock.js";
import type { DemoSnapshot } from "./demo-pipeline.js";
import type { CityDetail } from "./city-detail.js";
import { isLayerEnabled } from "./layers.js";
import type { AnchorHolder } from "./scene-anchor.js";
import {
  housesDueChanged,
  selectDataFailures,
  selectHousesDue,
  selectLayers,
  selectOsmView,
  type DemoStore,
} from "./osm-store.js";
import type {
  DrawnCityKeys,
  MeshBuildChoices,
  UpdateResult,
  UpdateStep,
} from "./worker/protocol.js";

/**
 * The part of the worker client this needs; narrowed so tests can fake it.
 *
 * Was `RefreshPipeline` with an `update(position, category)` — the pipeline now
 * lives in the worker, so the same call goes over the RPC boundary instead. The
 * narrow shape is what lets `refresh-cycle.test.ts` drive this without a worker.
 */
interface RefreshWorker {
  call(
    kind: "update",
    payload: {
      position: { lat: number; lng: number };
      /**
       * Where the scene's ENU frame is anchored — see `scene-anchor.ts`.
       *
       * Separate from `position`, which still says what to fetch and clip to.
       * Without this the frame follows the user and every vertex moves when
       * they do, which no AR content can live with.
       */
      frameOrigin: { lat: number; lng: number };
      category: string;
      radius: number;
      /** Round 10, stage B -- see the call site. */
      includeCells: boolean;
      /** The underground diagnostic layer, same rule. */
      includeUnderground: boolean;
      /** Epoch ms at post time, so the worker can report its queue wait. */
      postedAtEpochMs: number;
      /**
       * The datum this mesh must stand on — see `protocol.ts`.
       *
       * The mesh build declares it so the worker can tell a matching field from
       * a stale one; AR entry does not move the user, so the position alone
       * cannot distinguish an ellipsoidal field from a window-centre one.
       */
      geoidUndulationM?: number;
      /** The colour scheme's name. */
      colourScheme?: string;
      /** The builds the page draws; see `protocol.ts`. */
      drawn?: DrawnCityKeys;
      /** Whether to build the land-use ground tint; see `protocol.ts`. */
      groundTint?: boolean;
      /** Whether to invent roofs; see `protocol.ts`. */
      inventedRoofs?: boolean;
      /** Whether to paint zebras and draw pedestrian areas; see `protocol.ts`. */
      markings?: boolean;
      /** Whether to build the exact water; see `protocol.ts`. */
      water?: boolean;
      /** Which details to build; see `protocol.ts`. */
      detail?: CityDetail;
      /** The asked softening of mapped colours; see `protocol.ts`. */
      tagSoftening?: number;
      /** Whether to build what is lit at night; see `protocol.ts`. */
      nightStreets?: boolean;
      /** Whether the worker reports its memory; see `protocol.ts`. */
      reportMemory?: boolean;
    },
    options: { signal: AbortSignal; onStep: (step: UpdateStep) => void },
  ): Promise<UpdateResult>;
}

// `PROGRESSIVE_RADII` LIVES IN `resolutions.ts` NOW (DEC-K1), beside the two
// constants it derives from — this file only consumes it. `//` on purpose: a
// signpost, not a docstring, so it cannot be read as documenting the function
// below (PR #343 review). The move's full story — the hand-derived copy that
// went quietly wrong, and why the FIRST entry must stay the full working set —
// is told once, on the constant itself.

/**
 * Whether a snapshot of this radius is the LAST one a refresh will publish (F42).
 *
 * EXPORTED FROM HERE, next to the list that defines "last". The cycle publishes
 * once per ring and `snapshotReady` sets `loading: idle` every time, so without
 * this the app announced a final-looking answer three times: a user watched the
 * cell, region and triangle counts settle and then silently change twice, and
 * the e2e helper could only infer the end of widening from the status line
 * holding still — which worker contention defeats, so one run scored 845 cells
 * where another scored 1692 from the same fixture.
 *
 * `>=` rather than `===`, deliberately. A radius the cycle never scores must not
 * leave the UI claiming "still widening" forever; erring towards finished makes
 * an unexpected value a cosmetic bug instead of a permanent spinner.
 */
export function isFinalRing(radius: number): boolean {
  return radius >= (PROGRESSIVE_RADII.at(-1) ?? SCORE_DISK_MAX_RADIUS);
}

/** The store handles the cycle writes through. */
export interface StoreAccess {
  readonly store: DemoStore["store"];
  readonly actions: DemoStore["actions"];
}

export interface RefreshCycleOptions extends StoreAccess {
  readonly worker: RefreshWorker;
  /**
   * Receives what the pass changed of the city, BEFORE the snapshot is
   * dispatched.
   *
   * The geometry cannot live in the store: it is `Float32Array` vertex data,
   * which RTK's serialisability scan rejects and devtools would try to
   * serialise on every action. But the 3D view is a snapshot subscriber, so it
   * has to be in place by the time that subscriber runs: hence "before", and
   * hence a callback rather than a return value.
   */
  readonly onCity: (built: BuiltCity) => void;
  /**
   * Draws the 3D view again from what `onCity` was given last: called when a
   * pass brings more after its snapshot is published, because the same
   * snapshot dispatched twice would draw the flat map twice too.
   */
  readonly redraw?: () => void;
  /**
   * Where the scene is anchored — READ, never decided here.
   *
   * This cycle used to own the decision, and that was the bug: a position change
   * drives three consumers (the camera pivot, the terrain load and this), and
   * this one runs LAST. The other two therefore read the outgoing anchor
   * whenever the anchor moved. The holder is advanced once by whoever handles
   * the position change, and everything downstream reads the same value.
   *
   * The page remains the SOURCE of the anchor rather than a copy of it — which
   * is what lets the camera pivot on the user without a worker round-trip.
   */
  readonly anchors: AnchorHolder;
  /**
   * The datum the mesh must stand on, read at post time.
   *
   * A GETTER rather than a value, because it changes with the MODE and this
   * cycle outlives an AR session. Returns the geoid undulation while AR runs
   * and `undefined` on the desktop; `main.ts` owns the single held value so the
   * terrain load and the mesh build cannot state different datums.
   *
   * Omitted behaves exactly as before, which is what keeps the existing tests
   * meaningful rather than merely passing.
   */
  readonly geoidUndulationM?: () => number | undefined;
  /**
   * The colour scheme the build must use, read at POST time like the datum:
   * the page answers the default while AR runs whatever is chosen, so the
   * choice and the link stay untouched and AR's own passes are the rebuilds.
   * Omitted sends none, which the worker reads as the default.
   */
  readonly colourScheme?: () => string;
  /**
   * The keys of the parts and the ground paint the page DRAWS, read at post
   * time, so the worker builds whatever the page lacks (a dropped reply
   * included). Omitted sends none, and then everything is built.
   */
  readonly drawn?: () => DrawnCityKeys;
  /**
   * Whether the build should include the land-use ground tint, read at post
   * time: the page answers `false` while AR runs, because AR draws no ground
   * plane. Omitted sends none, which the worker reads as `true`.
   */
  readonly groundTint?: () => boolean;
  /**
   * Whether the build invents roofs for the buildings the map says nothing
   * about (the layer list's switch), read at post time. Omitted sends none,
   * which the worker reads as `true`.
   */
  readonly inventedRoofs?: () => boolean;
  /**
   * Whether the build paints zebras and draws the pedestrian areas (the layer
   * list's switch), read at post time. Omitted sends none, read as `true`.
   */
  readonly markings?: () => boolean;
  /**
   * Whether the exact water is drawn, read at post time. Omitted sends none,
   * read as `false`.
   */
  readonly water?: () => boolean;
  /** The city's details, read at post time. Omitted sends none, read as none. */
  readonly detail?: () => CityDetail;
  /**
   * How far mapped colours are pulled into the look, the link's override.
   * Omitted, or answering undefined, sends none: the scheme's own strength.
   */
  readonly tagSoftening?: () => number | undefined;
  /** Whether the build brings the night's lights. Omitted sends none. */
  readonly nightStreets?: () => boolean;
  /**
   * A city build failed in the worker: the choices it was built with. Called
   * BEFORE the error reaches the store, so a switch can tell its own failed
   * build from any other failure before the error ends its wait.
   */
  readonly onBuildFailed?: (failed: MeshBuildChoices) => void;
  /**
   * The nine-stage breakdown for one pass, once it is complete.
   *
   * **A callback rather than a `console.info` here**, for the reason `onCity`
   * is one: this module is tested without a DOM and without a worker, and a
   * cycle that printed for itself could not be asserted on. `main.ts` wires it
   * to the console, exactly as it does for `GeoEventStats`.
   *
   * Optional so nothing that does not want the numbers has to take them — but
   * the cycle always COMPUTES them, because a breakdown that only exists when
   * someone is watching is a breakdown that is broken when they start.
   */
  readonly onTimings?: (timings: ClickTimings) => void;
  /**
   * The WHOLE CLICK, once its rings have all published.
   *
   * **Separate from `onTimings` because the per-ring lines cannot be summed to
   * it, and the difference is the point.** Each ring's `wallMs` is one worker
   * round trip plus its draw; everything else the cycle does — the
   * `fetchStarted` dispatch and its subscriber renders, the per-ring layer
   * reads, both guards, the gaps between passes, and printing the lines
   * themselves — falls outside every one of them.
   *
   * Worse, the per-ring residual is structurally blind to all of it: the
   * algebra in `click-timings.ts` shows page time CANCELS, leaving only
   * unattributed worker time. So without this clock a page-side stage nobody
   * enumerated could never surface — which is exactly the class of defect this
   * whole instrument was built after missing.
   */
  readonly onClickSummary?: (summary: ClickSummary) => void;

  /**
   * Called when this cycle starts running and when it stops.
   *
   * **The only honest "a refresh is in progress" the demo has.** The obvious
   * alternative is the store's `loading.phase`, and it is not one: this cycle
   * dispatches `fetchStarted` ONCE, above the ring loop, while every ring's
   * `snapshotReady` puts the phase back to idle — so the phase is idle for most
   * of a wait that can run to a minute. An indicator driven by it switches
   * itself off in the middle of the thing it exists to describe.
   *
   * Passed straight to `latestOnly`, so it fires on transitions only and a
   * supersession is silent. See `latest-only.ts`.
   */
  readonly onBusyChange?: (busy: boolean) => void;
  /**
   * Whether the worker should report its memory on each pass, read at post
   * time (the page answers true with `?perf=1` only). Omitted sends none.
   */
  readonly reportMemory?: () => boolean;
  /**
   * The load's extras from a published pass: the neighbour ring's state
   * (none with `ring=off`) and the worker's memory and step times
   * (`reportMemory` only). Called
   * AFTER the mesh and the snapshot are published, so the ring state it
   * carries describes what is drawn; not called when the reply has none.
   */
  readonly onLoadReport?: (report: LoadReport) => void;
}

/** What a pass reports beside its snapshot, for the pane and the perf log. */
type LoadReport = Pick<UpdateResult, "ring" | "memory" | "stepTimes">;

/** `Error` messages when we have one, the value's text when we do not. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * The fields read at POST time rather than at construction: the datum and the
 * colour scheme both change with the mode (AR entry draws the default colours
 * on the AR datum). Spread conditionally because `exactOptionalPropertyTypes`
 * distinguishes absent from undefined, and the protocol means ABSENT by
 * "desktop datum" and "default colours".
 */
function postTimeReads(options: RefreshCycleOptions): {
  geoidUndulationM?: number;
  colourScheme?: string;
  drawn?: DrawnCityKeys;
  groundTint?: boolean;
  inventedRoofs?: boolean;
  markings?: boolean;
  water?: boolean;
  detail?: CityDetail;
  tagSoftening?: number;
  nightStreets?: boolean;
  reportMemory?: boolean;
} {
  return definedOnly({
    geoidUndulationM: options.geoidUndulationM?.(),
    colourScheme: options.colourScheme?.(),
    drawn: options.drawn?.(),
    groundTint: options.groundTint?.(),
    inventedRoofs: options.inventedRoofs?.(),
    markings: options.markings?.(),
    water: options.water?.(),
    detail: options.detail?.(),
    tagSoftening: options.tagSoftening?.(),
    nightStreets: options.nightStreets?.(),
    reportMemory: options.reportMemory?.(),
  });
}

/** Hands on what a pass carries of ring state, memory and step times. */
function reportLoad(
  onLoadReport: RefreshCycleOptions["onLoadReport"],
  { ring, memory, stepTimes }: UpdateResult,
): void {
  const report: LoadReport = definedOnly({ ring, memory, stepTimes });
  if (Object.keys(report).length > 0) onLoadReport?.(report);
}

/** What a pass brings for the 3D view's geometry. */
export type BuiltCity = Pick<UpdateResult, "city" | "slabs" | "underground">;

/** The fields whose value is not `undefined`, so absent stays absent. */
function definedOnly<T extends object>(
  fields: T,
): { [K in keyof T]?: Exclude<T[K], undefined> } {
  return Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined),
  ) as { [K in keyof T]?: Exclude<T[K], undefined> };
}

/**
 * Builds the demo's one async action: fetch, score, publish.
 *
 * Coalesced through `latestOnly` because the map stays clickable across an 18 s
 * fetch and two overlapping runs would drive one `AffordanceIndex` concurrently,
 * letting the EARLIER one write the final state. Latest-wins rather than a lock:
 * an 18 s dead zone after every click would break the demo's only interaction.
 */
export function createRefreshCycle(
  options: RefreshCycleOptions,
): LatestOnly<void> {
  const { store, actions, worker, onCity, anchors, onTimings, onClickSummary } =
    options;

  return latestOnly(
    async (_input: void, signal) => {
      const { position, category } = selectOsmView(store.getState());
      // READ, NOT DECIDED. The holder was advanced by whoever handled the position
      // change, before the camera and the terrain load read it — see
      // `scene-anchor.ts` for why that ordering is structural rather than a rule.
      // A refresh with no position change (a category switch, a layer toggle, the
      // initial load) reads the same origin it read last time, which is exactly
      // right: the ENU frame belongs to the scene, not to this call.
      const frameOrigin = anchors.origin;
      const failuresAtStart = selectDataFailures(store.getState());

      // THE CLICK-LEVEL WALL CLOCK, OPENED BEFORE THE DISPATCH (r504 review).
      // It used to open twenty-two lines below, after `fetchStarted` — while
      // three separate places (this file's `onClickSummary` doc, `ClickSummary`
      // in `click-timings.ts`, and `main.ts`) all said `pageResidualMs` covers
      // "the `fetchStarted` dispatch and its subscriber renders".
      //
      // A synchronous store dispatch with subscriber renders behind it is
      // EXACTLY the page-side stage that this click metric exists to make
      // visible, and it was the one page-side stage the docs named by hand
      // while measuring none of it. Since `pageResidualMs` is the only clock
      // in the instrument that can ever see page time — the per-ring algebra
      // cancels it — an unmeasured page stage here is invisible everywhere.
      const clickStart = nowMs();
      store.dispatch(
        actions.fetchStarted(
          `Fetching and scoring around ${position.lat.toFixed(5)}, ${position.lng.toFixed(5)}…`,
        ),
      );

      try {
        // RING BY RING (W16). Each pass widens the scored disk and publishes what
        // it has, so the map fills outward instead of appearing all at once after
        // the widest pass. `AffordanceIndex.update` sorts nearest-first precisely
        // so an interrupted run has done the most useful work first; this is the
        // interruption it was written for.
        //
        // THE CITY IS NOT BUILT AGAIN PER PASS. Only the scored areas change
        // with the radius; the city depends on the features, the terrain and
        // the frame, none of which a widening ring touches. The worker sees
        // what the page draws and builds only what differs.
        const rings: ClickTimings[] = [];
        for (const radius of PROGRESSIVE_RADII) {
          // THE CELL ARRAY ONLY TRAVELS IF SOMETHING DRAWS IT (round 10, stage B).
          // Read per ring rather than captured once, so toggling the layer
          // mid-widening takes effect on the next ring instead of being decided by
          // whatever was true when the click landed.
          const includeCells = isLayerEnabled(
            selectLayers(store.getState()),
            "cells",
          );
          // Read per ring for the same reason `includeCells` is: intent belongs to
          // the moment it is used, not to the moment the run was queued.
          const includeUnderground = isLayerEnabled(
            selectLayers(store.getState()),
            "underground",
          );
          // STAGE 8's ANCHOR. Clocked wholly on THIS side, and paired with the
          // worker's own `workerTotalMs` clocked wholly on that side, so the
          // clone cost is a difference of two durations rather than of two
          // timestamps. A dedicated worker has its own `performance.timeOrigin`,
          // which makes a cross-boundary timestamp subtraction an offset rather
          // than an elapsed time — and every existing timing in this demo is
          // taken inside the worker, so nothing here warned about it.
          const callStart = nowMs();
          let isPublished = false;
          let stepDrawMs = 0;
          /** False when the run is over: superseded, or its data has failed. */
          const mayPublish = (): boolean =>
            !signal.aborted &&
            selectDataFailures(store.getState()) === failuresAtStart;
          /**
           * Hands the geometry over, then the snapshot, each pass's once: a
           * later part of the same pass only draws the 3D view again.
           * Returns how long that took, ms.
           */
          const publish = (
            snapshot: DemoSnapshot | undefined,
            scene: BuiltCity | undefined,
            /** The same pass still builds the houses of the user's cell. */
            housesDue: boolean,
          ): number => {
            const drawStart = nowMs();
            // A SNAPSHOT ALONE SAYS NOTHING ABOUT HOUSES: which pass builds
            // them is decided when the ground stands.
            if (scene !== undefined) {
              // Only a change: every dispatch wakes every subscriber.
              if (selectHousesDue(store.getState()) !== housesDue) {
                store.dispatch(housesDueChanged(housesDue));
              }
              onCity(scene);
            }
            if (snapshot !== undefined && !isPublished) {
              isPublished = true;
              store.dispatch(actions.snapshotReady(snapshot));
            } else options.redraw?.();
            return Math.max(0, nowMs() - drawStart);
          };
          const reply = await worker.call(
            "update",
            {
              position,
              frameOrigin,
              category,
              radius,
              includeCells,
              includeUnderground,
              // ON AN ABSOLUTE TIMELINE, so the worker can subtract it from its
              // own reading and get the QUEUE WAIT. That is the one duration
              // neither side can measure alone: the page sees post-to-reply, the
              // worker sees handler-start-to-end, and the gap between them is
              // where a busy worker hides. See `monotonic-clock.ts`.
              postedAtEpochMs: nowEpochMs(),
              // THE DATUM THIS BUILD REQUIRES. Read at post time, not captured at
              // construction: the cycle outlives an AR session and the datum
              // changes with the mode. Spread conditionally because
              // `exactOptionalPropertyTypes` distinguishes absent from undefined,
              // and the protocol means ABSENT by "desktop datum".
              ...postTimeReads(options),
            },
            {
              signal,
              // THE AREAS, SECONDS BEFORE THE HOUSES. Under the same guards as
              // the reply below, for the same reasons.
              onStep: ({ snapshot, scene }) => {
                if (!mayPublish()) return;
                // APART FROM THE LAST DRAW: the call is still out, so its round
                // trip holds this time already.
                stepDrawMs += publish(snapshot, scene, true);
              },
            },
          );
          const { snapshot, city, slabs, underground, workerTimings } = reply;
          const roundTripMs = Math.max(0, nowMs() - callStart);
          // NOTHING IS APPLIED FOR A SUPERSEDED RUN. Normally the abort rejects the
          // call before it resolves, but there is a real race: if the worker's reply
          // has already landed when the newer input arrives, the promise is already
          // settled and the cancellation has nothing left to cancel. Without this
          // guard that snapshot would be dispatched — a visible flash of the previous
          // position before the current one replaces it.
          //
          // It also ENDS THE LOOP, which is the other half of the guarantee: the
          // remaining rings belong to a place the user has left, and scoring them
          // would spend the worker on ground nobody is looking at.
          //
          // A DATA FAILURE REPORTED WHILE THIS PASS WAS IN FLIGHT ENDS THE RUN
          // (the worker died): the store dropped the snapshot, and this reply
          // must not bring one back over the error.
          //
          // NOT the error phase: a notice of another flow (a refused location,
          // a failed quest search) sets the same phase and says nothing about
          // this place. Its message is a toast, which the next snapshot does
          // not erase, so the load goes on under it.
          //
          // CHECKED HERE, immediately before publishing, because the failure
          // can arrive while a pass is already in flight.
          if (!mayPublish()) return;
          const built = definedOnly({ slabs, underground });
          // Mesh FIRST, then dispatch. The 3D view draws from a snapshot
          // subscription, so a dispatch before the mesh is in place would draw the
          // new snapshot's cells over the PREVIOUS mesh — one frame of buildings
          // belonging to somewhere else, which is the class of disagreement the
          // store was introduced to make impossible.
          // STAGE 9 — the three.js upload and the store dispatch that drives the
          // status line. Clocked around BOTH, because the ordering constraint
          // above means they are one indivisible step from the user's point of
          // view: the frame the user sees is the one after this pair.
          //
          // A FAILED CITY BUILD KEEPS THE MAP. The snapshot is sound (scoring
          // and the map do not depend on the mesh), so it is published and
          // the failure reported beside it as non-fatal. The run ends here, as a
          // wider pass would fail the same way, and the 3D view keeps what it
          // drew last of that cell. The reply's city still goes to the page: it
          // names the cells that can be built, and they are asked for next.
          if (city.failed !== undefined) {
            reportFailedBuild(
              failedBuildError(city.failed),
              options.onBuildFailed,
            );
            publish(snapshot, { city, ...built }, false);
            store.dispatch(actions.nonFatalError(city.failed.message));
            reportLoad(options.onLoadReport, reply);
            return;
          }
          const drawMs = publish(snapshot, { city, ...built }, false);
          reportLoad(options.onLoadReport, reply);

          // REPORTED AFTER THE PUBLISH, so measuring never delays what the user
          // is waiting for. Always computed, even with no listener: a breakdown
          // that only exists when someone is watching is one that is broken when
          // they start watching.
          const ring = composeClickTimings({
            radius,
            pipeline: snapshot.timings,
            worker: workerTimings,
            roundTripMs,
            stepDrawMs,
            drawMs,
          });
          rings.push(ring);
          onTimings?.(ring);
        }
        // AFTER THE LOOP, so it covers the gaps between passes and the per-ring
        // bookkeeping. Reported only when at least one ring published: a run that
        // was superseded before publishing anything has no click to summarise,
        // and a "0 ms across 0 rings" line would be noise on every abort — of
        // which there is one per click the user makes while a fetch is in
        // flight, i.e. the common case on a slow network.
        if (rings.length > 0) {
          onClickSummary?.(
            composeClickSummary(Math.max(0, nowMs() - clickStart), rings),
          );
        }
      } catch (error) {
        // A SUPERSEDED RUN IS NOT A FAILURE, and treating it as one was the
        // reported "the scene resets" bug (finding R3-5).
        //
        // A newer click or a category change aborts the run in flight
        // (`latest-only.ts`), the RPC rejects with `RpcAbortError`
        // (`worker/rpc-client.ts`), and this `catch` used to hand that to
        // `fetchFailed` — which clears the snapshot, the selected cell and the
        // selected feature by design, because a DATA failure means nothing new was
        // produced and anything still drawn is unsupported. None of that is true
        // of an abort: the data is fine, a newer run is already queued, and the
        // only thing that happened is that this one stopped early.
        //
        // Both views are snapshot subscribers, so the dispatch blanked the map and
        // the 3D scene and closed the details panel — on nearly every second
        // click, because three progressive rings over a 2.8 km mesh build leave a
        // wide window in which to be superseded.
        //
        // KEYED ON `signal.aborted`, NOT ON THE ERROR TYPE. Only this demo's own
        // coalescing aborts these calls, so the signal is the authoritative fact;
        // matching `RpcAbortError` would need an import across the worker boundary
        // and would still miss an abort that surfaces as some other error on the
        // way out (the worker's own `DOMException("Aborted")`, for one).
        //
        // The two guards further up do NOT cover this: they check the signal after
        // an await RESOLVES, and an aborted call rejects instead.
        if (signal.aborted) return;
        reportFailedBuild(error, options.onBuildFailed);
        store.dispatch(actions.fetchFailed(messageOf(error)));
      }
    },
    // Its own catch reports what a run can fail at; this is for what escapes it.
    (error) => {
      reportFailure("the refresh", error, (message) => {
        store.dispatch(actions.nonFatalError(message));
      });
    },
    options.onBusyChange === undefined
      ? {}
      : { onBusyChange: options.onBusyChange },
  );
}

/**
 * Runs one view's draw, reporting a failure without discarding the snapshot.
 *
 * `label` names the view in the message, because "the 3D view failed" and "the
 * map failed" send a reader to different files and the raw exception rarely
 * says which one it came from.
 *
 * Also the reason a throwing view cannot break the others: store subscribers run
 * inside `dispatch`, so an exception escaping one would propagate out of the
 * dispatch that fed them all and skip every later subscriber — turning one
 * broken pane into a blank app.
 *
 * `isNew` filters the report: a view drawn at every pass of a run would raise
 * the same notice at each (`error-notices.ts`).
 */
export function renderSafely(
  access: StoreAccess,
  label: string,
  draw: () => void,
  isNew: (message: string) => boolean = () => true,
): void {
  try {
    draw();
  } catch (error) {
    const message = `${label}: ${messageOf(error)}`;
    if (!isNew(message)) return;
    access.store.dispatch(access.actions.nonFatalError(message));
  }
}
