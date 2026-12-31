/**
 * A figure of the small play that is bent by its skeleton: made and measured
 * bit by bit, then at one moment of the play after the other.
 *
 * Sidecar: `acted-figure.ts.md`.
 */

import { Group, type Vector3 } from "three";
import {
  actedMoment,
  hasStep,
  measureActing,
  sideSeen,
  type SeenSide,
} from "../../theater/figure-acting";
import { groundOf } from "../../theater/figure-ground";
import { mirror, type Pixels } from "../../theater/figure-picture";
import type { PlacedFigure } from "../../theater/figure-place";
import { measureLimits, measureStep } from "../../theater/figure-player";
import { POSES } from "../../theater/figure-poses";
import { createSkin } from "../../theater/figure-skin";
import { createHeadBodyMap } from "../../theater/head-body-map";
import { withGuessedHeld } from "../../theater/held-guess";
import { seedOf } from "../../theater/figure-gait";
import { pixelsOf, type Performer } from "../../theater/library-sheet";
import {
  createFigureLook,
  createPosedFigure,
  geometryOf,
  type FigureLook,
  type SkinGeometry,
} from "../../theater/posed-figure";
import type { Skeleton } from "../../theater/skeleton";
import { guessSkeleton } from "../../theater/skeleton-guess";
import { stepSkeleton } from "../../theater/step-guess";
import { createStepSkin } from "../../theater/step-skin";
import type { Mouth } from "../../theater/voice-loudness";
import { walkedWay, type WayPlace } from "../../theater/walked-way";
import type { StepDrawing } from "../theater-skeleton/figure-drawings";

/** What a skeleton and its drawings are made from. */
export interface ActedSheet extends Pick<Performer, "sheet" | "sure"> {
  /** What its walk has by chance comes from this. */
  readonly key: string;
  /** The one that a person chose; guessed without it. */
  readonly kept: Skeleton | null;
  readonly step?: StepDrawing;
}

/** The way it goes in one play. */
export interface ActedWay {
  readonly placeAt: (t: number) => WayPlace;
  readonly lengthS: number;
  /** How tall it is on the stage. */
  readonly sizeM: number;
}

export interface ActedFigure {
  /** Its picture, without a shadow. */
  readonly object: Group;
  /** As `placed` at the second `playS` of the play, `dt` after the last one. */
  update(
    placed: PlacedFigure,
    dt: number,
    mouth: Mouth,
    viewer: Vector3,
    playS: number,
  ): void;
  /** The next `update` is another moment. */
  jump(): void;
}

const SIDES = ["R", "L"] as const;
const WALKING = POSES.filter(({ id }) => id === "walking");
/** As a figure of the maker's page is moved. */
const STRENGTH = 1;
/** The resting drawing with all that its back covers: the mesh of the first is
 *  seen from behind as well. */
function coverOf({ pictures: { idle, back } }: Performer["sheet"]): Pixels {
  const all = pixelsOf(idle);
  if (back === undefined) return all;
  const behind = pixelsOf(back);
  mirror(behind);
  for (let i = 3; i < all.data.length; i += 4) {
    all.data[i] = Math.max(all.data[i]!, behind.data[i]!);
  }
  return all;
}

const LOUD: Readonly<Record<Mouth, number>> = {
  ...{ idle: 0, "talk-a": 0.5, "talk-b": 1 },
};

/** The picture of a figure alone: the stage has a shadow for it already. */
function pictureOf(look: FigureLook, geometry: SkinGeometry) {
  const figure = createPosedFigure(look);
  figure.wear(geometry);
  return { figure, picture: figure.object.getObjectByName("picture")! };
}

/** Makes one, a little at a time: it takes a second or more. */
export function* makeActedFigure(
  { sheet, sure, key, kept, step }: ActedSheet,
  size: Performer["size"],
  { placeAt, lengthS, sizeM }: ActedWay,
): Generator<undefined, ActedFigure> {
  const pixels = pixelsOf(sheet.pictures.idle);
  const look = createFigureLook(sheet);
  yield;
  const guess = guessSkeleton(pixels, sheet.layout, sure);
  yield;
  const ground = groundOf(pixels);
  const skeleton = kept ? withGuessedHeld(ground, kept) : guess;
  const { limbs } = skeleton;
  const skin = createSkin(groundOf(coverOf(sheet)), skeleton);
  yield;
  const walk = {
    seed: seedOf(key),
    unsure: SIDES.filter((side) => !guess.limbs[`arm${side}`].swings),
  };
  const bears = yield* measureLimits(skin, limbs, STRENGTH, walk, WALKING);
  const object = new Group();
  const front = pictureOf(look, geometryOf(skin, limbs, look));
  object.add(front.picture);

  function* stepOf({ seen, picture, frame }: StepDrawing) {
    const bones = stepSkeleton(seen, skeleton, frame);
    const own = createStepSkin(seen.ground, bones.skeleton);
    const stepLook = createFigureLook({
      ...{ pictures: { idle: picture }, layout: sheet.layout },
    });
    const drawn = pictureOf(
      stepLook,
      geometryOf(own, bones.skeleton.limbs, stepLook),
    );
    yield;
    const limits = yield* measureStep(own, bones.feet, limbs, STRENGTH, bears);
    object.add(drawn.picture);
    return { ...drawn, limits, high: frame.high };
  }
  const aside = step && (yield* stepOf(step));
  const limits = yield* measureActing(skin, limbs, bears, aside?.limits);
  const stepsAt = walkedWay(placeAt, lengthS, {
    ...{ sizeM, halfStep: limits.halfStep },
  });

  let map = createHeadBodyMap(size);
  let side: SeenSide | null = null;
  return {
    object,
    update(placed, dt, mouth, viewer, playS) {
      const [x, , z] = placed.feet;
      const now = map(placed.head, dt);
      const toViewer = Math.atan2(viewer.x - x, viewer.z - z);
      const part = (metres: number): number => metres / size.sizeM;
      const steps = stepsAt(playS);
      const head = {
        // The phone looks along -z, half a turn from where the figure does.
        turn: now.bodyYaw - Math.PI - toViewer,
        ...{ neck: now.neckYaw, nod: now.headPitch, roll: now.headRoll },
        ...{ bodyNod: now.bodyPitch, bodyRoll: now.bodyRoll },
        ...{ rise: part(now.bob), hop: part(now.lift) },
        lag: part(now.headLag),
      };
      side = sideSeen(side, head.turn, hasStep(limits, steps));
      const { moment, isStep, isMirrored } = actedMoment(
        ...([limits, head, steps, side] as const),
      );
      const seen = isStep ? aside! : front;
      seen.figure.update(moment, LOUD[mouth]);
      const high = isStep ? aside!.high : 1;
      seen.picture.scale.set(isMirrored ? -high : high, high, high);
      front.picture.visible = !isStep;
      if (aside) aside.picture.visible = isStep;
      object.position.set(...placed.feet);
      object.rotation.y = toViewer;
      object.scale.setScalar(size.sizeM * (placed.size ?? 1));
    },
    jump() {
      map = createHeadBodyMap(size);
      side = null;
    },
  };
}
