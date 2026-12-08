/**
 * The RecorderApp's revisit correction for one live AR session: the
 * framework's revisit correction feed runs the library's worker on the
 * session's captures and render poses, records each correction into the
 * store, and the revisit correction registry re-places what `onPlaced` was
 * handed before it: the frame tiles, the cyan GPS markers and the QR debug
 * objects.
 *
 * Off by default (`revisitCorrection.enabled`, read once at Enter AR by the
 * caller). Off, or without a worker, nothing runs: no worker, no frame hook,
 * `onPlaced` is `undefined`, and the capture hooks do nothing.
 *
 * With the AR-space correction's hook (`arSpacePlaced`), the registry calls
 * it after every write it makes to a tile, so a relocalization is applied on
 * top of the revisit placement; a tile the registry does not take (no
 * capture time, refused, session ended) goes to that hook directly. The
 * caller then routes the tiles through this `onPlaced` alone.
 *
 * Depth: of the last `DEPTH_RING_SIZE` depth samples, the one nearest the
 * capture's own time is passed with it, when it lies within
 * `DEPTH_PAIR_WINDOW_MS` and carries its view's projection; the worker uses
 * it to scale what it recognises. Without one the capture still goes,
 * without depth.
 *
 * The feed and the registry attach again at each new recording
 * (`followRecordings`). The
 * feed, the registry and the recent depth samples are imperative per-session
 * state (a worker, three.js objects, a sensor sample), outside the store;
 * the corrections themselves are store actions.
 *
 * Recording notes (`startRecording`, called by the recording's start right
 * after `startSession`, finished at its Stop): each goes into the recording
 * as a `diagnostics/note`.
 * - `revisit-config` once at the start: whether the worker started or why
 *   it is off, and the effective tuning as one JSON string;
 * - `revisit-stats` every 60 s and at Stop: the copy log's stats line as
 *   numbers;
 * - `revisit-switch` once per correction the page receives, written when
 *   the second after it has passed (or at Stop, with `afterWindowMs` the
 *   part it covered): what came of it, the objects re-placed, `applyMs` and
 *   the longest frame in the second before and the second after.
 * The frame times come from the wiring's own XR frame hook, registered only
 * while the feature is on.
 *
 * Sidecar: `wire-revisit-correction.ts.md`.
 */

import type * as THREE from 'three';
import {
  startRevisitCorrectionFeed,
  type RevisitCaptureLike,
  type RevisitCorrectionFeedOptions,
} from 'gps-plus-slam-app-framework/ar/revisit-correction-feed';
import {
  createRevisitCorrectionRegistry,
  type RevisitCorrectionRegistry,
} from 'gps-plus-slam-app-framework/ar/revisit-correction-registry';
import type { RevisitSwitchEvent } from 'gps-plus-slam-app-framework/ar/revisit-correction-feed';
import { registerXrFrameUpdate } from 'gps-plus-slam-app-framework/ar/xr-frame-loop';
import type { DiagnosticNote } from 'gps-plus-slam-app-framework/state';
import type { DepthSample } from 'gps-plus-slam-app-framework/types/ar-types';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import { COMMUNITY_LICENSE_KEY } from 'gps-plus-slam-app-framework/licensing';
import { round1 } from '../recording/perf-sample-window';
import { followRecordings } from '../state/recording-counter';
import type { RecorderStore } from '../state/recorder-store';

const log = createLogger('RevisitCorrection');

/** What the feed takes as its worker (a `Worker` in the app, a fake in tests). */
type RevisitWorkerLike = NonNullable<
  ReturnType<RevisitCorrectionFeedOptions['createWorker']>
>;

/**
 * A depth sample further than this from a capture is not passed with it, ms.
 * Depth is sampled about every 200 ms and images every 2 s, on their own
 * schedules, so the nearest sample is normally within 100 ms; the window
 * leaves room for a slower depth interval. The field test decides whether
 * it should be narrower.
 */
export const DEPTH_PAIR_WINDOW_MS = 500;

/**
 * Depth samples kept for pairing. A capture reaches the wiring after its
 * encode, while depth keeps arriving; eight samples at 200 ms cover 1.6 s
 * of that latency.
 */
const DEPTH_RING_SIZE = 8;

