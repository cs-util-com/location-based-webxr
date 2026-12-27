/**
 * What a hand on a figure makes of a pin, and which pins an actor has in the
 * scene's own time.
 *
 * Sidecar: `pin-edit.ts.md`.
 */

import {
  actedAfter,
  keptTakes,
  SAME_MOMENT_S,
  type ActorBase,
  type NewTake,
  type Pin,
  type SceneStep,
  type TheaterScene,
} from "../theater-document";
import { leftSecond, sceneSecond } from "./clip-time";
import type { PlacedFigure } from "./figure-place";
import type { Standing } from "./pins";

/** A pin without its moment. */
export type PinValues = Standing["pin"];

/** The furthest a head is tilted by hand, radians. */
export const TILT_MOST = 0.65;
/** A figure grows and shrinks by so many times at most. */
export const SIZE_MOST = 3;

/** With its feet at `feet`. */
export const movedTo = (
  { pin, around }: Standing,
  feet: PlacedFigure["feet"],
): PinValues => ({
  ...pin,
  shift: [feet[0] - around[0], feet[1] - around[1], feet[2] - around[2]],
});

/** Turned on by `turn`, radians to the left. Who is turned by hand looks at
 *  nobody any more, and goes on from where the look had brought it. */
export const turnedBy = (
  { pin, turn: seen }: Standing,
  turn: number,
): PinValues => ({ ...pin, turn: seen + turn, lookAt: null });

/** Grown by `times`. */
export const sized = ({ pin }: Standing, times: number): PinValues => ({
  ...pin,
  size: Math.min(SIZE_MOST, Math.max(1 / SIZE_MOST, pin.size * times)),
});

/** With its head tilted that far in all, radians. */
export function tilted(
  { pin }: Standing,
  nod: number,
  roll: number,
): PinValues {
  const far = Math.hypot(nod, roll);
  const k = far > TILT_MOST ? TILT_MOST / far : 1;
  return { ...pin, nod: nod * k, roll: roll * k };
}

/** Looking at `actorId`; with `null` it stays as that had turned it. */
export const lookingAt = (
  standing: Standing,
  actorId: string | null,
): PinValues =>
  actorId === null
    ? turnedBy(standing, 0)
    : { ...standing.pin, lookAt: actorId };

/** Closer than this two pins look the same: metres, radians and shares of the
 *  size. */
const SAME = 0.001;

/** Whether nobody sees that `a` became `b`. */
export const looksLike = (a: PinValues, b: PinValues): boolean =>
  a.lookAt === b.lookAt &&
  a.shift.every((v, axis) => Math.abs(v - b.shift[axis]!) < SAME) &&
  [a.turn - b.turn, a.nod - b.nod, a.roll - b.roll, a.size / b.size - 1].every(
    (off) => Math.abs(off) < SAME,
  );

/** A pin as it is found in the scene. */
export interface PinSpot {
  /** The take it was set in. */
  readonly takeId: string;
  /** The take it is seen on: another one for a base whose take is gone. */
  readonly on: string;
  readonly atS: number;
  /** Its moment in the scene. */
  readonly sceneS: number;
  /** Counted from 1 within its actor, in the order of time. */
  readonly n: number;
  readonly pin: Pin;
}

/** Whether the take it was set in is gone. Whoever changes the figure there
 *  makes another pin. */
export const isStray = ({ takeId, on }: PinSpot): boolean => takeId !== on;

const takesOf = (scene: TheaterScene, actorId: string): NewTake[] =>
  keptTakes(scene)
    .filter((take) => take.actorId === actorId)
    .sort((a, b) => a.startS - b.startS);

/** Whether `take` stands at its start as `base` says, which was set in
 *  another one. */
function isMovedBy(scene: TheaterScene, base: ActorBase, take: NewTake) {
  const { pins = [], asActed, fromS = 0 } = take;
  const older = actedAfter(scene, take);
  if (older === undefined) return pins.length === 0 && asActed !== true;
  if (pins.some(({ atS }) => atS <= fromS)) return false;
  const cutS = leftSecond(older, take);
  const isBase = base.takeId === older.takeId;
  const own = [...(older.pins ?? []), ...(isBase ? [base] : [])].sort(
    (a, b) => a.atS - b.atS,
  );
  const holds = own.filter(({ atS }) => atS <= cutS).at(-1);
  if (holds !== undefined) return holds === base;
  // Before its first pin a take stands as that says, or as it goes on.
  const isFirst = actedAfter(scene, older) === undefined;
  if (isFirst && own.length > 0) return own[0] === base;
  return isMovedBy(scene, base, older);
}

