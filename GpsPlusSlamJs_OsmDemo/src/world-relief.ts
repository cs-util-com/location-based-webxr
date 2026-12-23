/**
 * The globe's relief around the place, as the trial asks about it: whether
 * the land is there, and whether it may stay coarse. Apart from
 * `world-globe.ts` because that needs a GPU and this needs none.
 *
 * @see world-relief.ts.md
 */
import type { LatLng } from "osm-h3";

const DEG = Math.PI / 180;
/** The relief's error target while the land may be coarse. */
export const COARSE_ERROR_PX = 16;

export interface WorldRelief {
  /** Whether the relief around the place has loaded and is at rest. */
  landIn(): boolean;
  /** A few coarse tiles only, or the full detail the terrain was made with. */
  setCoarse(coarse: boolean): void;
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
  return {
    landIn() {
      const { lat, lng } = anchor();
      return (
        terrain.plugin.sampleCartographicElevation(lat * DEG, lng * DEG) !==
          null && relief.reliefSettled()
      );
    },
    setCoarse(coarse) {
      terrain.tiles.errorTarget = coarse ? COARSE_ERROR_PX : fullErrorPx;
    },
  };
}
