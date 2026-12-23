/**
 * The frame-tile stack - a `FrameTileVisualizer` under the alignment-riding
 * parent plus the store feed that decodes each captured frame into a
 * textured plane - built ONCE for the live AR scene (`ar/wire-ar-scene.ts`)
 * and for the replay scene (`replay/replay-mode.ts`).
 *
 * The two sites differ in the blob source (the live capture cache vs the
 * recording ZIP) and in which tiles stay under the cap (`keep`). The cap and
 * the display divisor are the same settings on both sides
 * (`frameTileDisplay`, re-read per replay so an old recording renders at the
 * current setting).
 *
 * See `frame-tile-stack.ts.md`.
 */

import type * as THREE from 'three';
import { decodeFrameTexture } from 'gps-plus-slam-app-framework/visualization/frame-texture-decoder';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import type { RecorderStore } from '../state/recorder-store';
import {
  FrameTileVisualizer,
  type FrameTileVisualizerOptions,
} from './frame-tile-visualizer';
import { wireFrameTileSubscribers } from './wire-frame-tile-subscribers';

const log = createLogger('Recorder');

export interface FrameTileStackDeps {
  /** The alignment-riding parent (NOT the scene root): tile poses are raw WebXR. */
  readonly arWorldGroup: THREE.Group;
  readonly store: RecorderStore;
  /** Where a frame's bytes come from: the live capture cache, or the ZIP. */
  readonly blobSource: (imageFile: string) => Promise<Blob | null>;
  /** `frameTileDisplay.divisor` - the display-texture downscale. */
  readonly divisor: number;
  /**
   * `frameTileDisplay.maxTiles` - most tiles with a picture, 0 = unlimited.
   * Required, so no scene can draw frame tiles without deciding its bound.
   */
  readonly maxTiles: number;
  /**
   * Which tiles stay under the cap. `newest`: a dropped tile is gone (live:
   * one decode per capture, and the capture cache forgets old images).
   * `nearest`: the tiles around the recording's current position, and a
   * dropped one comes back (replay: the ZIP can be read again).
   */
  readonly keep: 'newest' | 'nearest';
  /**
   * The AR-space correction's placement hook (see
   * `ar/wire-ar-space-correction.ts`); omitted when the correction is off.
   */
  readonly onPlaced?: FrameTileVisualizerOptions['onPlaced'];
}

/** Wires the stack; the returned function unsubscribes and disposes it. */
export function wireFrameTileStack({
  arWorldGroup,
  store,
  blobSource,
  divisor,
  maxTiles,
  keep,
  onPlaced,
}: FrameTileStackDeps): () => void {
  const visualizer = new FrameTileVisualizer(arWorldGroup, {
    maxTiles,
    ...(onPlaced === undefined ? {} : { onPlaced }),
  });
  let unsubscribe: () => void;
  try {
    unsubscribe = wireFrameTileSubscribers({
      store,
      visualizer,
      blobSource,
      // Without a cap every tile stays, so there is nothing to choose.
      nearestFirst: keep === 'nearest' && maxTiles > 0,
      decodeTexture: (blob) => decodeFrameTexture(blob, divisor),
      onError: (err, imageFile) => {
        log.warn(`Frame tile decode failed for "${imageFile}"`, err);
      },
    });
  } catch (err) {
    // Both call sites treat a wiring failure as best-effort (log and go on),
    // and the disposer is only returned on success — so without this the
    // already-constructed visualizer and its GPU resources were unreachable
    // (PR #412 review).
    visualizer.dispose();
    throw err;
  }
  return () => {
    unsubscribe();
    visualizer.dispose();
  };
}
