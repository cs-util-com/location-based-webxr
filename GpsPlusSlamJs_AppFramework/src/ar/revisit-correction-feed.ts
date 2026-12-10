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
 * `diagnostics/note` (kind `revisit-check`), so a recording carries them,
 * and so does every segment reset the client counts (kind `revisit-reset`),
 * the app's and the client's own, at the moment it counts it.
 *
 * Sidecar: `revisit-correction-feed.ts.md`.
 */
import type { UnknownAction } from '@reduxjs/toolkit';
import {
  createRevisitCorrectionClient,
  REVISIT_TUNING_DEFAULTS,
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
 * posted capture (at most one a second at the library's default ingest
 * interval) fills it in about 50 minutes. Every check line is also a
 * `revisit-check` note in the recording, so a line the cap drops is not lost.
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

/** The `diagnostics/note` kind of a segment reset the client counted. */
const REVISIT_RESET_NOTE_KIND = 'revisit-reset';

/** The store surface the feed uses. */
interface RevisitFeedStore {
  getState(): RootWithOdometryFrame & RootWithRevisitCorrection;
  dispatch(action: UnknownAction): unknown;
  subscribe(listener: () => void): () => void;
}

/** Why a capture was not offered to the client, as counted in the stats line. */
type SkipReason = 'no projection yet' | 'malformed';

/** A flat, JSON-safe `diagnostics/note` detail. */
type NoteDetail = Record<string, number | string | boolean | null>;

/** What came of one correction the page received. */
export interface RevisitSwitchEvent {
  readonly generation: number;
  readonly segment: number;
  readonly jumpM: number;
  /** When the page received it, on the capture clock (epoch ms). */
  readonly t: number;
  /**
   * The correction's own switch time (`RevisitCorrection.tSwitch`, the
   * capture time it was switched in at), before `t`.
   */
  readonly tSwitch: number;
  /**
   * `stored`: the store holds it now; `not-stored`: the store kept another
   * one, has no GPS zero yet, threw, or no recording was attached;
   * `dropped`: solved before the last reset the app drove, never dispatched.
   */
  readonly outcome: 'stored' | 'not-stored' | 'dropped';
  /** Why it was not stored or was dropped; null when stored. */
  readonly reason: string | null;
  /**
   * Its dispatch, with every store listener it ran (the tile re-placement
   * among them), ms on the capture clock; null when it was not dispatched.
   */
  readonly applyMs: number | null;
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
  /** Called once per correction the page receives, after its dispatch. */
  readonly onSwitch?: (event: RevisitSwitchEvent) => void;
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
  /**
   * The numbers of the stats line, flat (`skipped:<reason>` per skip
   * reason), or null when the feature never started.
   */
  statsDetail(): NoteDetail | null;
  /**
   * Whether the worker started, why it is off (null while on), and the
   * effective tuning as one JSON string.
   */
  configDetail(): NoteDetail;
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

/**
 * `worker` as the client sees it, calling `onReset` for every segment reset
 * the client posts. The client counts a reset (`resets` in its stats) and
 * posts it in one step, the app's (`resetSegment`) and its own (a pose jump
 * or gap in `addRenderPose`) alike, so this sees each counted reset, with
 * its reason and time, as it happens.
 */
function observingResets(
  worker: RevisitWorkerLike,
  onReset: (reason: string, t: number) => void
): RevisitWorkerLike {
  return {
    get onmessage() {
      return worker.onmessage;
    },
    set onmessage(handler) {
      worker.onmessage = handler;
    },
    get onerror() {
      return worker.onerror;
    },
    set onerror(handler) {
      worker.onerror = handler;
    },
    postMessage(message, transfer) {
      const m = message as { type?: unknown; reason?: unknown; t?: unknown };
      try {
        if (transfer === undefined) worker.postMessage(message);
        else worker.postMessage(message, transfer);
      } finally {
        // The client counted the reset before posting it: the note follows
        // that count even when the post throws.
        if (m?.type === 'reset') {
          onReset(
            typeof m.reason === 'string' ? m.reason : 'no reason',
            typeof m.t === 'number' ? m.t : Number.NaN
          );
        }
      }
    },
    terminate: () => worker.terminate(),
  };
}

/** The feed plus what its own XR frame hook needs. */
interface FeedParts {
  readonly feed: RevisitCorrectionFeed;
  /** Whether a render frame is still wanted; cheap enough for every frame. */
  readonly takesFrames: () => boolean;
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
  /**
   * One log line. `mirror` also writes it to the app log (and so the
   * session log); the check lines are not mirrored: there is one per
   * capture, and each is already a note in the recording.
   */
  const note = (text: string, mirror?: 'info' | 'warn') => {
    lines.push(`${clockOf(now())} ${text}`);
    if (lines.length > maxLines) lines.splice(0, lines.length - maxLines);
    if (mirror === 'info') log.info(text);
    else if (mirror === 'warn') log.warn(text);
  };
  // One opaque value; a limit of Infinity is kept as the string.
  const tuning = JSON.stringify(
    { ...REVISIT_TUNING_DEFAULTS, ...options.tuning },
    (_key, value: unknown) =>
      typeof value === 'number' && !Number.isFinite(value)
        ? String(value)
        : value
  );
  /** Why the feature is off, or null while it is on. */
  let offReason: string | null = null;
  // Before the client is made: a reset it posts while constructed is then
  // counted (without a note, no store yet), never a throw that turns the
  // feature off.
  let store: RevisitFeedStore | null = null;
  /** The resets the client counted so far (its `resets`). */
  let resetsCounted = 0;

  let client: RevisitCorrectionClient | null = null;
  let worker: RevisitWorkerLike | null = null;
  try {
    worker = options.createWorker();
    if (worker === null || worker === undefined) {
      throw new Error('no worker');
    }
    client = createRevisitCorrectionClient(observingResets(worker, onReset), {
      ...options.tuning,
      licenseKey: options.licenseKey,
    });
  } catch (error) {
    worker?.terminate();
    client = null;
    offReason = `the correction worker did not start (${String(error)})`;
    note(`off: ${offReason}`, 'warn');
  }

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
      `skipped capture (${reason})${detail === undefined ? '' : `: ${detail}`}`,
      'warn'
    );
  }

  function countPosted(withDepth: boolean): void {
    if (withDepth) postedWithDepth++;
    else postedWithoutDepth++;
  }

  /** The stats line's numbers, or null when the feature never started. */
  function statsDetail(): NoteDetail | null {
    const st = client?.getStats();
    if (st === undefined) return null;
    const detail: NoteDetail = {
      ready: st.ready,
      stopped: st.stopped,
      posted: st.posted,
      throttled: st.throttled,
      corrections: st.corrections,
      workerResets: st.resets,
      postedWithDepth,
      postedWithoutDepth,
      skipped: [...skips.values()].reduce((a, b) => a + b, 0),
    };
    for (const [reason, n] of skips) {
      detail[`skipped:${reason.replaceAll(' ', '-')}`] = n;
    }
    return detail;
  }

  /** The stats line `logText` appends, or null when the feature never started. */
  function statsLine(): string | null {
    const st = statsDetail();
    if (st === null) return null;
    const skipped =
      skips.size === 0
        ? 'none'
        : [...skips].map(([reason, n]) => `${reason} ${n}`).join(', ');
    return (
      `stats: posted ${st.posted}, throttled ${st.throttled}, ` +
      `corrections ${st.corrections}, worker resets ${st.workerResets}, ` +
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
    offReason = `the correction worker stopped (${stopped})`;
    note(`off: ${offReason}`, 'warn');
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
    note(`reset: ${reason}`, 'info');
  }

  /** Tells `onSwitch` what came of `c`; never throws. */
  function reportSwitch(
    c: RevisitCorrection,
    t: number,
    outcome: RevisitSwitchEvent['outcome'],
    reason: string | null,
    applyMs: number | null
  ): void {
    if (options.onSwitch === undefined) return;
    try {
      options.onSwitch({
        generation: c.generation,
        segment: c.segment,
        jumpM: c.jumpM,
        t,
        tSwitch: c.tSwitch,
        outcome,
        reason,
        applyMs,
      });
    } catch (error) {
      log.error(`revisit switch not reported: ${String(error)}`);
    }
  }

  /** Dispatches `c`; the reason it was not stored, or null when it was. */
  function dispatchCorrection(
    target: RevisitFeedStore,
    c: RevisitCorrection
  ): string | null {
    try {
      target.dispatch(revisitCorrectionReceived(c));
      // The reducer ignores a correction while there is no GPS zero.
      const held = selectRevisitCorrection(target.getState(), c.source);
      if (held?.generation === c.generation) return null;
      return held === null && target.getState().gpsData === null
        ? 'no GPS zero yet'
        : 'the store kept another correction';
    } catch (error) {
      log.error(`revisit correction not stored: ${String(error)}`);
      return String(error);
    }
  }

  function onCorrection(c: RevisitCorrection): void {
    if (checkStopped()) return;
    const t = now();
    if (c.nodeTimes[0]! <= lastResetT) {
      const reason = 'solved before the last reset';
      note(`dropped correction ${c.generation}: ${reason}`, 'info');
      reportSwitch(c, t, 'dropped', reason, null);
      return;
    }
    note(
      `switch ${c.generation} (segment ${c.segment}): jump ${fmt(c.jumpM)} m, ` +
        `${c.keptEdges} of ${c.edges} edges kept, ${c.nodeTimes.length} nodes`,
      'info'
    );
    if (store === null) {
      reportSwitch(c, t, 'not-stored', 'no recording attached', null);
      return;
    }
    // Only the dispatch and the listeners it runs (the re-placement): the
    // log line above is the feed's own cost, not the correction's.
    const dispatchedAt = now();
    const reason = dispatchCorrection(store, c);
    const applyMs = now() - dispatchedAt;
    if (reason !== null) note(`not stored: ${reason}`, 'warn');
    reportSwitch(
      c,
      t,
      reason === null ? 'stored' : 'not-stored',
      reason,
      applyMs
    );
  }

  /** Records a note into the attached store; never throws. */
  function recordNote(kind: string, detail: NoteDetail): void {
    if (store === null) return;
    try {
      store.dispatch(recordDiagnostic({ kind, atMs: now(), detail }));
    } catch (error) {
      log.error(`revisit note ${kind} not recorded: ${String(error)}`);
    }
  }

  /** Records a check record into the attached store; never throws. */
  function recordCheck(r: RevisitCheckRecord): void {
    recordNote(REVISIT_CHECK_NOTE_KIND, detailOf(r));
  }

  /** One counted reset, as the client posts it to the worker. */
  function onReset(reason: string, t: number): void {
    resetsCounted++;
    recordNote(REVISIT_RESET_NOTE_KIND, {
      t: Number.isFinite(t) ? t : null,
      reason,
      resets: resetsCounted,
    });
  }

  if (client !== null) {
    client.onCorrection(onCorrection);
    client.onCheck((r) => {
      if (checkStopped()) return;
      // A worker reset is a reset line for the session log; the other
      // records are per-capture check lines, kept as notes only.
      note(describeRecord(r), r.kind === 'reset' ? 'info' : undefined);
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
    statsDetail,
    configDetail: () => {
      checkStopped();
      return { started: client !== null, reason: offReason, tuning };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      detach();
      if (client !== null && !off) note('session end', 'info');
      client?.dispose();
    },
  };
  return { feed, takesFrames };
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
  const { feed, takesFrames } = createFeed(options);
  if (!feed.isEnabled()) return feed;
  const timeOrigin = options.timeOriginMs ?? performance.timeOrigin;
  const unregister = registerXrFrameUpdate((ctx) => {
    // A stopped feed takes no pose: the frame would be thrown away.
    if (!takesFrames()) return;
    // The pose the frame loop read once for this frame.
    const viewer = ctx.pose;
    if (viewer === null) return;
    const pose = rawCameraPose(viewer);
    if (pose !== null) {
      feed.renderPose(
        timeOrigin + ctx.elapsed * 1000,
        pose.position,
        viewer.views[0]?.projectionMatrix
      );
    }
  });
  return {
    ...feed,
    dispose() {
      unregister();
      feed.dispose();
    },
  };
}
