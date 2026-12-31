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
  measureOwn,
  measureStep,
  type FigureLimits,
  type FigurePlayer,
  type OwnWalk,
  type StepLimits,
} from "../../theater/figure-player";
import { createSkin } from "../../theater/figure-skin";
import {
  geometryOf,
  type FigureLook,
  type SkinGeometry,
} from "../../theater/posed-figure";
import type { ActId, PoseId } from "../../theater/figure-poses";
import { stepSkeleton } from "../../theater/step-guess";
import { createStepSkin } from "../../theater/step-skin";
import type { Skeleton } from "../../theater/skeleton";
import type { Frame } from "./drawing-place";
import { skeletonIn, type StepDrawing } from "./figure-drawings";

/** Rows of the picture that are looked at while a finger moves. */
const COARSE_ROWS = 80;

export interface BuiltFigure {
  readonly geometry: SkinGeometry;
  /** `null` until it is known what the figure bears: it stands still. */
  readonly player: FigurePlayer | null;
  /** The meshes of the drawings that are bent in place of the first one, as
   *  far as they are made. None while a finger moves a point. */
  readonly own: ReadonlyMap<PoseId, SkinGeometry>;
}

/** A drawing in the stance of the first one. */
export interface BentDrawing {
  readonly id: ActId;
  readonly pixels: Pixels;
  readonly look: Pick<FigureLook, "uvOf">;
  readonly frame: Frame;
}

/** What the walk of a figure has of its own, and the drawing of its step. */
interface Walks extends OwnWalk {
  readonly step?: Pick<StepDrawing, "seen" | "frame"> & {
    readonly look: Pick<FigureLook, "uvOf">;
  };
}

export interface FigureBuilder {
  /** The next `work` makes it for this. */
  want(skeleton: Skeleton, strength: number, isMoving: boolean): void;
  /** Goes on for about `ms`, or for as long as one mesh takes. Gives what is
   *  new, or `null`. */
  work(ms: number): BuiltFigure | null;
  /** From now on it walks by that chance; measured anew if it is another. */
  walkAs(seed: number): void;
  /** All that was wanted is made and measured. */
  readonly isDone: () => boolean;
}

/** The drawing of a step as it was `measured` last, until it is measured for
 *  another strength: it steps no wilder than what it is known to bear. */
function atStrength(step: StepLimits, strength: number): StepLimits {
  const { walker, follow } = step;
  const least = Math.min(1, walker.strength / strength);
  return {
    ...step,
    walker: { ...walker, strength },
    follow: { head: follow.head * least, rest: follow.rest * least },
  };
}

export function createFigureBuilder(
  pixels: Pixels,
  look: Pick<FigureLook, "uvOf" | "hasMouths">,
  onLimits: (limits: FigureLimits) => void,
  bent: readonly BentDrawing[] = [],
  { step, ...given }: Walks = { seed: 1 },
): FigureBuilder {
  let walk: OwnWalk = given;
  const bentGrounds = bent.map((one) => groundOf(one.pixels));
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
  let measuring: Generator<undefined, FigureLimits> | null = null;
  /** The step comes before the bent ones. */
  let stepping: Generator<undefined, StepLimits> | null = null;
  /** As it was measured: scaled from what was scaled already, it would step
   *  shorter each time that the slider goes there and back. */
  let stepped: StepLimits | null = null;
  const own = new Map<PoseId, SkinGeometry>();
  /** The next of the bent ones, once the first drawing is measured. */
  let next = 0;
  /** Its mesh, while it is measured. */
  let making: SkinGeometry | null = null;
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
      own: new Map(own),
      player:
        limits &&
        createFigurePlayer(geometry.skin, skeleton.limbs, {
          ...{ strength, limits, hasMouths },
          ...(stepped && { step: atStrength(stepped, strength) }),
        }),
    };
  }

  /** Begins with the next of the bent ones. */
  function beginNext(skeleton: Skeleton, strength: number): void {
    const one = bent[next]!;
    const skin = createSkin(
      bentGrounds[next]!,
      skeletonIn(skeleton, one.frame),
    );
    making = geometryOf(skin, skeleton.limbs, one.look);
    measuring = measureOwn(skin, strength, limits!, one.id);
  }
  function* measureWalk(skeleton: Skeleton, strength: number) {
    const { seen, frame, look: stepLook } = step!;
    const { skeleton: bones, feet } = stepSkeleton(seen, skeleton, frame);
    const skin = createStepSkin(seen.ground, bones);
    const geometry = geometryOf(skin, bones.limbs, stepLook);
    yield;
    const found = yield* measureStep(
      ...([skin, feet, skeleton.limbs, strength, limits!] as const),
    );
    own.set("walking", geometry);
    return found;
  }
  function measured(value: FigureLimits): void {
    limits = value;
    measuring = null;
    if (making === null) {
      next = 0;
      if (step) stepping = measureWalk(wanted!.skeleton, wanted!.strength);
      onLimits(value);
      return;
    }
    own.set(bent[next]!.id, making);
    making = null;
    next++;
  }

  /** Nothing that is under way counts any more. */
  function beginAnew(): void {
    measuring = making = stepping = null;
    next = bent.length;
    isNew = true;
  }

  return {
    want(skeleton, strength, isMoving) {
      const isSame =
        wanted?.skeleton === skeleton &&
        wanted.strength === strength &&
        wanted.isMoving === isMoving;
      if (isSame) return;
      wanted = { skeleton, strength, isMoving };
      beginAnew();
    },
    walkAs(seed) {
      if (seed === walk.seed) return;
      walk = { ...walk, seed };
      beginAnew();
    },
    work(ms) {
      if (wanted === null) return null;
      const { skeleton, strength, isMoving } = wanted;
      const begin = performance.now();
      if (isNew) {
        if (isMoving && begin < restsUntil) return null;
        isNew = false;
        const walking = own.get("walking");
        own.clear();
        if (walking && stepped && made?.skeleton === skeleton) {
          own.set("walking", walking);
        } else stepped = null;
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
          measuring = measureLimits(skin, skeleton.limbs, strength, walk);
        }
        return built();
      }
      const until = begin + ms;
      if (stepping !== null) {
        do {
          const { done, value } = stepping.next();
          if (!done) continue;
          stepping = null;
          stepped = value;
          return built();
        } while (performance.now() < until);
        return null;
      }
      if (measuring === null) {
        if (next >= bent.length) return null;
        beginNext(skeleton, strength);
        return null;
      }
      do {
        const { done, value } = measuring.next();
        if (!done) continue;
        measured(value);
        return built();
      } while (performance.now() < until);
      return null;
    },
    isDone: () =>
      wanted !== null &&
      !isNew &&
      stepping === null &&
      measuring === null &&
      next >= bent.length,
  };
}
