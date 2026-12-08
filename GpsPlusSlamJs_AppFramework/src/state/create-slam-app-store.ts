/**
 * `createSlamAppStore` — composable Redux store factory for AR+GPS apps.
 *
 * Introduced in Iter 1 of the AppFramework/RecorderApp boundary migration.
 * Wires the three library reducers (`gpsData`, `gpsElements`, `arElements`),
 * the framework's recording lifecycle slice, and the persistence middleware.
 *
 * Recorder-only state (routing screen, ref-points, scenario) is plugged in
 * by the consumer via `extraReducers` / `extraMiddleware`. The factory itself
 * never references those concepts so apps that don't need them (POI viewers,
 * navigation arrows, …) compose freely.
 *
 * This is the framework's ONLY store factory (the legacy
 * `createRecorderStore`/`store.ts` it replaced moved out in Iter 1D); the
 * core library's license error messages point here as the remediation.
 */

import {
  combineReducers,
  configureStore,
  type Middleware,
  type Reducer,
  type ReducersMapObject,
  type UnknownAction,
} from '@reduxjs/toolkit';
import {
  gpsDataReducer,
  gpsElementsReducer,
  arElementsReducer,
  sanitizeForDevTools,
  validateLicenseKey,
  setZeroPos,
  setColdStartOverrideEnabled,
  setCompassRotationPriorEnabled,
  setCompassWebXRConsistencyEnabled,
  setCompassExperimentEnabled,
  setConsensusSolverComparisonEnabled,
  setCompassVoteWeight,
  setRevisitAlignmentEnabled,
  type RootState as LibraryRootState,
} from 'gps-plus-slam-js';
import { COMMUNITY_LICENSE_KEY } from 'gps-plus-slam-js/community-license-key';
import type { StorageBackend } from '../storage/storage-backend';
import type { SessionMetadata as OpfsSessionMetadata } from '../storage/opfs-storage';
import {
  recordingReducer,
  recordWriteFailure,
  type RecordingState,
} from './recording-slice';
import { trackingReducer, type TrackingSliceState } from './tracking-slice';
import {
  trackingQualityReducer,
  createTrackingQualityListenerMiddleware,
  type TrackingQualitySliceState,
  type TrackingQualityOptions,
} from './tracking-quality';
import {
  createPersistenceMiddleware,
  slicePrefixOf,
} from './persistence-middleware';
import {
  createSlamAppStoreListenerMiddleware,
  type CompassOptIn,
} from './slam-app-store-listener';
import { recordDiagnostic } from './diagnostics-action';
import {
  arSpaceCorrectionReducer,
  relocalizationObserved,
  type ArSpaceCorrectionState,
} from './ar-space-correction-slice';
import {
  odometryFrameReducer,
  type OdometryFrameState,
} from './odometry-frame-slice';
import { resetSlamAppState } from './slam-app-reset';

/**
 * Slice prefixes the framework always persists, derived from the actual
 * library / framework action creators (never hand-typed). A rename of the
 * `gpsData` or `recording` slice therefore propagates here automatically
 * instead of silently dropping that slice's actions from recordings.
 */
const BUILTIN_PERSISTED_PREFIXES: readonly string[] = [
  slicePrefixOf(setZeroPos.type), // library `gpsData` slice
  slicePrefixOf(recordWriteFailure.type), // framework `recording` slice
  // Log-only notes an app makes about itself (owner decision, 2026-08-23).
  // Built in rather than opt-in: the whole value is that a recording made by
  // ANY consumer can be asked what happened, and an app that never dispatches
  // one pays nothing for the prefix being listed. See `diagnostics-action.ts`
  // for why the action has no reducer.
  slicePrefixOf(recordDiagnostic.type),
  // Raw relocalization observations: a replay re-derives the AR-space
  // correction from them (`ar-space-correction-slice.ts`).
  slicePrefixOf(relocalizationObserved.type),
];

type LibraryGpsDataState = NonNullable<LibraryRootState['gpsData']>;