/** The note kinds the wiring writes into a recording. */
const NOTE_CONFIG = 'revisit-config';
const NOTE_STATS = 'revisit-stats';
const NOTE_SWITCH = 'revisit-switch';

/** The window before and after a switch whose longest frame is kept, ms. */
const SWITCH_FRAME_WINDOW_MS = 1_000;

/** A `revisit-stats` note this often while a recording runs, ms. */
const REVISIT_STATS_INTERVAL_MS = 60_000;

/** Frames kept for the window before a switch: 1 s at 120 Hz, with room. */
const FRAME_RING_SIZE = 180;

/** This recording's revisit notes; `finish` at Stop. */
interface RevisitRecordingNotes {
  /**
   * Writes the switches still waiting (with the part of their second after
   * they covered) and the last stats; stops. Idempotent.
   */
  finish(): void;
}

export interface RevisitCorrectionWiring {
  /** Register a frame tile whose raw pose was just written; `undefined` when off. */
  readonly onPlaced:
    ((object: THREE.Object3D, capturedAt?: number) => void) | undefined;
  /** Offer a captured image to the worker. */
  onCapture(image: RevisitCaptureLike): void;
  /** Keep a depth sample for the next captures to pair with. */
  onDepth(sample: DepthSample): void;
  /** The session's log (what the copy entry copies); kept after dispose. */
  readonly logText: () => string;
  /**
   * Start writing this recording's revisit notes through `dispatchNote`;
   * `onSwitchApplied` gets the `applyMs` of each dispatched switch (the
   * perf sample counts them). Null when the feature is off.
   */
  startRecording(
    dispatchNote: (note: DiagnosticNote) => void,
    onSwitchApplied?: (applyMs: number) => void
  ): RevisitRecordingNotes | null;
  /** Session end: stop the worker, freeze the tiles, follow no store. Idempotent. */
  dispose(): void;
}

export interface WireRevisitCorrectionDeps {
  /** The alignment-riding node whose local space is the odometry frame. */
  readonly arWorldGroup: THREE.Object3D;
  /** The live store. */
  readonly store: RecorderStore;
  /** `revisitCorrection.enabled`, read once by the caller. */
  readonly enabled: boolean;
  /** The bundled community key by default. */
  readonly licenseKey?: string;
  /**
   * The AR-space correction's `onPlaced`, when it is wired: called after
   * every write to a tile, with the tile's capture time.
   */
  readonly arSpacePlaced?: (
    object: THREE.Object3D,
    capturedAt?: number
  ) => void;
  /** Makes the module worker ({@link createRevisitWorker} by default); a throw or `null` turns the feature off. */
  readonly createWorker?: () => RevisitWorkerLike | null;
  /** The capture clock's base, epoch ms; `performance.timeOrigin` by default. XR frame times are `timeOriginMs + elapsed * 1000`. */
  readonly timeOriginMs?: number;
  /** The capture clock, epoch ms; `timeOriginMs + performance.now()` by default. */
  readonly now?: () => number;
}

/** The app's revisit correction worker, or null where there are no workers. */
function createRevisitWorker(): RevisitWorkerLike | null {
  if (typeof Worker === 'undefined') return null;
  // The client assigns its own onerror, typed for any event; a Worker's
  // property is typed for an ErrorEvent only, which the client accepts.
  return new Worker(
    new URL('../workers/revisit-correction.worker.ts', import.meta.url),
    { type: 'module' }
  ) as unknown as RevisitWorkerLike;
}

const OFF: RevisitCorrectionWiring = {
  onPlaced: undefined,
  onCapture: () => {},
  onDepth: () => {},
  logText: () => '',
  startRecording: () => null,
  dispose: () => {},
};

/** One XR frame: its time on the capture clock and its interval, ms. */
interface FrameTime {
  readonly t: number;
  readonly intervalMs: number;
}

/** A switch whose second after has not passed yet. */
interface PendingSwitch {
  readonly event: RevisitSwitchEvent;
  readonly objectsReplaced: number | null;
  readonly beforeMaxFrameMs: number | null;
  afterMaxFrameMs: number | null;
  readonly timer: ReturnType<typeof setTimeout>;
}

