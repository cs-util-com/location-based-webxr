/**
 * Wire the `FrameTileVisualizer` to the recorder store.
 *
 * Subscribes to the captured frames in the recorder store; for every
 * newly observed `imageFile`, fetches its blob from the injected
 * `blobSource`, applies a minimum-size threshold to skip broken/empty
 * frames, decodes the blob into a `THREE.Texture` via the injected
 * `decodeTexture`, and hands it to `visualizer.addTile`.
 *
 * With `nearestFirst` (replay) it only places each new frame and then loads
 * the pictures the visualizer asks for, one at a time, so a tile that was
 * dropped comes back when the recording returns to it.
 *
 * The data source is the framework's memoized `selectFrameTilesInWebXR`
 * selector over `state.gpsData.odometryPath.points`.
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
  placeFrame(frame: FrameTile): void;
  nextToLoad(skip: ReadonlySet<string>): FrameTile | null;
  showTile(imageFile: string, texture: THREE.Texture): void;
}

export interface WireFrameTileSubscribersOptions {
  readonly store: RecorderStore;
  readonly visualizer: FrameTileVisualizerLike;
  readonly blobSource: (imageFile: string) => Promise<Blob | null>;
  readonly decodeTexture: (blob: Blob) => Promise<THREE.Texture | null>;
  /**
   * Keep the pictures nearest the newest frame instead of the newest ones.
   * Needs a `blobSource` that can read every frame again. Default false.
   */
  readonly nearestFirst?: boolean;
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
    nearestFirst = false,
    minFrameBytes = DEFAULT_MIN_FRAME_BYTES,
    onError,
  } = options;

  let disposed = false;

  const attach = (store: RecorderStore): (() => void) => {
    // A new recording starts empty: a no-op on the initial attachment,
    // and detach, clear, re-attach on every reset of the store.
    visualizer.clear();
    const counter = selectRecordingCounter(store.getState());
    /** The scene was left, or a new recording started (a store reset). */
    const tooLate = (): boolean =>
      disposed || selectRecordingCounter(store.getState()) !== counter;
    const processed = new Set<string>();
    let lastFrames: readonly FrameTile[] = selectFrameTilesInWebXR(
      store.getState()
    );

    /**
     * The frame's picture, or null when it has none. It may come too late
     * all the same: hand it on through `deliver` only.
     */
    const loadTexture = async (
      frame: FrameTile
    ): Promise<THREE.Texture | null> => {
      try {
        const blob = await blobSource(frame.imageFile);
        // Skip before paying for a decode we'd only discard.
        if (tooLate() || !blob || blob.size < minFrameBytes) {
          return null;
        }
        return await decodeTexture(blob);
      } catch (err) {
        onError?.(err, frame.imageFile);
        return null;
      }
    };

    /**
     * Hand a texture to the visualizer, which owns it from then on, or free
     * it when it is too late: a stale tile would land in the new recording's
     * scene, or the texture would stay on the graphics card. Checked here
     * and not after the decode, because every `await` in between lets a
     * reset or a teardown run.
     */
    const deliver = (texture: THREE.Texture, show: () => void): void => {
      if (tooLate()) texture.dispose();
      else show();
    };

    /** Frames without a usable picture; they must not take up the cap. */
    const unusable = new Set<string>();
    let loading = false;
    // One picture at a time, chosen anew after each: when the replay runs
    // ahead of the decoder, what it has passed by is never decoded.
    const loadNearest = async (): Promise<void> => {
      if (loading) return;
      loading = true;
      try {
        while (!tooLate()) {
          const frame = visualizer.nextToLoad(unusable);
          if (!frame) return;
          const texture = await loadTexture(frame);
          if (texture) {
            deliver(texture, () =>
              visualizer.showTile(frame.imageFile, texture)
            );
          } else unusable.add(frame.imageFile);
        }
      } finally {
        loading = false;
      }
    };

    const handleFrame = (frame: FrameTile): void => {
      if (disposed) return;
      if (nearestFirst) {
        visualizer.placeFrame(frame);
        loadNearest().catch((err: unknown) => onError?.(err, frame.imageFile));
        return;
      }
      if (processed.has(frame.imageFile)) return;
      processed.add(frame.imageFile);
      loadTexture(frame)
        .then((texture) => {
          if (texture) {
            deliver(texture, () => visualizer.addTile(frame, texture));
          }
        })
        .catch((err: unknown) => onError?.(err, frame.imageFile));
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
