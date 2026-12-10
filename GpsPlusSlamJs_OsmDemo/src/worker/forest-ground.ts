/**
 * The heights the worker's forest tiles stand on, with the stamp the forest
 * cache re-heights by.
 *
 * WHY THE STAMP IS THE HELD GRID'S IDENTITY. The trees read the sampled
 * grid the worker holds (`terrain`), which is replaced wholesale and never
 * changed in place. The terrain stamp the mesh key reads moves earlier, when
 * the DEM cache improves, before the grid is sampled again; a tile built in
 * that gap would be cached under the new stamp on the old heights and never
 * re-heighted. Keyed on the grid (and its frame origin), the stamp moves
 * exactly when the heights the trees read change.
 *
 * @see forest-ground.ts.md
 */

import { enuFrameAt, type EnuFrame, type LatLng } from "osm-h3";

export interface ForestGroundOptions<T> {
  /** The grid the worker holds now and the frame origin it was sampled in. */
  readonly held: () => {
    readonly terrain: T | undefined;
    readonly origin: LatLng | undefined;
  };
  /** The sampler of a held grid (the worker's identity-keyed cache). */
  readonly fieldOf: (
    terrain: T | undefined,
  ) => { heightAt(point: { x: number; y: number }): number } | undefined;
}

/** The heights as of now: `ForestWorld.heights`. */
export type ForestGround = () => {
  readonly stamp: number;
  readonly heightAt: (lat: number, lng: number) => number;
};

export function createForestGround<T>(
  options: ForestGroundOptions<T>,
): ForestGround {
  let stamp = 0;
  let seen: { terrain: T | undefined; origin: LatLng | undefined } | undefined;
  let frame: EnuFrame | undefined;
  return () => {
    const { terrain, origin } = options.held();
    if (
      seen === undefined ||
      seen.terrain !== terrain ||
      seen.origin !== origin
    ) {
      seen = { terrain, origin };
      stamp += 1;
      frame = origin === undefined ? undefined : enuFrameAt(origin);
    }
    // Read now, so the sampler stays the one of this stamp.
    const field = options.fieldOf(terrain);
    const at = frame;
    return {
      stamp,
      heightAt: (lat, lng) =>
        field === undefined || at === undefined
          ? 0
          : field.heightAt(at.toEnu({ lat, lng })),
    };
  };
}
