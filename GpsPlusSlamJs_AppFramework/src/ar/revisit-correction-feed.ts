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
 * The log is a bounded list of plain lines (one per switch, refusal, reset
 * and stop), a diagnostic buffer for the copy button, not app state.
 *
 * Sidecar: `revisit-correction-feed.ts.md`.
 */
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
import { createLogger } from '../utils/logger';

const log = createLogger('RevisitCorrection');

/** Lines kept in the log by default; the oldest go first. */
const REVISIT_LOG_MAX_LINES = 300;

/** The store surface the feed uses. */
interface RevisitFeedStore {
  getState(): RootWithOdometryFrame;
  dispatch(action: ReturnType<typeof revisitCorrectionReceived>): unknown;
  subscribe(listener: () => void): () => void;
}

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
  /** The log, one line per event, oldest first. */
  logText(): string;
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

/** A log line for a check record, or null for the ones the log leaves out. */
function describeRecord(r: RevisitCheckRecord): string | null {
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
  return null;
}

export function createRevisitCorrectionFeed(
  options: RevisitCorrectionFeedOptions
): RevisitCorrectionFeed {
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
  /** The view projection of the last render frame that had one. */
  let lastProjection: ArrayLike<number> | null = null;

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
    } catch (error) {
      log.error(`revisit correction not stored: ${String(error)}`);
    }
  }

  if (client !== null) {
    client.onCorrection(onCorrection);
    client.onCheck((r) => {
      if (checkStopped()) return;
      const line = describeRecord(r);
      if (line !== null) note(line);
    });
  }

  function detach(): void {
    unsubscribe?.();
    unsubscribe = null;
    store = null;
  }

  return {
    isEnabled: () => !checkStopped() && !disposed,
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
      if (projection === null) return false;
      try {
        const { position: p, rotation: q } = capture;
        return client.addFrame({
          t: capture.timestamp,
          image: capture.blob,
          position: [p.x, p.y, p.z],
          rotation: [q.x, q.y, q.z, q.w],
          projection,
          depth: extra.depth ?? null,
        });
      } catch (error) {
        // A malformed capture is skipped; the next one may be fine.
        log.warn(`revisit capture skipped: ${String(error)}`);
        return false;
      }
    },
    renderPose(t, position, projection) {
      if (disposed || checkStopped() || client === null) return;
      if (!Number.isFinite(t)) return;
      if (projection !== undefined) lastProjection = projection;
      client.addRenderPose(t, position);
    },
    logText: () => lines.join('\n'),
    stats: () => client?.getStats() ?? null,
    dispose() {
      if (disposed) return;
      disposed = true;
      detach();
      if (client !== null && !off) note('session end');
      client?.dispose();
    },
  };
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
  const feed = createRevisitCorrectionFeed(options);
  if (!feed.isEnabled()) return feed;
  const timeOrigin = options.timeOriginMs ?? performance.timeOrigin;
  const unregister = registerXrFrameUpdate(
    ({ frame, referenceSpace, elapsed }) => {
      let pose;
      let projection: ArrayLike<number> | undefined;
      try {
        const viewer = frame.getViewerPose(referenceSpace) ?? null;
        pose = rawCameraPose(viewer);
        projection = viewer?.views[0]?.projectionMatrix;
      } catch {
        // An unreadable frame is skipped; the client judges the gap.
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
