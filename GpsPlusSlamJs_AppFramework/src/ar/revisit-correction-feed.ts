/**
 * The revisit correction feed: runs the library's revisit correction client
 * on a worker for one AR session, feeds it the session's captures and every
 * XR frame's raw camera position, starts a new segment whenever the app
 * knows the raw frame moved, and dispatches each correction the worker
 * posts into the store (`revisitCorrectionReceived`, recorded with the
 * session).
 *
 * Off, never synchronous: without a worker (creation threw or returned
 * nothing), with a client that cannot start, or once the client stopped
 * (an init refusal such as a license failure, a worker error), the feed
 * does nothing and says so once in its log. The work never moves onto the
 * main thread.
 *
 * Segment resets the app drives, each at a capture-clock time `t`:
 * - a change of `selectOdometryFrameMoves` (a segmenting action such as a
 *   tracking restart or a relocalization, or a reference-space reset);
 * - a store swap (a new recording);
 * - `dispose` (the session end) only logs: the worker is terminated.
 * Pose jumps the app does not see are the client's own (`addRenderPose`).
 * A correction whose first node lies at or before the last reset the app
 * drove was solved in the old frame and was still in flight: it is dropped,
 * never dispatched.
 *
 * The log is a bounded list of plain lines (one per check record, switch,
 * reset, skip and stop), with a stats line of the client's counters added
 * when it is read: a diagnostic buffer for the copy entry, not app state.
 * Every check record also goes into the attached store as a
 * `diagnostics/note` (kind `revisit-check`), so a recording carries them.
 *
 * Sidecar: `revisit-correction-feed.ts.md`.
 */
import type { UnknownAction } from '@reduxjs/toolkit';
import {
  createRevisitCorrectionClient,
  revisitCorrectionReceived,
  type RevisitCheckRecord,
  type RevisitClientStats,
  type RevisitCorrection,
  type RevisitCorrectionClient,
  type RevisitDepth,
  type RevisitTuning,
  type RevisitWorkerLike,
} from 'gps-plus-slam-js';
import { registerXrFrameUpdate } from './xr-frame-loop';
import { rawCameraPose } from './relocalization-feed';
import {
  selectOdometryFrameMoves,
  type RootWithOdometryFrame,
} from '../state/odometry-frame-slice';
import { recordDiagnostic } from '../state/diagnostics-action';
import {
  selectRevisitCorrection,
  type RootWithRevisitCorrection,
} from './revisit-correction-registry';
import { createLogger } from '../utils/logger';

const log = createLogger('RevisitCorrection');

/**
 * Lines kept in the log by default; the oldest go first. One check line per
 * ingested capture (at most one per 2 s) fills it in about 100 minutes.
 */
const REVISIT_LOG_MAX_LINES = 3000;

/**
 * How often, at most, a render frame asks the client whether it stopped.
 * The client also reports a stop as a check record, which turns the feed
 * off at once; this is the safety net, and asking on every frame would
 * build a stats object 60 times a second for nothing.
 */
const FRAME_STOP_CHECK_INTERVAL_MS = 1000;

/** The `diagnostics/note` kind of a recorded check record. */
const REVISIT_CHECK_NOTE_KIND = 'revisit-check';

/** The store surface the feed uses. */
interface RevisitFeedStore {
  getState(): RootWithOdometryFrame & RootWithRevisitCorrection;
  dispatch(action: UnknownAction): unknown;
  subscribe(listener: () => void): () => void;
}

/** Why a capture was not offered to the client, as counted in the stats line. */
type SkipReason = 'no projection yet' | 'malformed';

/** A capture the feed can offer the worker (the recorder's captured image). */
export interface RevisitCaptureLike {
  /** Capture time, epoch ms on the capture clock. */
  readonly timestamp: number;
  readonly blob: Blob;
  readonly position: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
  };
  readonly rotation: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly w: number;
  };
}

export interface RevisitCorrectionFeedOptions {
  /** Makes the module worker; a throw or `null` turns the feature off. */
  readonly createWorker: () => RevisitWorkerLike | null;
  readonly licenseKey: string;
  readonly tuning?: Partial<RevisitTuning>;
  /** The capture clock, epoch ms; `performance.timeOrigin + performance.now()` by default. */
  readonly now?: () => number;
  readonly maxLogLines?: number;
}

