/**
 * Shared frame-tile placement wrapper for the revisit correction registry.
 *
 * Used by both live AR (`wire-revisit-correction.ts`) and desktop replay
 * (`replay/replay-mode.ts`) so both keep one contract:
 * - Undated tiles (`capturedAt === undefined`), tiles placed after `dispose`,
 *   and tiles rejected by `registry.register` fall back to `arSpacePlaced`
 *   directly (logging at most one warning per wiring).
 * - When `registry.register` succeeds, the registry itself calls
 *   `arSpacePlaced` once, so this wrapper does not call it a second time.
 * - `dispose()` is idempotent and disposes the underlying registry.
 *
 * Sidecar: `revisit-tile-placement.ts.md`.
 */

import type * as THREE from 'three';
import type { RevisitCorrectionRegistry } from 'gps-plus-slam-app-framework/ar/revisit-correction-registry';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';

const log = createLogger('RevisitCorrection');

export type TilePlacedHook = (
  object: THREE.Object3D,
  capturedAt?: number
) => void;

export interface RevisitTilePlacement {
  /** Register a frame tile with the revisit registry (or fall back to `arSpacePlaced`). */
  readonly onPlaced: TilePlacedHook;
  /** Freeze the registry and forward subsequent tiles directly to `arSpacePlaced`. Idempotent. */
  dispose(): void;
}

export function createRevisitTilePlacement(
  registry: Pick<RevisitCorrectionRegistry, 'register' | 'dispose'>,
  arSpacePlaced?: TilePlacedHook
): RevisitTilePlacement {
  let warned = false;
  let disposed = false;

  return {
    onPlaced(object, capturedAt) {
      if (disposed || capturedAt === undefined) {
        arSpacePlaced?.(object, capturedAt);
        return;
      }
      try {
        // The registry calls arSpacePlaced itself once when it accepts the tile.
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
    dispose() {
      if (disposed) return;
      disposed = true;
      registry.dispose();
    },
  };
}