/** The longest frame of `frames` in `(from, to]`, or null when none. */
function longestFrame(
  frames: readonly FrameTime[],
  from: number,
  to: number
): number | null {
  let max: number | null = null;
  for (const f of frames) {
    if (f.t > from && f.t <= to && (max === null || f.intervalMs > max)) {
      max = f.intervalMs;
    }
  }
  return max;
}

interface RecordingNotesDeps {
  readonly dispatchNote: (note: DiagnosticNote) => void;
  readonly onSwitchApplied: ((applyMs: number) => void) | undefined;
  readonly configDetail: () => DiagnosticNote['detail'];
  readonly statsDetail: () => DiagnosticNote['detail'] | null;
  readonly frames: readonly FrameTime[];
  readonly registry: Pick<RevisitCorrectionRegistry, 'lastApplied'> | null;
  readonly now: () => number;
}

/**
 * One recording's notes. `onSwitch` and `onFrame` are fed by the wiring;
 * `finish` ends them.
 */
function createRecordingNotes(deps: RecordingNotesDeps) {
  let finished = false;
  const pending: PendingSwitch[] = [];
  const write = (kind: string, detail: DiagnosticNote['detail']) => {
    try {
      deps.dispatchNote({ kind, atMs: Date.now(), detail });
    } catch (error) {
      log.warn(`revisit note ${kind} not recorded: ${String(error)}`);
    }
  };
  const writeStats = () => {
    const detail = deps.statsDetail();
    if (detail !== null) write(NOTE_STATS, detail);
  };
  const writeSwitch = (p: PendingSwitch, afterWindowMs: number) => {
    const e = p.event;
    write(NOTE_SWITCH, {
      generation: e.generation,
      segment: e.segment,
      jumpM: e.jumpM,
      tSwitch: e.t,
      outcome: e.outcome,
      reason: e.reason,
      objectsReplaced: p.objectsReplaced,
      applyMs: e.applyMs === null ? null : round1(e.applyMs),
      beforeMaxFrameMs: p.beforeMaxFrameMs,
      afterMaxFrameMs: p.afterMaxFrameMs,
      afterWindowMs,
    });
  };

  write(NOTE_CONFIG, deps.configDetail());
  const statsTimer = setInterval(writeStats, REVISIT_STATS_INTERVAL_MS);

  return {
    onSwitch(event: RevisitSwitchEvent): void {
      if (finished) return;
      const applied = deps.registry?.lastApplied ?? null;
      const objectsReplaced =
        event.outcome !== 'stored'
          ? null
          : applied?.generation === event.generation &&
              applied.segment === event.segment
            ? applied.moved
            : 0;
      const entry: PendingSwitch = {
        event,
        objectsReplaced,
        beforeMaxFrameMs: longestFrame(
          deps.frames,
          event.t - SWITCH_FRAME_WINDOW_MS,
          event.t
        ),
        afterMaxFrameMs: null,
        timer: setTimeout(() => {
          const i = pending.indexOf(entry);
          if (i < 0) return;
          pending.splice(i, 1);
          writeSwitch(entry, SWITCH_FRAME_WINDOW_MS);
        }, SWITCH_FRAME_WINDOW_MS),
      };
      pending.push(entry);
      if (event.applyMs !== null) deps.onSwitchApplied?.(event.applyMs);
    },
    onFrame(frame: FrameTime): void {
      for (const p of pending) {
        const sinceSwitch = frame.t - p.event.t;
        if (sinceSwitch <= 0 || sinceSwitch > SWITCH_FRAME_WINDOW_MS) continue;
        if (
          p.afterMaxFrameMs === null ||
          frame.intervalMs > p.afterMaxFrameMs
        ) {
          p.afterMaxFrameMs = frame.intervalMs;
        }
      }
    },
    finish(): void {
      if (finished) return;
      finished = true;
      clearInterval(statsTimer);
      const t = deps.now();
      for (const p of pending.splice(0)) {
        clearTimeout(p.timer);
        writeSwitch(
          p,
          Math.min(SWITCH_FRAME_WINDOW_MS, Math.max(0, round1(t - p.event.t)))
        );
      }
      writeStats();
    },
  };
}

/**
 * The depth nearest `t` among `samples` as the worker takes it, or null
 * when none lies within the window with its view's projection.
 */