export interface RevisitCorrectionFeed {
  /** False when the feature is off (no worker, a refused start, a stop). */
  isEnabled(): boolean;
  /** Dispatch corrections into `store` and follow its frame moves; a new store starts a new segment. Returns the detach. */
  attach(store: RevisitFeedStore): () => void;
  /**
   * Offer a capture with its view's projection (16 numbers; by default the
   * last one `renderPose` was given) and optional depth; true when posted.
   * False without any projection.
   */
  offerCapture(
    capture: RevisitCaptureLike,
    extra?: {
      readonly projection?: ArrayLike<number>;
      readonly depth?: RevisitDepth | null;
    }
  ): boolean;
  /**
   * One render-frame raw camera position at `t` (capture clock), with the
   * frame's view projection when known (kept for the next capture).
   */
  renderPose(
    t: number,
    position: readonly number[],
    projection?: ArrayLike<number>
  ): void;
  /** The log, one line per event, oldest first, then the stats line. */
  readonly logText: () => string;
  /** The client's counters, or null when the feature never started. */
  stats(): RevisitClientStats | null;
  /** Session end: log it, detach and terminate the worker. Idempotent. */
  dispose(): void;
}

const fmt = (n: number | undefined, digits = 2): string =>
  typeof n === 'number' && Number.isFinite(n) ? n.toFixed(digits) : '?';

function clockOf(t: number): string {
  const d = new Date(t);
  return Number.isFinite(d.getTime()) ? d.toISOString().slice(11, 23) : '?';
}

/** The stage times, lag and counts of a check record, for its log line. */
function measuresOf(r: RevisitCheckRecord): string {
  const lag = r.lagMs === undefined ? '' : `, lag ${fmt(r.lagMs, 0)} ms`;
  return (
    `decode ${fmt(r.decodeMs, 1)} extract ${fmt(r.extractMs, 1)} ` +
    `match ${fmt(r.matchMs, 1)} solve ${fmt(r.solveMs, 1)} ms${lag}, ` +
    `${r.features} features, ${r.eligible} eligible ${r.candidates} compared ` +
    `${r.skipped} skipped, ${r.accepted} accepted`
  );
}

/** The kind of a measured check record as its log line names it. */
function kindLabel(r: RevisitCheckRecord): string {
  if (r.kind !== 'solved') return r.kind;
  const extra =
    r.switch === 'switched'
      ? `, generation ${r.generation ?? '?'}, jump ${fmt(r.jumpM)} m`
      : '';
  return `solved (${r.switch ?? '?'}${extra})`;
}

/** One log line for a check record. */
function describeRecord(r: RevisitCheckRecord): string {
  if (r.kind === 'reset') {
    return `reset by the worker, segment ${r.segment}: ${r.reason ?? 'no reason'}`;
  }
  if (r.kind === 'solved' && r.switch === 'refused') {
    return `refused a switch of ${fmt(r.jumpM)} m: ${r.reason ?? 'no reason'}`;
  }
  // A refusal may be of a capture or of a solve (a node count mismatch).
  if (r.kind === 'refused') {
    return `refused at ${clockOf(r.t)}: ${r.reason ?? 'no reason'}`;
  }
  if (r.kind === 'dropped') {
    return `dropped capture at ${clockOf(r.t)}: ${r.reason ?? 'no reason'}`;
  }
  return `${kindLabel(r)} at ${clockOf(r.t)} seg ${r.segment}: ${measuresOf(r)}`;
}

/** A check record as a flat, JSON-safe diagnostics detail (no undefined). */
function detailOf(
  r: RevisitCheckRecord
): Record<string, number | string | boolean | null> {
  const detail: Record<string, number | string | boolean | null> = {};
  for (const [key, value] of Object.entries(r)) {
    if (typeof value === 'number') {
      detail[key] = Number.isFinite(value) ? value : null;
    } else if (typeof value === 'string' || typeof value === 'boolean') {
      detail[key] = value;
    }
  }
  return detail;
}

/** A copy of a 16-number projection, reusing `previous` when it is equal. */
function projectionCopy(
  next: ArrayLike<number>,
  previous: readonly number[] | null
): readonly number[] {
  if (previous !== null && previous.length === next.length) {
    let same = true;
    for (let i = 0; i < next.length && same; i++)
      same = previous[i] === next[i];
    if (same) return previous;
  }
  return Array.from(next);
}

/** The feed plus what its own XR frame hook needs. */
interface FeedParts {
  readonly feed: RevisitCorrectionFeed;
  /** Whether a render frame is still wanted; cheap enough for every frame. */
  readonly takesFrames: () => boolean;
  readonly note: (text: string) => void;
}

export function createRevisitCorrectionFeed(
  options: RevisitCorrectionFeedOptions
): RevisitCorrectionFeed {
  return createFeed(options).feed;
}