/**
 * `gpsData` fields that can record a boolean compass opt-in. Filtering the
 * key union to boolean-typed fields keeps the opt-in table compile-checked:
 * a typo'd field name OR a field of the wrong type (e.g. the numeric
 * `compassVoteWeight`) fails to type-check as a table row.
 *
 * The guarantee is **read-side only**: `flag` is only ever read (via `isDecided`),
 * while the write goes through `setFlag`, whose reducer owns whichever field its
 * action writes. So the filter does not stop a row from pairing one flag with a
 * DIFFERENT flag's setter — that combination type-checks, and its failure mode is
 * the expensive one: `isSet` reads a field the `apply` never writes, so it never
 * flips, and per the listener's reference guard the opt-in re-fires on every later
 * `gpsData` mutation — i.e. on every GPS fix, for the rest of the session. Keep the
 * two halves of a row visually adjacent so a mismatch is obvious on sight.
 * A numeric field is in fact just an instance of that same mispairing, which is why
 * the filter earns its keep independently of the `isSet` form: no
 * `(value: boolean) => UnknownAction` can write a numeric field, so its `isSet`
 * never flips and it storms identically. (Before 2026-07-26 it failed one step
 * earlier and more visibly — `isSet` compared `=== true` against a value that could
 * never be `true`, i.e. an unsatisfiable comparison rather than an unwritten field.)
 */
type BooleanCompassFlagField = {
  [K in keyof LibraryGpsDataState]-?: NonNullable<
    LibraryGpsDataState[K]
  > extends boolean
    ? K
    : never;
}[keyof LibraryGpsDataState];

/**
 * Base shape produced by `createSlamAppStore` with no `extraReducers`.
 *
 * Library state (`gpsData` / `gpsElements` / `arElements`) plus the
 * framework recording slice (`recording`).
 */
export interface SlamAppRootState extends LibraryRootState {
  recording: RecordingState;
  tracking: TrackingSliceState;
  trackingQuality: TrackingQualitySliceState;
  arSpaceCorrection: ArSpaceCorrectionState;
  odometryFrame: OdometryFrameState;
}

/** A bare-minimum middleware signature compatible with RTK's middleware list. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type SlamAppMiddleware = Middleware<any, any, any>;

/**
 * Consumer summariser THEN framework sanitizer.
 *
 * Exported so the ORDER is testable. Inline in the factory it was reachable
 * only through the devtools extension, i.e. not at all from a test -- and the
 * order is the whole safety property: the consumer collapses its own large
 * slice, and the framework then redacts pose and GPS data from what is left.
 * Reversed, a consumer summariser that dropped fields could drop the redaction
 * with them.
 */
export function composeStateSanitizer(
  consumer: (<S>(state: S) => S) | undefined,
  framework: <T>(value: T, depth?: number) => T
): <S>(state: S) => S {
  if (consumer === undefined) return framework;
  return <S>(state: S): S => framework(consumer(state));
}

/**
 * The compass opt-ins of {@link SlamAppStoreOptions}, also the value its
 * `readCompassOptions` getter returns.
 */
export type SlamAppCompassOptions = Pick<
  SlamAppStoreOptions,
  | 'enableCompassColdStartOverride'
  | 'enableCompassRotationPrior'
  | 'enableCompassWebXRConsistency'
  | 'enableCompassExperiment'
  | 'enableConsensusSolverComparison'
  | 'compassVoteWeight'
  | 'enableRevisitAlignment'
>;

/**
 * Options for {@link createSlamAppStore}.
 */
export interface SlamAppStoreOptions<
  ExtraReducers extends ReducersMapObject = Record<string, never>,
