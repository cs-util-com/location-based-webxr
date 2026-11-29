/**
 * The RecorderApp's revisit correction for one live AR session: the
 * framework's revisit correction feed runs the library's worker on the
 * session's captures and render poses, records each correction into the
 * store, and the revisit correction registry re-places the frame tiles
 * placed before it.
 *
 * Off by default (`revisitCorrection.enabled`, read once at Enter AR by the
 * caller). Off, or without a worker, nothing runs: no worker, no frame hook,
 * `onPlaced` is `undefined`, and the capture hooks do nothing.
 *
 * Depth: of the last `DEPTH_RING_SIZE` depth samples, the one nearest the
 * capture's own time is passed with it, when it lies within
 * `DEPTH_PAIR_WINDOW_MS` and carries its view's projection; the worker uses
 * it to scale what it recognises. Without one the capture still goes,
 * without depth.
 *
 * The feed and the registry follow the store a new recording swaps in. The
 * feed, the registry and the recent depth samples are imperative per-session
 * state (a worker, three.js objects, a sensor sample), outside the store;
 * the corrections themselves are store actions.
 *
 * Sidecar: `wire-revisit-correction.ts.md`.
 */

import type * as THREE from 'three';
import {
  startRevisitCorrectionFeed,
  type RevisitCaptureLike,
  type RevisitCorrectionFeedOptions,
} from 'gps-plus-slam-app-framework/ar/revisit-correction-feed';
import { createRevisitCorrectionRegistry } from 'gps-plus-slam-app-framework/ar/revisit-correction-registry';
import type { DepthSample } from 'gps-plus-slam-app-framework/types/ar-types';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import { COMMUNITY_LICENSE_KEY } from 'gps-plus-slam-app-framework/licensing';
import type { StoreRef } from '../state/store-ref';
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
export const DEPTH_RING_SIZE = 8;

export interface RevisitCorrectionWiring {
  /** Register a frame tile whose raw pose was just written; `undefined` when off. */
  readonly onPlaced:
    ((object: THREE.Object3D, capturedAt?: number) => void) | undefined;
  /** Offer a captured image to the worker. */
  onCapture(image: RevisitCaptureLike): void;
  /** Keep a depth sample for the next captures to pair with. */
  onDepth(sample: DepthSample): void;
  /** The session's log (what the copy button copies); kept after dispose. */
  readonly logText: () => string;
  /** Session end: stop the worker, freeze the tiles, follow no store. Idempotent. */
  dispose(): void;
}

export interface WireRevisitCorrectionDeps {
  /** The alignment-riding node whose local space is the odometry frame. */
  readonly arWorldGroup: THREE.Object3D;
  /** Follows the store of each new recording. */
  readonly storeRef: StoreRef<RecorderStore>;
  /** `revisitCorrection.enabled`, read once by the caller. */
  readonly enabled: boolean;
  /** The bundled community key by default. */
  readonly licenseKey?: string;
  /** Makes the module worker ({@link createRevisitWorker} by default); a throw or `null` turns the feature off. */
  readonly createWorker?: () => RevisitWorkerLike | null;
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
  dispose: () => {},
};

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
  storeRef,
  enabled,
  licenseKey = COMMUNITY_LICENSE_KEY,
  createWorker = createRevisitWorker,
}: WireRevisitCorrectionDeps): RevisitCorrectionWiring {
  if (!enabled) return OFF;
  const feed = startRevisitCorrectionFeed({ createWorker, licenseKey });
  if (!feed.isEnabled()) {
    feed.dispose();
    return { ...OFF, logText: feed.logText };
  }
  const registry = createRevisitCorrectionRegistry({ group: arWorldGroup });
  const attach = (store: RecorderStore) => {
    feed.attach(store);
    registry.attach(store);
  };
  attach(storeRef.get());
  const unsubscribeSwap = storeRef.subscribe(attach);

  const recentDepth: DepthSample[] = [];
  let warned = false;
  let disposed = false;
  return {
    onPlaced(object, capturedAt) {
      if (disposed || capturedAt === undefined) return;
      try {
        registry.register(object, capturedAt);
      } catch (error) {
        // A tile that cannot be re-placed is still drawn where it was put.
        if (!warned) {
          warned = true;
          log.warn(`frame tile not re-placed: ${String(error)}`);
        }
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
    dispose() {
      if (disposed) return;
      disposed = true;
      unsubscribeSwap();
      feed.dispose();
      registry.dispose();
      recentDepth.length = 0;
    },
  };
}