function createFeed(options: RevisitCorrectionFeedOptions): FeedParts {
  const now = options.now ?? (() => performance.timeOrigin + performance.now());
  const maxLines = options.maxLogLines ?? REVISIT_LOG_MAX_LINES;
  if (!Number.isInteger(maxLines) || maxLines < 1) {
    throw new RangeError(
      `createRevisitCorrectionFeed: maxLogLines must be a positive integer, got ${maxLines}`
    );
  }
  const lines: string[] = [];
  const note = (text: string) => {
    lines.push(`${clockOf(now())} ${text}`);
    if (lines.length > maxLines) lines.splice(0, lines.length - maxLines);
  };

  let client: RevisitCorrectionClient | null = null;
  let worker: RevisitWorkerLike | null = null;
  try {
    worker = options.createWorker();
    if (worker === null || worker === undefined) {
      throw new Error('no worker');
    }
    client = createRevisitCorrectionClient(worker, {
      ...options.tuning,
      licenseKey: options.licenseKey,
    });
  } catch (error) {
    worker?.terminate();
    client = null;
    note(`off: the correction worker did not start (${String(error)})`);
    log.warn(`revisit correction off: ${String(error)}`);
  }

  let store: RevisitFeedStore | null = null;
  let unsubscribe: (() => void) | null = null;
  let seenMoves = 0;
  /** The last reset the app drove; corrections up to it are stale. */
  let lastResetT = -Infinity;
  let off = client === null;
  let disposed = false;
  /** A copy of the view projection of the last render frame that had one. */
  let lastProjection: readonly number[] | null = null;
  const skips = new Map<SkipReason, number>();
  let postedWithDepth = 0;
  let postedWithoutDepth = 0;

  /** Counts a skipped capture; the first of each reason is logged. */
  function skip(reason: SkipReason, detail?: string): void {
    const n = (skips.get(reason) ?? 0) + 1;
    skips.set(reason, n);
    if (n > 1) return;
    note(
      `skipped capture (${reason})${detail === undefined ? '' : `: ${detail}`}`
    );
    if (detail !== undefined) log.warn(`revisit capture skipped: ${detail}`);
  }

  function countPosted(withDepth: boolean): void {
    if (withDepth) postedWithDepth++;
    else postedWithoutDepth++;
  }

  /** The stats line `logText` appends, or null when the feature never started. */
  function statsLine(): string | null {
    const st = client?.getStats();
    if (st === undefined) return null;
    const skipped =
      skips.size === 0
        ? 'none'
        : [...skips].map(([reason, n]) => `${reason} ${n}`).join(', ');
    return (
      `stats: posted ${st.posted}, throttled ${st.throttled}, ` +
      `corrections ${st.corrections}, worker resets ${st.resets}, ` +
      `posted with depth ${postedWithDepth}, without depth ${postedWithoutDepth}, ` +
      `skipped: ${skipped}`
    );
  }

  /** Turns the feature off once the client stopped; true when off. */
  function checkStopped(): boolean {
    if (off) return true;
    const stopped = client?.getStats().stopped ?? null;
    if (stopped === null) return false;
    off = true;
    note(`off: the correction worker stopped (${stopped})`);
    log.warn(`revisit correction off: the worker stopped (${stopped})`);
    return true;
  }

  let lastFrameStopCheck = -Infinity;
  /** For render frames: the flags, plus a stop check at most once per
   *  `FRAME_STOP_CHECK_INTERVAL_MS`. */
  function takesFrames(): boolean {
    if (disposed || off || client === null) return false;
    const t = now();
    if (t - lastFrameStopCheck < FRAME_STOP_CHECK_INTERVAL_MS) return true;
    lastFrameStopCheck = t;
    return !checkStopped();
  }

  function reset(reason: string): void {
    if (checkStopped() || client === null) return;
    const t = now();
    lastResetT = Math.max(lastResetT, t);
    client.resetSegment(reason, t);
    note(`reset: ${reason}`);
  }

  function onCorrection(c: RevisitCorrection): void {
    if (checkStopped()) return;
    if (c.nodeTimes[0]! <= lastResetT) {
      note(`dropped correction ${c.generation}: solved before the last reset`);
      return;
    }
    note(
      `switch ${c.generation} (segment ${c.segment}): jump ${fmt(c.jumpM)} m, ` +
        `${c.keptEdges} of ${c.edges} edges kept, ${c.nodeTimes.length} nodes`
    );
    if (store === null) return;
    try {
      store.dispatch(revisitCorrectionReceived(c));
      // The reducer ignores a correction while there is no GPS zero.
      const held = selectRevisitCorrection(store.getState(), c.source);
      if (held?.generation !== c.generation) {
        note(
          held === null && store.getState().gpsData === null
            ? 'not stored: no GPS zero yet'
            : 'not stored: the store kept another correction'
        );
      }
    } catch (error) {
      note(`not stored: ${String(error)}`);
      log.error(`revisit correction not stored: ${String(error)}`);
    }
  }

  /** Records a check record into the attached store; never throws. */
  function recordCheck(r: RevisitCheckRecord): void {
    if (store === null) return;
    try {
      store.dispatch(
        recordDiagnostic({
          kind: REVISIT_CHECK_NOTE_KIND,
          atMs: now(),
          detail: detailOf(r),
        })
      );
    } catch (error) {
      log.error(`revisit check record not recorded: ${String(error)}`);
    }
  }

  if (client !== null) {
    client.onCorrection(onCorrection);
    client.onCheck((r) => {
      if (checkStopped()) return;
      note(describeRecord(r));
      recordCheck(r);
    });
  }

  function detach(): void {
    unsubscribe?.();
    unsubscribe = null;
    store = null;
  }

  const feed: RevisitCorrectionFeed = {
    isEnabled: () => !disposed && !checkStopped(),
    attach(next) {
      const swapped = store !== null;
      detach();
      if (disposed || off) return () => {};
      store = next;
      seenMoves = selectOdometryFrameMoves(next.getState());
      if (swapped) reset('new recording');
      const mine = next.subscribe(() => {
        const moves = selectOdometryFrameMoves(next.getState());
        if (moves === seenMoves) return;
        seenMoves = moves;
        reset('odometry frame moved');
      });
      unsubscribe = mine;
      return () => {
        if (unsubscribe === mine) detach();
      };
    },
    offerCapture(capture, extra = {}) {
      if (disposed || checkStopped() || client === null) return false;
      const projection = extra.projection ?? lastProjection;
      if (projection === null) {
        skip('no projection yet');
        return false;
      }
      const depth = extra.depth ?? null;
      try {
        const { position: p, rotation: q } = capture;
        const posted = client.addFrame({
          t: capture.timestamp,
          image: capture.blob,
          position: [p.x, p.y, p.z],
          rotation: [q.x, q.y, q.z, q.w],
          projection,
          depth,
        });
        if (posted) countPosted(depth !== null);
        return posted;
      } catch (error) {
        // A malformed capture is skipped; the next one may be fine.
        skip('malformed', String(error));
        return false;
      }
    },
    renderPose(t, position, projection) {
      if (!takesFrames() || client === null) return;
      if (!Number.isFinite(t)) return;
      if (projection !== undefined) {
        lastProjection = projectionCopy(projection, lastProjection);
      }
      client.addRenderPose(t, position);
    },
    logText: () => {
      const stats = statsLine();
      return (stats === null ? lines : [...lines, stats]).join('\n');
    },
    stats: () => client?.getStats() ?? null,
    dispose() {
      if (disposed) return;
      disposed = true;
      detach();
      if (client !== null && !off) note('session end');
      client?.dispose();
    },
  };
  return { feed, takesFrames, note };
}