> {
  /**
   * Persistence backend used to bridge Redux actions to durable storage.
   * Tests / replay paths should pass `NullStorageBackend`.
   */
  storageBackend: StorageBackend;

  /**
   * Caller-supplied reducers added alongside the framework's built-ins.
   * Use this seam to plug recorder slices (routing, refPoints, scenario)
   * or any app-specific state without forking the factory.
   */
  extraReducers?: ExtraReducers;

  /**
   * Caller-supplied middlewares appended after RTK defaults and the
   * persistence middleware.
   */
  extraMiddleware?: ReadonlyArray<SlamAppMiddleware>;

  /**
   * Additional slice prefixes to persist beyond the framework built-ins
   * (`gpsData`, `recording`, `diagnostics`). Pass caller-owned slice names derived from
   * the slice itself — e.g. `slicePrefixOf(addRefPointEntry.type)` or
   * `refPointsSlice.name` — never a hand-typed literal, so a rename can
   * never silently drop the slice's actions from recordings.
   */
  persistedExtraPrefixes?: readonly string[];

  /**
   * Invoked when the persistence middleware fails to durably write an action.
   */
  onWriteFailure?: (error: Error) => void;

  /**
   * Replaces the persistence gate (`recording.isRecording`) with this
   * predicate, for a recording that outlives the app's sessions. Absent =
   * today's gate. See `PersistenceMiddlewareOptions.persistWhile`.
   */
  persistWhile?: () => boolean;

  /**
   * Keep numbering persisted actions across `startSession`s instead of
   * restarting at `000001.json`. Default `false`. See
   * `PersistenceMiddlewareOptions.continuousActionIndex`.
   */
  continuousActionIndex?: boolean;

  /**
   * Disables RTK's expensive dev-only middleware (Serializable / Immutable
   * checks). Default `true`; set `false` for high-throughput replay scenarios.
   */
  enableDevChecks?: boolean;

  /**
   * Action types the serializable check should skip, ADDED to the framework's.
   *
   * **A consumer with a large non-serialisable value of its own had no option
   * short of `enableDevChecks: false`**, which trades one slice's cost for
   * every check in the app. The OSM demo is the case that surfaced it: it
   * exempts its scored snapshot on a measured 71 ms per dispatch, and AR mode
   * requires it to adopt this factory because the alignment wiring reads
   * framework GPS state.
   *
   * ADDED, never replacing. A caller-supplied list that overrode the defaults
   * would silently reintroduce a deep walk on `tracking/poseReceived`, which
   * dispatches at 60–90 Hz — the exact cost E-7 removed.
   */
  serializableIgnoredActions?: readonly string[];

  /** State paths the serializable check should skip. Added, never replacing. */
  serializableIgnoredPaths?: readonly string[];

  /** State paths the immutable check should skip. Added, never replacing. */
  immutableIgnoredPaths?: readonly string[];

  /**
   * Summarise consumer state before the devtools extension serialises it.
   *
   * **Composed WITH the framework's sanitizer, not instead of it** — this runs
   * first and its result is then passed through `sanitizeForDevTools`, so a
   * consumer can collapse its own large slice without disabling the framework's
   * own redaction of pose and GPS data.
   *
   * The framework's sanitizer walks and rebuilds every array and plain object
   * to depth 10 on every dispatch. That is the right default and it is
   * expensive for a consumer holding a large slice: the OSM demo's snapshot is
   * ~931 scored cells, deep-copied on every dispatch after migrating to this
   * factory — reintroducing the cost its `serializableIgnoredPaths` exemption
   * exists to avoid, through the other channel.
   *
   * **STATE ONLY, and the limit is worth stating because it is easy to assume
   * otherwise.** `actionSanitizer` is not configurable and still walks every
   * dispatched payload to depth 10, so the demo's `snapshotReady` action is
   * still rebuilt on every refresh. That is a cost this factory INTRODUCED —
   * the demo previously ran with a state sanitizer and no action one — and it
   * is open, not fixed. An earlier version of this comment claimed the hook
   * "removes both"; it removes the state half.
   */
  devToolsStateSanitizer?: <S>(state: S) => S;

  /**
   * License key for the core library. Defaults to the bundled community key.
   * Apps with a paid license override here. Validation always runs and throws
   * on invalid / expired / empty keys.
   *
   * @see EULA.md §3 — License Key
   */
  licenseKey?: string;

  /**
   * Optional overrides for the tracking-quality reporter
   * (matrix-history size, residual window, thresholds, etc.).
   */
  trackingQualityOptions?: Partial<TrackingQualityOptions>;

  /**
   * Enable the library's Phase-4 **Stage-0** cold-start compass yaw override.
   * **Default `true`** — Stage 0 is a field-validated, default-on feature: at
   * cold start the GPS-derived yaw is unobservable (clustered fixes ⇒ a yaw set
   * by noise that flips as the user looks around), so the compass heading gives
   * a roughly-correct, stable orientation immediately ("open app, stand still,
   * look around" works). It is an observability-gated handover — once a walked
   * baseline conditions the GPS yaw, the solve hands back to GPS — so it does no
   * harm once GPS is observable. Pass `false` to opt out (the recorder exposes
   * this as a settings toggle).
   *
   * The factory dispatches `setColdStartOverrideEnabled(<this value>)` — `false`
   * included — the first time `gpsData` becomes non-null (right after the first
   * `setZeroPos`, since the flag lives on that slice and cannot be set before it
   * exists).
   *
   * Replay/determinism: **since gps-plus-slam-js 1.16.0 the library's
   * `DefaultAlignmentConfig.useCompassColdStartOverride` is `true`**, so "no
   * recorded opt-in action" no longer means "override off" — it means "whatever
   * the library currently defaults to". That is why the value is dispatched
   * explicitly rather than only when true: the recorded action stream states
   * which configuration a session ran with, so a future library-default change
   * cannot reinterpret an existing recording. A recording carrying
   * `setColdStartOverrideEnabled(true)` replays with the override on; one
   * carrying `false` replays with it off, regardless of the library default.
   * **For field-calibration recordings, turn this OFF** (recorder
   * settings) so the captured compass behaviour is unmodified.
   *
   * Caveat for recordings made BEFORE 1.16.0 with the override off: they carry no
   * opt-in action at all, so faithful replay depends on the replaying consumer
   * passing `false` — which `RecorderApp`'s replay mode does (see
   * `replay-mode.ts`).
   */
  enableCompassColdStartOverride?: boolean;

  /**
   * **Debug/experiment flag** — enable the library's Phase-4 **Stage-C**
   * trust-gated compass rotation prior (keeps a steady compass vote once GPS yaw
   * is observable + the compass is trusted; supersedes Stage 0). Dispatches
   * `setCompassRotationPriorEnabled(true)` once `gpsData` exists. Default `false`
   * ⇒ byte-identical. Like the Stage-0 flag, the action persists into recordings.
   */
  enableCompassRotationPrior?: boolean;

  /**
   * **Debug/experiment flag** — enable the library's GPS-free compass↔WebXR
   * consistency gate. When on, the compass override (Stage 0 / Stage C) abstains
   * unless the compass is rotating in lock-step with the WebXR pose. Dispatches
   * `setCompassWebXRConsistencyEnabled(true)` once `gpsData` exists. Default
   * `false` ⇒ byte-identical. The action persists into recordings.
   */
  enableCompassWebXRConsistency?: boolean;

  /**
   * **Field-test flag**: enable the library's compass EXPERIMENT combo: Stage-C
   * rotation prior + trust tolerance 15° (the census-backed activating value) +
   * C′ compass-guided pair selection. Dispatches
   * `setCompassExperimentEnabled(true)` once `gpsData` exists; the combo itself
   * lives in the library (single boolean crosses the boundary). Default `false`
   * ⇒ byte-identical. The action persists into recordings, so replays/censuses
   * can attribute. Keep OFF for calibration recordings.
   */
  enableCompassExperiment?: boolean;

  /**
   * **Field-test flag** — enable the library's alternative robust-solver
   * comparison arm (NOT a compass mechanism — a generic outlier-tolerant
   * position fit, rejected as a default on the evaluation corpus but exposed
   * for on-device A/B against the compass experiment; adds run-to-run
   * variance by nature). Dispatches `setConsensusSolverComparisonEnabled(true)`
   * once `gpsData` exists. Default `false` ⇒ byte-identical. The action
   * persists into recordings.
   */
  enableConsensusSolverComparison?: boolean;

  /**
   * **Field-test knob** — steady-state compass vote weight ∈ [0,1] for the
   * rotation prior / compass experiment (the recorder's vote-weight slider).
   * Dispatches `setCompassVoteWeight(w)` once `gpsData` exists. Absent ⇒ the
   * library default; only consulted while a rotation prior is active. The
   * action persists into recordings.
   */
  compassVoteWeight?: number;

  /**
   * Solve the alignment on the revisit-corrected odometry: dispatches the
   * library's `setRevisitAlignmentEnabled(true)` once `gpsData` exists (the
   * switch is a no-op before `setZeroPos`). Default `false`, the library's
   * own default, so nothing is dispatched. Without a revisit correction in
   * the store the solve is the same either way. The action persists into
   * recordings, so a replay solves with the same switch.
   */
  enableRevisitAlignment?: boolean;

  /**
   * Read the compass opt-ins each time they are applied (when `gpsData`
   * appears), instead of the seven fixed fields above, which it replaces when
   * given. For an app that records several sessions in one store: a setting
   * changed between two recordings then reaches the second one, as a store
   * built per recording would.
   */
  readCompassOptions?: () => SlamAppCompassOptions;

  /**
   * Slices that survive {@link resetSlamAppState}; every other slice goes
   * back to its initial state on that action. Default: none. `gpsData` is
   * refused: the compass opt-ins are applied again only when it goes back to
   * `null`, so a kept `gpsData` would leave the next recording without them.
   */
  keepOnReset?: ReadonlyArray<keyof SlamAppRootState | keyof ExtraReducers>;
}

