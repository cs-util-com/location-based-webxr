/**
 * The one line a person scanning for a splat reads over the camera picture,
 * and the end of a scan on a phone without 3D sensing.
 *
 * No DOM and no clock of its own: the caller ticks it and shows the line.
 *
 * @see splat-scan-lines.ts.md
 */
import type { TrackingPhase } from 'gps-plus-slam-app-framework/state/tracking-slice';

export const START_LINE =
  'Move slowly and look at everything from several sides.';
export const HOLD_STILL_LINE = 'Hold still a moment.';
export const SLOWER_LINE = 'A little slower.';
export const NO_DEPTH_LINE =
  'This phone gives no 3D sensing here, so no splat is possible.';

/** Long enough to read the start line twice; then the picture is free. */
const START_LINE_MS = 12_000;
/** Photos are due every 250 ms, so this many seconds without one means the
 *  filters held about eight back. */
const HELD_BACK_MS = 2000;
/** A line shorter than this flickers and cannot be read. */
const MIN_SLOWER_MS = 1000;
/** Tracked time without any depth before a phone counts as having none. Three
 *  times the depth sampler's own threshold: a phone that can sense depth may
 *  give none for its first seconds while it is held still. */
const NO_DEPTH_MS = 15_000;
/** A page that slept must not count its sleep as tracked time. */
const MAX_TICK_MS = 1000;

interface SplatScanLinesDeps {
  readonly phase: () => TrackingPhase;
  /** Depth samples of the running recording so far. */
  readonly depthSamples: () => number;
  /** End the scan; called once at most per scan. */
  readonly endScan: (reason: string) => void;
}

export interface SplatScanLines {
  /** A scan begins; forgets the last one. */
  start(nowMs: number): void;
  /** The line to show now, or null for none. */
  tick(nowMs: number): string | null;
  /** A photo was kept. */
  photoDone(nowMs: number): void;
  /** A photo was lost for another reason than the speed. */
  photoLost(nowMs: number): void;
  /** The depth sampler gave up waiting for depth. */
  depthUnavailable(): void;
}

export function createSplatScanLines(deps: SplatScanLinesDeps): SplatScanLines {
  let startedMs = 0;
  let lastTickMs = 0;
  let trackedMs = 0;
  /** The last photo, or the last moment that explains why none came; null
   *  before the first photo. */
  let photoMs: number | null = null;
  let slowerSinceMs: number | null = null;
  let noDepth = false;
  let ended = false;

  function slower(nowMs: number): boolean {
    if (photoMs !== null && nowMs - photoMs >= HELD_BACK_MS) {
      slowerSinceMs ??= nowMs;
      return true;
    }
    if (slowerSinceMs !== null && nowMs - slowerSinceMs < MIN_SLOWER_MS) {
      return true;
    }
    slowerSinceMs = null;
    return false;
  }

  const photoLost = (nowMs: number): void => {
    if (photoMs !== null) photoMs = nowMs;
  };

  return {
    start(nowMs) {
      startedMs = nowMs;
      lastTickMs = nowMs;
      trackedMs = 0;
      photoMs = null;
      slowerSinceMs = null;
      noDepth = false;
      ended = false;
    },
    tick(nowMs) {
      const phase = deps.phase();
      const passedMs = Math.min(nowMs - lastTickMs, MAX_TICK_MS);
      lastTickMs = nowMs;
      if (phase === 'tracking') trackedMs += passedMs;
      if (ended) return NO_DEPTH_LINE;
      if (noDepth && trackedMs >= NO_DEPTH_MS && deps.depthSamples() === 0) {
        ended = true;
        deps.endScan(NO_DEPTH_LINE);
        return NO_DEPTH_LINE;
      }
      if (phase === 'lost') {
        // No photo comes without tracking, which says nothing about speed.
        photoLost(nowMs);
        slowerSinceMs = null;
        return HOLD_STILL_LINE;
      }
      if (slower(nowMs)) return SLOWER_LINE;
      return nowMs - startedMs < START_LINE_MS ? START_LINE : null;
    },
    photoDone(nowMs) {
      photoMs = nowMs;
    },
    photoLost,
    depthUnavailable() {
      noDepth = true;
    },
  };
}