/**
 * {@link createRevisitCorrectionFeed} plus the XR frame hook: every XR
 * frame's raw viewer position and first view's projection go to
 * `renderPose` at `timeOriginMs + elapsed * 1000`, the clock of the
 * captures, so a capture is offered with the projection of its view.
 * `dispose` also unregisters the hook.
 */
export function startRevisitCorrectionFeed(
  options: RevisitCorrectionFeedOptions & {
    /** `performance.timeOrigin`; injectable for tests. */
    readonly timeOriginMs?: number;
  }
): RevisitCorrectionFeed {
  const { feed, takesFrames, note } = createFeed(options);
  if (!feed.isEnabled()) return feed;
  const timeOrigin = options.timeOriginMs ?? performance.timeOrigin;
  // One log line per run of unreadable frames, not one per frame.
  let unreadable = false;
  const unregister = registerXrFrameUpdate(
    ({ frame, referenceSpace, elapsed }) => {
      // A stopped feed reads no pose: the frame would be thrown away.
      if (!takesFrames()) return;
      let pose;
      let projection: ArrayLike<number> | undefined;
      try {
        const viewer = frame.getViewerPose(referenceSpace) ?? null;
        pose = rawCameraPose(viewer);
        projection = viewer?.views[0]?.projectionMatrix;
        unreadable = false;
      } catch (error) {
        // An unreadable frame is skipped; the client judges the gap.
        if (!unreadable) {
          unreadable = true;
          note(
            `frames skipped: the viewer pose is unreadable (${String(error)})`
          );
        }
        return;
      }
      if (pose !== null) {
        feed.renderPose(timeOrigin + elapsed * 1000, pose.position, projection);
      }
    }
  );
  return {
    ...feed,
    dispose() {
      unregister();
      feed.dispose();
    },
  };
}