/**
 * Combined root state: the framework's base state plus any caller-supplied
 * extras. Generic so consumers get exact typing for the slices they add.
 */
export type SlamAppCombinedState<
  ExtraReducers extends ReducersMapObject = Record<never, never>,
> = SlamAppRootState & {
  [K in keyof ExtraReducers]: ExtraReducers[K] extends Reducer<infer S>
    ? S
    : never;
};

/**
 * The store object returned by {@link createSlamAppStore}.
 *
 * Wraps RTK's store and adds storage-delegation helpers so consumers can
 * issue frame / metadata writes without holding a separate handle to the
 * `StorageBackend`.
 */
export interface SlamAppStore<
  ExtraReducers extends ReducersMapObject = Record<string, never>,
> {
  getState: () => SlamAppCombinedState<ExtraReducers>;
  dispatch: ReturnType<typeof configureStore>['dispatch'];
  subscribe: (listener: () => void) => () => void;
  /** Persist a captured camera frame via the configured backend. */
  writeFrame: (blob: Blob, index: number) => Promise<void>;
  /** Persist session metadata (`session.json`) via the configured backend. */
  writeSessionMetadata: (metadata: OpfsSessionMetadata) => Promise<void>;
  /**
   * Resolves once every action write queued by the persistence middleware
   * has settled. The stop flow MUST await this before anything reads the
   * session's `actions/` (final sync, ZIP export) — the write queue is
   * async, so an action dispatched moments before Stop could otherwise
   * land after the export enumerated the directory and miss the zip.
   */
  flushPendingActionWrites: () => Promise<void>;
}

