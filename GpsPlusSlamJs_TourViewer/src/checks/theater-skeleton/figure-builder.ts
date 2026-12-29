/**
 * Makes the mesh and the movements of a figure anew when its skeleton
 * changes: a coarse mesh at once while a finger moves a point, a fine one
 * when it is still, and what the figure bears bit by bit between the frames.
 *
 * Sidecar: `figure-builder.ts.md`.
 */

import { groundOf, type Ground } from "../../theater/figure-ground";
import type { Pixels } from "../../theater/figure-picture";
import {
  createFigurePlayer,
  measureLimits,
  type FigureLimits,
  type FigurePlayer,
} from "../../theater/figure-player";
import { createSkin } from "../../theater/figure-skin";
import {
  geometryOf,
  type FigureLook,
  type SkinGeometry,
} from "../../theater/posed-figure";
import type { Skeleton } from "../../theater/skeleton";

/** Rows of the picture that are looked at while a finger moves. */
const COARSE_ROWS = 80;

export interface BuiltFigure {
  readonly geometry: SkinGeometry;
  /** `null` until it is known what the figure bears: it stands still. */
  readonly player: FigurePlayer | null;
}

export interface FigureBuilder {
  /** The next `work` makes it for this. */
  want(skeleton: Skeleton, strength: number, isMoving: boolean): void;
  /** Goes on for about `ms`, or for as long as one mesh takes. Gives what is
   *  new, or `null`. */
  work(ms: number): BuiltFigure | null;
}

export function createFigureBuilder(
  pixels: Pixels,
  look: Pick<FigureLook, "uvOf" | "hasMouths">,
  onLimits: (limits: FigureLimits) => void,
): FigureBuilder {
  const grounds: Record<"coarse" | "fine", Ground> = {
    coarse: groundOf(pixels, COARSE_ROWS),
    fine: groundOf(pixels),
  };
  let wanted: {
    readonly skeleton: Skeleton;
    readonly strength: number;
    readonly isMoving: boolean;
  } | null = null;
  /** What was made last, and from what. */
  let made: {
    readonly skeleton: Skeleton;
    readonly isFine: boolean;
    readonly geometry: SkinGeometry;
  } | null = null;
  let limits: FigureLimits | null = null;
  let measuring: ReturnType<typeof measureLimits> | null = null;
  /** Nothing was made yet of what is wanted. */
  let isNew = false;
  /** On a slow phone the finger is followed first: after a mesh comes a rest
   *  as long as it took. */
  let restsUntil = 0;

  function built(): BuiltFigure | null {
    if (made === null || wanted === null) return null;
    const { geometry, skeleton } = made;
    const { strength } = wanted;
    const { hasMouths } = look;
    return {
      geometry,
      player:
        limits &&
        createFigurePlayer(geometry.skin, skeleton.limbs, {
          ...{ strength, limits, hasMouths },
        }),
    };
  }

  return {
    want(skeleton, strength, isMoving) {
      const isSame =
        wanted?.skeleton === skeleton &&
        wanted.strength === strength &&
        wanted.isMoving === isMoving;
      if (isSame) return;
      wanted = { skeleton, strength, isMoving };
      measuring = null;
      isNew = true;
    },
    work(ms) {
      if (wanted === null) return null;
      const { skeleton, strength, isMoving } = wanted;
      const begin = performance.now();
      if (isNew) {
        if (isMoving && begin < restsUntil) return null;
        isNew = false;
        if (made?.skeleton !== skeleton || made.isFine === isMoving) {
          const ground = isMoving ? grounds.coarse : grounds.fine;
          const skin = createSkin(ground, skeleton);
          const geometry = geometryOf(skin, skeleton.limbs, look);
          made = { skeleton, isFine: !isMoving, geometry };
          const end = performance.now();
          restsUntil = 2 * end - begin;
        }
        // While a finger moves a point it bears about what it bore before.
        if (!isMoving) {
          const { skin } = made.geometry;
          measuring = measureLimits(skin, skeleton.limbs, strength);
        }
        return built();
      }
      if (measuring === null) return null;
      const until = begin + ms;
      do {
        const { done, value } = measuring.next();
        if (!done) continue;
        measuring = null;
        limits = value;
        onLimits(limits);
        return built();
      } while (performance.now() < until);
      return null;
    },
  };
}