function depthFor(samples: readonly DepthSample[], t: number) {
  let sample: DepthSample | null = null;
  let best = DEPTH_PAIR_WINDOW_MS;
  for (const s of samples) {
    const gap = Math.abs(s.timestamp - t);
    if (s.projectionMatrix !== undefined && gap <= best) {
      sample = s;
      best = gap;
    }
  }
  if (sample?.projectionMatrix === undefined) return null;
  return {
    cameraPosition: sample.cameraPos,
    cameraRotation: sample.cameraRot,
    projection: sample.projectionMatrix,
    points: sample.points,
  };
}

export function wireRevisitCorrection({
  arWorldGroup,
  store,
  enabled,
  licenseKey = COMMUNITY_LICENSE_KEY,
  arSpacePlaced,
  createWorker = createRevisitWorker,
  timeOriginMs = performance.timeOrigin,
  now = () => timeOriginMs + performance.now(),
}: WireRevisitCorrectionDeps): RevisitCorrectionWiring {
  if (!enabled) return OFF;
  /** The running recording's notes, or null outside a recording. */
  let notes: ReturnType<typeof createRecordingNotes> | null = null;
  const feed = startRevisitCorrectionFeed({
    createWorker,
    licenseKey,
    now,
    timeOriginMs,
    onSwitch: (event) => notes?.onSwitch(event),
  });
  if (!feed.isEnabled()) {
    feed.dispose();
    return {
      ...OFF,
      logText: feed.logText,
      startRecording(dispatchNote) {
        // Off: the config note says why; there are no stats and no switches.
        const off = createRecordingNotes({
          dispatchNote,
          onSwitchApplied: undefined,
          configDetail: () => feed.configDetail(),
          statsDetail: () => null,
          frames: [],
          registry: null,
          now,
        });
        return { finish: () => off.finish() };
      },
    };
  }
  const registry = createRevisitCorrectionRegistry({
    group: arWorldGroup,
    ...(arSpacePlaced ? { onPlaced: arSpacePlaced } : {}),
  });
  // Frame times for the windows around a switch, on the capture clock.
  const frames: FrameTime[] = [];
  const unregisterFrames = registerXrFrameUpdate(({ elapsed, dt }) => {
    const frame = {
      t: timeOriginMs + elapsed * 1000,
      intervalMs: round1(dt * 1000),
    };
    frames.push(frame);
    if (frames.length > FRAME_RING_SIZE) frames.shift();
    notes?.onFrame(frame);
  });
  const stopFollowing = followRecordings(store, (recording) => {
    feed.attach(recording);
    registry.attach(recording);
    return () => {};
  });

  const recentDepth: DepthSample[] = [];
  let warned = false;
  let disposed = false;
  return {
    onPlaced(object, capturedAt) {
      if (disposed || capturedAt === undefined) {
        arSpacePlaced?.(object, capturedAt);
        return;
      }
      try {
        // Calls the AR-space hook itself, once.
        registry.register(object, capturedAt);
      } catch (error) {
        // A tile that cannot be re-placed is still drawn where it was put,
        // and still corrected for a relocalization.
        if (!warned) {
          warned = true;
          log.warn(`frame tile not re-placed: ${String(error)}`);
        }
        arSpacePlaced?.(object, capturedAt);
      }
    },
    onCapture(image) {
      if (disposed) return;
      feed.offerCapture(image, {
        depth: depthFor(recentDepth, image.timestamp),
      });
    },
    onDepth(sample) {
      if (disposed) return;
      recentDepth.push(sample);
      if (recentDepth.length > DEPTH_RING_SIZE) recentDepth.shift();
    },
    logText: feed.logText,
    startRecording(dispatchNote, onSwitchApplied) {
      if (disposed) return null;
      notes?.finish();
      const mine = createRecordingNotes({
        dispatchNote,
        onSwitchApplied,
        configDetail: () => feed.configDetail(),
        statsDetail: () => feed.statsDetail(),
        frames,
        registry,
        now,
      });
      notes = mine;
      return {
        finish() {
          mine.finish();
          if (notes === mine) notes = null;
        },
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      notes?.finish();
      notes = null;
      unregisterFrames();
      frames.length = 0;
      stopFollowing();
      feed.dispose();
      registry.dispose();
      recentDepth.length = 0;
    },
  };
}