/**
 * The root reducer: the combined slices, plus {@link resetSlamAppState},
 * which rebuilds the state from the `keep` slices only. The kept slices
 * still see the action; every other slice is `undefined` to its reducer and
 * so returns its initial state, as in a store built a moment ago.
 */
function withReset(
  reducers: ReducersMapObject,
  keep: readonly string[]
): Reducer {
  const unknown = keep.filter((key) => !Object.hasOwn(reducers, key));
  if (unknown.length > 0) {
    throw new Error(
      `keepOnReset names slice(s) the store does not have: ${unknown.join(', ')}.`
    );
  }
  if (keep.includes('gpsData')) {
    throw new Error(
      'keepOnReset must not keep gpsData: the compass opt-ins are applied ' +
        'again only when gpsData goes back to null.'
    );
  }
  const combined = combineReducers(reducers);
  return (
    state: Record<string, unknown> | undefined,
    action: UnknownAction
  ) => {
    if (state === undefined || !resetSlamAppState.match(action)) {
      return combined(state, action);
    }
    const kept: Record<string, unknown> = {};
    for (const key of keep) kept[key] = state[key];
    return combined(kept, action);
  };
}

/**
 * Build a Redux store wired with library + recording slices, persistence
 * middleware, and any caller-supplied extras. See module docstring for the
 * design rationale.
 */
export function createSlamAppStore<
  ExtraReducers extends ReducersMapObject = Record<string, never>,
