/**
 * The globe's relief around the place, as the trial asks about it: whether
 * the land is there, and whether it may stay coarse. Apart from
 * `world-globe.ts` because that needs a GPU and this needs none.
 *
 * @see world-relief.ts.md
 */
import type { LatLng } from "osm-h3";

import { smoothstep } from "./easing.js";

const DEG = Math.PI / 180;
/** The relief's error target while the land may be coarse. */
export const COARSE_ERROR_PX = 16;

/** A frame that asks for finer tiles still counts the old ones as at rest. */
const RESTING_FRAMES = 5;
/** What waits for the full detail comes in over this long, ms. */
const COMES_IN_MS = 1500;

export interface WorldRelief {
  /** Whether the relief around the place has loaded and is at rest. */
  landIn(): boolean;
  /** A few coarse tiles only, or the full detail the terrain was made with. */
  setCoarse(coarse: boolean): void;
  /**
   * Once a frame: how far what stands on the finished land may show, 0 to 1. It
   * rises when the full detail around the place is first at rest and stays until
   * the scene stands at another place.
   */
  fullShare(nowMs: number): number;
}

export function createWorldRelief(options: {
  readonly terrain: {
    readonly tiles: { errorTarget: number };
    readonly plugin: {
      /** Metres at a place in radians, null without a tile there. */
      sampleCartographicElevation(lat: number, lng: number): number | null;
    };
  };
  readonly relief: { reliefSettled(): boolean };
  /** The place the demo's scene stands at. */
  readonly anchor: () => LatLng;
}): WorldRelief {
  const { terrain, relief, anchor } = options;
  const fullErrorPx = terrain.tiles.errorTarget;
  const landIn = () => {
    const { lat, lng } = anchor();
    return (
      terrain.plugin.sampleCartographicElevation(lat * DEG, lng * DEG) !==
        null && relief.reliefSettled()
    );
  };
  let coarseNow = false;
  let resting = 0;
  let fullSinceMs: number | undefined;
  let fullAt: LatLng | undefined;
  return {
    landIn,
    setCoarse(coarse) {
      coarseNow = coarse;
      resting = 0;
      terrain.tiles.errorTarget = coarse ? COARSE_ERROR_PX : fullErrorPx;
    },
    fullShare(nowMs) {
      const { lat, lng } = anchor();
      if (fullAt?.lat !== lat || fullAt.lng !== lng) {
        fullAt = { lat, lng };
        resting = 0;
        fullSinceMs = undefined;
      }
      if (fullSinceMs === undefined) {
        resting = !coarseNow && landIn() ? resting + 1 : 0;
        if (resting < RESTING_FRAMES) return 0;
        fullSinceMs = nowMs;
      }
      const way = (nowMs - fullSinceMs) / COMES_IN_MS;
      return smoothstep(Math.min(1, Math.max(0, way)));
    },
  };
}
