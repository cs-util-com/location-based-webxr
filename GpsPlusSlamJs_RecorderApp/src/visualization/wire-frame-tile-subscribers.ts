/**
 * Wire the `FrameTileVisualizer` to the recorder store.
 *
 * Background — F3.4 from
 * [2026-05-26-tracking-quality-regression-and-replay-gaps-user-feedback.md](../../../../gps-plus-slam/GpsPlusSlamJs_Docs/docs/2026-05-26-tracking-quality-regression-and-replay-gaps-user-feedback.md):
 * subscribes to the captured frames in the recorder store; for every
 * newly observed `imageFile`, fetches its blob from the injected
 * `blobSource`, applies a minimum-size threshold to skip broken/empty
 * frames, decodes the blob into a `THREE.Texture` via the injected
 * `decodeTexture`, and hands it to `visualizer.addTile`.
 *
 * Per Step 3 of the 2026-05-27 slice-collapse plan the data source is
 * the framework's memoized `selectFrameTilesInWebXR` selector over
 * `state.gpsData.odometryPath.points`, not the legacy `framesInScene`
 * slice (which is a dead mirror to be removed in Step 5).
 *
 * The recorder records every session in one store and resets it between
 * them; the wirer follows the recording counter (`followRecordings`), so
 * each new recording clears the visualizer and the processed-set. A
 * replay hands the wirer its own store.
 *
 * Texture decoding is injected (not hard-coded) so unit tests can run
 * in jsdom without `createImageBitmap`. Production callers
 * (`main.ts`, `replay-mode.ts`) wire the real
 * `createImageBitmap`-based decoder.
 */

import type * as THREE from 'three';

import { selectFrameTilesInWebXR } from 'gps-plus-slam-app-framework/state';
import type { ArImageCapture } from 'gps-plus-slam-app-framework/core';
import type { RecorderStore } from '../state/recorder-store';
import {
  followRecordings,
  selectRecordingCounter,
} from '../state/recording-counter';

/**
 * Default minimum byte threshold below which a frame blob is treated
 * as broken/empty and skipped. Internal default — F3.5 wirers may
 * override via `minFrameBytes`; F3.6 will calibrate against the
 * field-recording corpus.
 */
const DEFAULT_MIN_FRAME_BYTES = 2000;

/** Shape passed to the visualizer — same fields as `ArImageCapture`. */
export type FrameTile = ArImageCapture;

interface FrameTileVisualizerLike {
  addTile(frame: FrameTile, texture: THREE.Texture): void;
  clear(): void;
}

export interface WireFrameTileSubscribersOptions {
  readonly store: RecorderStore;
  readonly visualizer: FrameTileVisualizerLike;
  readonly blobSource: (imageFile: string) => Promise<Blob | null>;
  readonly decodeTexture: (blob: Blob) => Promise<THREE.Texture | null>;
  /** Defaults to {@link DEFAULT_MIN_FRAME_BYTES}. */
  readonly minFrameBytes?: number;
  readonly onError?: (err: unknown, imageFile: string) => void;
}

/**
 * Attach the wiring. Returns a dispose function that detaches both the
 * store subscription and the recording-counter listener.
 */
export function wireFrameTileSubscribers(
  options: WireFrameTileSubscribersOptions
): () => void {
  const {
    store: liveStore,
    visualizer,
    blobSource,
    decodeTexture,
    minFrameBytes = DEFAULT_MIN_FRAME_BYTES,
    onError,
  } = options;

  let disposed = false;

  const attach = (store: RecorderStore): (() => void) => {
    // A new recording starts empty: a no-op on the initial attachment,
    // and detach, clear, re-attach on every reset of the store.
    visualizer.clear();
    const counter = selectRecordingCounter(store.getState());
    const stale = (): boolean =>
      selectRecordingCounter(store.getState()) !== counter;
    const processed = new Set<string>();
    let lastFrames: readonly FrameTile[] = selectFrameTilesInWebXR(
      store.getState()
    );

    const handleFrame = (frame: FrameTile): void => {
      if (disposed) return;
      if (processed.has(frame.imageFile)) return;
      processed.add(frame.imageFile);

      void (async () => {
        try {
          const blob = await blobSource(frame.imageFile);
          // `stale()` means a new recording started (the store was reset)
          // while the fetch was in flight; skip before paying for a
          // decode we'd only discard.
          if (disposed || stale() || !blob || blob.size < minFrameBytes)
            return;
          const texture = await decodeTexture(blob);
          if (!texture) return;
          // If the subscriber was disposed, or a new recording started
          // (which already triggered `visualizer.clear()`), while
          // decodeTexture was awaiting, the texture never reaches the
          // visualizer (which owns disposal of the textures it holds),
          // so dispose it here to avoid leaking GPU memory and adding a
          // stale tile to the new recording's scene.
          if (disposed || stale()) {
            texture.dispose();
            return;
          }
          visualizer.addTile(frame, texture);
        } catch (err) {
          onError?.(err, frame.imageFile);
        }
      })();
    };

    // Seed with any frames already present at attach time.
    for (const frame of lastFrames) handleFrame(frame);

    return store.subscribe(() => {
      const next = selectFrameTilesInWebXR(store.getState());
      if (next === lastFrames) return;
      // Append-only source: any new entries are at the tail past
      // `lastFrames.length`. Defensive bound in case the source is
      // reset (length shrinks) — we just rebase and skip nothing
      // because `processed` already covers the prior set.
      const startIndex =
        next.length >= lastFrames.length ? lastFrames.length : 0;
      lastFrames = next;
      for (let i = startIndex; i < next.length; i++) {
        const frame = next[i];
        if (frame !== undefined) handleFrame(frame);
      }
    });
  };

  const stopFollowing = followRecordings(liveStore, attach);

  return () => {
    disposed = true;
    stopFollowing();
  };
}