>(options: SlamAppStoreOptions<ExtraReducers>): SlamAppStore<ExtraReducers> {
  const {
    storageBackend,
    extraReducers,
    extraMiddleware,
    persistedExtraPrefixes,
    onWriteFailure,
    persistWhile,
    continuousActionIndex,
    enableDevChecks = true,
    licenseKey = COMMUNITY_LICENSE_KEY,
    trackingQualityOptions,
    readCompassOptions,
    keepOnReset = [],
    serializableIgnoredActions,
    serializableIgnoredPaths,
    immutableIgnoredPaths,
    devToolsStateSanitizer,
  } = options;

  validateLicenseKey(licenseKey);

  // Boundary validation: `extraReducers` is spread AFTER the built-ins, so a
  // colliding key would silently REPLACE a framework reducer (e.g. a custom
  // `gpsData` corrupting GPS state with no diagnostic). Fail loudly instead,
  // naming every offending key (PR #17 review).
  const builtins = {
    gpsData: gpsDataReducer,
    gpsElements: gpsElementsReducer,
    arElements: arElementsReducer,
    recording: recordingReducer,
    tracking: trackingReducer,
    trackingQuality: trackingQualityReducer,
    arSpaceCorrection: arSpaceCorrectionReducer,
    odometryFrame: odometryFrameReducer,
  };
  // Reserved WITHOUT a reducer: `diagnostics` deliberately has none (see
  // `diagnostics-action.ts`), so it cannot sit in `builtins` — but its prefix
  // is on the built-in persistence whitelist above, so a consumer slice with
  // that name would have EVERY one of its actions silently written into
  // recordings. A silent WRITE, the inverse of the silent drop the whitelist
  // guards against, and invisible to the reducer-collision check alone.
  const reservedPrefixOnlyKeys = [slicePrefixOf(recordDiagnostic.type)];
  if (extraReducers) {
    const reserved = [...Object.keys(builtins), ...reservedPrefixOnlyKeys];
    const collisions = Object.keys(extraReducers).filter((key) =>
      reserved.includes(key)
    );
    if (collisions.length > 0) {
      throw new Error(
        `extraReducers must not overwrite framework-reserved slice(s): ` +
          `${collisions.join(', ')}. Reserved keys: ${reserved.join(', ')}.`
      );
    }
  }

  const reducers = {
    ...builtins,
    ...(extraReducers ?? ({} as ExtraReducers)),
  };
  const reducer = withReset(reducers, keepOnReset.map(String));

  const trackingQualityMiddleware = createTrackingQualityListenerMiddleware(
    trackingQualityOptions
  );

  // Debug/experiment opt-ins for the compass alignment flags. They live on the
  // `gpsData` slice, which is `null` until the first `setZeroPos`, so a listener
  // middleware applies them once that slice exists. Each opt-in: a predicate
  // reading whether the flag is already set, and the action that sets it.
  //
  // Why a listener middleware (not a `store.subscribe` dispatch): the apply must
  // dispatch a follow-up action in reaction to `gpsData` appearing. A synchronous
  // `store.subscribe` dispatch runs INSIDE the trigger's `next()`, and the
  // persistence middleware assigns its replay index AFTER `next()` — so the opt-in
  // would get a LOWER index than the `setZeroPos` that created `gpsData`, be
  // recorded BEFORE its trigger, and be dropped on replay (field bug 2026-06-27,
  // recordings 64c6a294 / e7431b85). A prepended listener-middleware effect runs
  // after the trigger unwinds, so the opt-in is a top-level dispatch persisted
  // AFTER setZeroPos — correct replay order by construction, no `queueMicrotask`
  // / re-entrancy guard to hand-maintain. See `slam-app-store-listener.ts`.
  // The six boolean opt-ins share one shape: an options flag, the gpsData
  // field that records it, and the library action that sets it — so they are
  // one table row each: adding a compass toggle means adding a row (plus its
  // option + doc above), not hand-rolling another push block. The vote weight
  // is NOT a row because it carries a NUMBER rather than a boolean, so it cannot
  // satisfy `BooleanCompassFlagField`; its `isSet` follows the same
  // "decided" (`!== undefined`) rule as the rows, and its action dispatches the
  // value. Anything added here does too — see `slam-app-store-listener.ts.md`
  // §Invariants for why a value-equality `isSet` is forbidden.
  const compassOptInsFor = (compass: SlamAppCompassOptions): CompassOptIn[] => {
    const {
      // Stage 0 (cold-start compass override) ships ON by default; Stage C and the
      // WebXR-consistency gate stay field-gated (default OFF).
      enableCompassColdStartOverride = true,
      enableCompassRotationPrior = false,
      enableCompassWebXRConsistency = false,
      // Field-test opt-ins: default OFF.
      enableCompassExperiment = false,
      enableConsensusSolverComparison = false,
      compassVoteWeight,
      // Not a compass flag, but the same recorded opt-in; library default OFF.
      enableRevisitAlignment = false,
    } = compass;
    const booleanOptInRows: ReadonlyArray<{
      enabled: boolean;
      flag: BooleanCompassFlagField;
      setFlag: (value: boolean) => UnknownAction;
      /**
       * Record the value even when it is `false`, instead of dispatching only on
       * `true`. **Required for any flag whose LIBRARY default is not `false`**, and
       * that is the whole rule: dispatching only on `true` leaves the flag
       * `undefined`, which the library reads as "use `DefaultAlignmentConfig`", so
       * "absent" only means "off" while the library agrees that it is off.
       */
      recordWhenFalse?: boolean;
    }> = [
      {
        enabled: enableCompassColdStartOverride,
        flag: 'coldStartOverrideEnabled',
        setFlag: setColdStartOverrideEnabled,
        // The library default is `true` since gps-plus-slam-js 1.16.0, so an
        // absent action would mean ON and an explicit opt-OUT would be a silent
        // no-op, which is exactly what happened, so a capture the operator had
        // switched the override OFF for ran WITH it, and replay of such a session
        // could not correct that either.
        recordWhenFalse: true,
      },
      {
        enabled: enableCompassRotationPrior,
        flag: 'compassRotationPriorEnabled',
        setFlag: setCompassRotationPriorEnabled,
      },
      {
        enabled: enableCompassWebXRConsistency,
        flag: 'compassWebXRConsistencyEnabled',
        setFlag: setCompassWebXRConsistencyEnabled,
      },
      {
        enabled: enableCompassExperiment,
        flag: 'compassExperimentEnabled',
        setFlag: setCompassExperimentEnabled,
      },
      {
        enabled: enableConsensusSolverComparison,
        flag: 'consensusSolverComparisonEnabled',
        setFlag: setConsensusSolverComparisonEnabled,
      },
      {
        enabled: enableRevisitAlignment,
        flag: 'revisitAlignmentEnabled',
        setFlag: setRevisitAlignmentEnabled,
      },
    ];
    // A row is dispatched when it is enabled OR when it must be recorded even at
    // `false`, and it then dispatches its ACTUAL value, not a hardcoded `true`.
    //
    // Until 2026-07-26 this was `.filter((row) => row.enabled)`, so an explicit
    // opt-OUT dispatched nothing and left the `gpsData` flag `undefined`. The library
    // reads `undefined` as "use `DefaultAlignmentConfig`", which made "absent" and
    // "false" equivalent only while the library default was also `false`. When
    // gps-plus-slam-js 1.16.0 flipped `useCompassColdStartOverride` to `true`,
    // `enableCompassColdStartOverride: false` silently began meaning **ON** for every
    // consumer that opted out, three of them in this repo, and the live recording
    // case is the worst:
    //  - **Recording (worse).** A calibration capture, whose whole point is to record
    //    unmodified compass behaviour, would have run WITH the override active while
    //    the operator had switched it off, and the recording carries no action
    //    saying so either way. That is corrupt data, not a misreading of good data.
    //  - **Replay.** `replay-mode.ts` passes the same `false` to stop a session
    //    captured without the override from replaying with one; that stopped working,
    //    so a correct recording was replayed wrongly.
    //  - **`AnchorStarter`'s `?coldStartOverride=0`**, the documented no-rebuild
    //    opt-out for field testers, also became inert. No recording there
    //    (`NullStorageBackend`), so the effect was confined to the live session.
    // `recordWhenFalse` fixes all three, since the live store dispatches the `false`
    // too, the option reaches the library rather than only suppressing a dispatch.
    // The tests missed it because the assertion was `toBeFalsy()`, which `undefined`
    // satisfies.
    //
    // Why only the cold-start row carries `recordWhenFalse` rather than all five:
    // recording every flag unconditionally would add four no-op actions to EVERY
    // recording (measured: a minimal session went from 1 opt-in action to 5) to fix
    // one flag. The other four are debug/experiment flags whose library default is
    // `false`, so for them "absent ⇒ off" is a stable contract. The rule to apply
    // when that changes is written on the `recordWhenFalse` field above: any flag
    // whose library default stops being `false` needs it.
    // `isSet` asks "has this flag been DECIDED yet?", not "does it equal my
    // option?", and the distinction is the whole replay contract.
    //
    // The listener's predicate is edge-triggered on the `gpsData` OBJECT REFERENCE,
    // and every library reducer mutation produces a fresh one. So an `isSet` of the
    // form `flag === enabled` turns the listener into a value ENFORCER: a replayed
    // `setColdStartOverrideEnabled(true)` re-arms the predicate, the effect sees
    // `true !== false`, and it dispatches `false` straight over the recorded value.
    // A session recorded WITH the override would then replay WITHOUT one, the same
    // defect this whole change exists to fix, merely inverted.
    //
    // `!== undefined` gives the right semantics in one line: the framework supplies
    // the INITIAL value, and anything the action stream (or any later explicit
    // dispatch) decides wins. It also preserves the 2026-06-27 field-bug fix, since
    // a recreated `gpsData` has the flag back at `undefined` and so gets re-applied.
    const isDecided =
      (flag: BooleanCompassFlagField) =>
      (s: LibraryRootState): boolean =>
        s.gpsData?.[flag] !== undefined;
    const compassOptIns: CompassOptIn[] = booleanOptInRows
      .filter((row) => row.enabled || row.recordWhenFalse)
      .map(({ enabled, flag, setFlag }) => ({
        isSet: isDecided(flag),
        apply: (dispatch) => dispatch(setFlag(enabled)),
      }));
    if (compassVoteWeight !== undefined) {
      compassOptIns.push({
        // "decided", not `=== compassVoteWeight`, for the same reason as the rows
        // above. Not an active bug today, `replay-mode.ts` never passes this
        // option, so the opt-in is not registered on a replay store, but a session
        // recorded with the rotation prior active DOES carry `setCompassVoteWeight`
        // in its stream, so the old shape's safety rested entirely on replay never
        // opting in. Making it uniform removes the contingency instead of
        // documenting it.
        isSet: (s) => s.gpsData?.compassVoteWeight !== undefined,
        apply: (dispatch) => dispatch(setCompassVoteWeight(compassVoteWeight)),
      });
    }
    return compassOptIns;
  };
  // Fixed at build, or read when applied (`readCompassOptions`).
  const fixedOptIns = compassOptInsFor(options);
  const readOptIns = readCompassOptions
    ? () => compassOptInsFor(readCompassOptions())
    : () => fixedOptIns;

  // Listener middlewares are prepended (outermost) so their effects dispatch
  // OUTSIDE the trigger's `next()`. The guard below used to make the compass
  // listener conditional, so a consumer requesting no opt-in paid zero per-action
  // overhead; since `recordWhenFalse` the cold-start row is always present, so
  // `compassOptIns` is never empty and the guard is always true. Kept because it
  // is still the correct precondition (a `createSlamAppStoreListenerMiddleware([])`
  // would run a predicate per action to decide nothing), not because it can fire.
  const prependedListeners: SlamAppMiddleware[] = [trackingQualityMiddleware];
  if (readCompassOptions !== undefined || fixedOptIns.length > 0) {
    prependedListeners.push(createSlamAppStoreListenerMiddleware(readOptIns));
  }

  // Created outside configureStore so its `flushPendingWrites` drain hook
  // can be exposed on the returned store (the stop flow awaits it before
  // reading `actions/`).
  const persistenceMiddleware = createPersistenceMiddleware({
    storageBackend,
    onWriteFailure,
    persistWhile,
    continuousActionIndex,
    persistedPrefixes: [
      ...BUILTIN_PERSISTED_PREFIXES,
      ...(persistedExtraPrefixes ?? []),
    ],
  });

  const store = configureStore({
    reducer,
    middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware({
        // Both dev checks deep-walk on every dispatch, and
        // `tracking/poseReceived` dispatches at 60–90 Hz - so the per-frame
        // action (serializable) and the per-frame slice (immutable) are
        // excluded specifically. Everything else stays fully checked in dev
        // builds; RTK strips both checks from production builds entirely, so
        // this is a dev-experience fix, not a prod one. CONSUMER EXEMPTIONS ARE
        // APPENDED, NEVER SUBSTITUTED. Replacing the framework defaults would
        // silently reintroduce the deep walk on the 60-90 Hz pose action these
        // two exclusions remove.
        serializableCheck: enableDevChecks
          ? {
              ignoredActions: [
                'tracking/poseReceived',
                ...(serializableIgnoredActions ?? []),
              ],
              ...(serializableIgnoredPaths === undefined
                ? {}
                : { ignoredPaths: [...serializableIgnoredPaths] }),
            }
          : false,
        immutableCheck: enableDevChecks
          ? { ignoredPaths: ['tracking', ...(immutableIgnoredPaths ?? [])] }
          : false,
      })
        .prepend(...prependedListeners)
        .concat(persistenceMiddleware, ...(extraMiddleware ?? [])),
    devTools: {
      actionSanitizer: sanitizeForDevTools,
      // COMPOSED, NOT REPLACED. The consumer's summariser runs first and its
      // result goes through the framework's own sanitizer, so collapsing a
      // large app slice cannot switch off the redaction of pose and GPS data.
      stateSanitizer: composeStateSanitizer(
        devToolsStateSanitizer,
        sanitizeForDevTools
      ),
    },
  });

  return {
    getState: () => store.getState() as SlamAppCombinedState<ExtraReducers>,
    dispatch: store.dispatch,
    subscribe: (listener: () => void) => store.subscribe(listener),
    writeFrame: (blob: Blob, index: number) =>
      storageBackend.writeFrame(blob, index),
    writeSessionMetadata: (metadata: OpfsSessionMetadata) =>
      storageBackend.writeSessionMetadata(metadata),
    flushPendingActionWrites: () => persistenceMiddleware.flushPendingWrites(),
  };
}