/** The first of `takes` that is moved by a base whose own take is not among
 *  them. */
const strayOn = (
  scene: TheaterScene,
  takes: readonly NewTake[],
  base: ActorBase | undefined,
): NewTake | undefined =>
  base === undefined || takes.some((take) => take.takeId === base.takeId)
    ? undefined
    : takes.find((take) => isMovedBy(scene, base, take));

/** The pins of an actor that can be reached: one that lies where a later
 *  take plays already cannot. A base whose take is gone is reached at the
 *  start of the first take that it moves. */
export function pinsOf(scene: TheaterScene, actorId: string): PinSpot[] {
  const base = scene.actors.find((actor) => actor.actorId === actorId)?.base;
  const takes = takesOf(scene, actorId);
  const stray = strayOn(scene, takes, base);
  return takes
    .flatMap((take, i): Omit<PinSpot, "n">[] => {
      const { takeId, startS, pins = [] } = take;
      const own = base?.takeId === takeId ? [...pins, base] : pins;
      const untilS = takes[i + 1]?.startS ?? Infinity;
      const spots = own
        .map((pin) => ({
          ...{ takeId, on: takeId, pin, atS: pin.atS },
          sceneS: sceneSecond(take, pin.atS),
        }))
        .filter(({ sceneS }) => sceneS < untilS);
      if (stray?.takeId !== takeId) return spots;
      const { takeId: of, atS } = base!;
      return [
        { takeId: of, on: takeId, pin: base!, atS, sceneS: startS },
        ...spots,
      ];
    })
    .sort((a, b) => a.sceneS - b.sceneS)
    .map((spot, i) => ({ ...spot, n: i + 1 }));
}

/** The pin of an actor within `reachS` of a second of the scene, the nearest
 *  one; `null` without any. */
export function pinAt(
  scene: TheaterScene,
  actorId: string,
  sceneS: number,
  reachS: number = SAME_MOMENT_S,
): PinSpot | null {
  const farS = (spot: PinSpot): number => Math.abs(spot.sceneS - sceneS);
  const near = pinsOf(scene, actorId).filter((spot) => farS(spot) < reachS);
  return near.sort((a, b) => farS(a) - farS(b))[0] ?? null;
}

/** The second of the scene that a step changed a pin at; `null` for any other
 *  step, and where its take is not in the scene. */
export function momentOf(
  scene: TheaterScene,
  { pinned, actorId }: SceneStep,
): number | null {
  if (pinned === undefined) return null;
  let takeId: string | undefined;
  let changed: Pin | undefined;
  if (pinned.takeId === null) {
    const base = pinned.to ?? pinned.from ?? undefined;
    const stray = strayOn(scene, takesOf(scene, actorId), base);
    if (stray !== undefined) return stray.startS;
    changed = base;
    takeId = base?.takeId;
  } else {
    const { from, to } = pinned;
    const isIn = (pins: readonly Pin[], pin: Pin): boolean =>
      pins.some((one) => JSON.stringify(one) === JSON.stringify(pin));
    changed =
      to.find((pin) => !isIn(from, pin)) ?? from.find((pin) => !isIn(to, pin));
    ({ takeId } = pinned);
  }
  const take = keptTakes(scene).find((one) => one.takeId === takeId);
  if (changed === undefined || take === undefined) return null;
  return sceneSecond(take, changed.atS);
}

/** A tilt this near to upright is upright, part of the way to the furthest. */
const UPRIGHT = 0.12;

/** The knob of the pad, -1 to 1 to the right and downwards. The head's top
 *  goes where the knob goes on the picture: seen from behind, a roll goes the
 *  other way. */
export interface Knob {
  readonly x: number;
  readonly y: number;
}

/** `isFacing`: the figure's face is seen. */
export const knobOf = (
  { nod, roll }: Pick<PinValues, "nod" | "roll">,
  isFacing: boolean,
): Knob => ({
  x: ((isFacing ? 1 : -1) * roll) / TILT_MOST,
  // Not -0.
  y: 0 - nod / TILT_MOST,
});

export function tiltOf(
  { x, y }: Knob,
  isFacing: boolean,
): { readonly nod: number; readonly roll: number } {
  if (Math.hypot(x, y) < UPRIGHT) return { nod: 0, roll: 0 };
  return { nod: -y * TILT_MOST, roll: (isFacing ? x : -x) * TILT_MOST };
}
