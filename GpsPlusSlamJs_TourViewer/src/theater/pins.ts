/**
 * Puts a take right where its creator pinned the figure to a place: the
 * recorded movement stays, laid over the way that the pins say. Between two
 * pins the figure goes over while it walks, or it jumps.
 *
 * Sidecar: `pins.ts.md`.
 */

import { Euler, Quaternion } from "three";
import { easeAngle } from "../angle-easing";
import { smoothstep } from "../smoothstep";
import type { ActorBase, Pin } from "../theater-document";
import type { PlacedFigure } from "./figure-place";
import { turnsOf } from "./quiet-stretches";

type Point = PlacedFigure["feet"];

/** A pin that raises or lowers the figure by more puts it on something else,
 *  metres. */
export const HEIGHT_M = 0.1;
/** On what it was raised to its steps stay this near to the pin, metres. */
export const RADIUS_M = 0.25;
/** The change goes along with a way that is so many times as long. */
export const WALK_K = 2;
/** From leaving the ground to landing, seconds. */
export const JUMP_S = 0.6;
/** What a jump rises above its higher end, metres. */
const HOP_M = 0.1;
/** Two places on one table this near need no jump, metres. */
const SAME_PLACE_M = 0.1;
/** And on the ground: a figure that stands does not slide. */
const NO_CHANGE_M = 0.01;
/** Who sways within this does not walk, metres. */
const SWAY_M = 0.15;
/** How often a way is looked at, seconds. */
const WAY_STEP_S = 0.1;
/** From one direction to look in to the next, seconds. */
const LOOK_S = 0.5;
/** Quicker turns than this are the actor's own while the figure looks at
 *  somebody, seconds. */
const OWN_TURN_S = 1.5;
/** So near a figure is in no direction, metres. */
const ON_THE_SPOT_M = 0.05;

/** The figure as it was recorded, `t` seconds into the take. */
type Recorded = (t: number) => PlacedFigure;
/** Where the feet of another actor are now; `null`: it is not there. */
export type FeetOf = (actorId: string) => Point | null;

/** What the thresholds are, to be tried with others. */
export interface PinRules {
  readonly heightM: number;
  readonly radiusM: number;
  readonly walkK: number;
  readonly jumpS: number;
  readonly swayM: number;
}
const RULES: PinRules = {
  heightM: HEIGHT_M,
  radiusM: RADIUS_M,
  walkK: WALK_K,
  jumpS: JUMP_S,
  swayM: SWAY_M,
};

/** Moves `way` on the ground softly to within `radiusM` of the middle: near
 *  it as it is, further out ever less, and no step gets longer. */
export function heldNear(
  [x, z]: readonly [x: number, z: number],
  radiusM: number,
): readonly [x: number, z: number] {
  const far = Math.hypot(x, z);
  if (far < 1e-9) return [x, z];
  const k = (radiusM * Math.tanh(far / radiusM)) / far;
  return [x * k, z * k];
}

const distance = (a: Point, b: Point): number =>
  Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** From `a` (0) to `b` (1) through the air, as something thrown. */
function thrown(a: Point, b: Point, k: number): Point {
  const hopM = Math.min(HOP_M, distance(a, b) / 2);
  const rise = Math.abs(b[1] - a[1]);
  // The arc whose top is `hopM` above the higher end.
  const arc = rise + 2 * hopM + 2 * Math.sqrt(hopM * (hopM + rise));
  const [x, y, z] = straight(a, b, k);
  return [x, y + arc * k * (1 - k), z];
}

const straight = (a: Point, b: Point, k: number): Point => [
  a[0] + (b[0] - a[0]) * k,
  a[1] + (b[1] - a[1]) * k,
  a[2] + (b[2] - a[2]) * k,
];

/**
 * Between two places the figure is not carried over by its own steps.
 * `leavesS` seconds before it has to be there it sets off, `at` gives where
 * it is with `k` of that time gone.
 */
export function goingOver(
  a: Point,
  b: Point,
  isOnThing: boolean,
  jumpS: number = JUMP_S,
): { readonly leavesS: number; at(a: Point, b: Point, k: number): Point } {
  const isNear = distance(a, b) < (isOnThing ? SAME_PLACE_M : NO_CHANGE_M);
  return { leavesS: jumpS, at: isNear ? straight : thrown };
}

/** One pin with the place around which its take is turned. */
interface Held {
  readonly pin: Omit<Pin, "atS">;
  readonly around: readonly [x: number, z: number];
}

/** The feet of `figure` as this pin alone puts them. */
function feetBy(
  { pin, around }: Held,
  { feet: [x, y, z] }: PlacedFigure,
  { heightM, radiusM }: PinRules,
): Point {
  const { shift, turn } = pin;
  const [dx, dz] = [x - around[0], z - around[1]];
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const turned = [cos * dx + sin * dz, cos * dz - sin * dx] as const;
  const way = shift[1] > heightM ? heldNear(turned, radiusM) : turned;
  return [
    around[0] + shift[0] + way[0],
    // Nothing puts it below the floor.
    Math.max(Math.min(0, y), y + shift[1]),
    around[1] + shift[2] + way[1],
  ];
}

/** Metres walked up to moments `WAY_STEP_S` apart. A figure that sways has
 *  not walked: the way is that of a stone it pulls on a rope. */
function wayWalked(
  recorded: Recorded,
  fromS: number,
  toS: number,
  swayM: number,
): number[] {
  const steps = Math.max(1, Math.ceil((toS - fromS) / WAY_STEP_S));
  const [startX, , startZ] = recorded(fromS).feet;
  let [x, z] = [startX, startZ];
  let walked = 0;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const [feetX, , feetZ] = recorded(fromS + ((toS - fromS) * i) / steps).feet;
    const far = Math.hypot(feetX - x, feetZ - z);
    const pulled = Math.max(0, far - swayM);
    if (pulled > 0) {
      x += ((feetX - x) * pulled) / far;
      z += ((feetZ - z) * pulled) / far;
      walked += pulled;
    }
    return walked;
  });
}

/** How far the figure is from one pin to the next, 0 to 1, and its feet. */
type Passage = (
  t: number,
  a: Point,
  b: Point,
) => { readonly k: number; readonly feet: Point };

function passage(
  recorded: Recorded,
  [from, fromS]: readonly [Held, number],
  [to, toS]: readonly [Held, number],
  rules: PinRules,
): Passage {
  const spanS = toS - fromS;
  // The two corrections are compared, not the places: what was acted well
  // needs no second jump.
  const changeAt = (t: number): readonly [Point, Point, number] => {
    const figure = recorded(t);
    const a = feetBy(from, figure, rules);
    const b = feetBy(to, figure, rules);
    const offM = Math.max(
      Math.abs(a[1] - figure.feet[1]),
      Math.abs(b[1] - figure.feet[1]),
    );
    return [a, b, offM];
  };
  const [a, b, offM] = changeAt(toS);
  const [a0, b0] = changeAt(fromS);
  const changeM = Math.max(distance(a, b), distance(a0, b0));
  const isOnThing = offM > rules.heightM;

  if (!isOnThing) {
    const walked = wayWalked(recorded, fromS, toS, rules.swayM);
    const wholeM = walked.at(-1)!;
    if (wholeM > 0 && wholeM >= rules.walkK * changeM) {
      return (t, here, there) => {
        const i = ((t - fromS) / spanS) * (walked.length - 1);
        const before = walked[Math.floor(i)]!;
        const after = walked[Math.ceil(i)]!;
        const k = (before + (after - before) * (i % 1)) / wholeM;
        return { k, feet: straight(here, there, k) };
      };
    }
  }
  const over = goingOver(a, b, isOnThing, rules.jumpS);
  const airS = Math.min(over.leavesS, spanS);
  return (t, here, there) => {
    const k = Math.max(0, (t - (toS - airS)) / airS);
    return { k, feet: over.at(here, there, k) };
  };
}

/** Which way the actor faces around `t`, without quick looks to the side. */
function calmYaw(recorded: Recorded, t: number): number {
  let [x, z] = [0, 0];
  for (let i = -3; i <= 3; i++) {
    const { rotation } = recorded(t + (i / 6) * OWN_TURN_S).head;
    const { yaw } = turnsOf(rotation);
    x += Math.cos(yaw);
    z += Math.sin(yaw);
  }
  return Math.atan2(z, x);
}

/** The turn that lets the figure look at `actorId`, or its own `turn`. */
function turnTo(
  actorId: string | null,
  turn: number,
  feet: Point,
  calm: () => number,
  feetOf: FeetOf,
): number {
  const there = actorId === null ? null : feetOf(actorId);
  if (there === null) return turn;
  const [dx, dz] = [there[0] - feet[0], there[2] - feet[2]];
  if (Math.hypot(dx, dz) < ON_THE_SPOT_M) return turn;
  return Math.atan2(-dx, -dz) - calm();
}

const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
const AXIS_ORDER = "YXZ";

/** The corrected figure `t` seconds into the take. `feetOf` says where those
 *  are at whom it looks. */
export type Corrected = (t: number, feetOf: FeetOf) => PlacedFigure;

/**
 * A take as its pins put it, or `null` when nothing is pinned and it plays as
 * it was recorded. `pins` are its own, `base` that of its actor, `takeId`
 * the take. A take without pins of its own is put where the base says, whole.
 */
export function correctTake(
  recorded: Recorded,
  {
    takeId,
    pins,
    base,
  }: {
    readonly takeId: string;
    readonly pins: readonly Pin[];
    readonly base: ActorBase | null;
  },
  rules: PinRules = RULES,
): Corrected | null {
  // The base was set in one of the takes, and is one of its pins.
  const isOwn = base?.takeId === takeId;
  const own = [...pins, ...(base !== null && isOwn ? [base] : [])].sort(
    (a, b) => a.atS - b.atS,
  );
  const times = own.map((pin) => pin.atS);
  const held = own.map((pin): Held => {
    const [x, , z] = recorded(pin.atS).feet;
    return { pin, around: [x, z] };
  });
  if (held.length === 0) {
    if (base === null) return null;
    held.push({ pin: base, around: base.around });
    times.push(-Infinity);
  }
  const passages = held
    .slice(1)
    .map((to, i) =>
      passage(recorded, [held[i]!, times[i]!], [to, times[i + 1]!], rules),
    );

  return (t, feetOf) => {
    const figure = recorded(t);
    const last = times.filter((atS) => atS <= t).length - 1;
    // Before the first pin and after the last one the nearest holds.
    const from = held[Math.max(0, last)]!;
    const to = last < 0 ? from : (held[last + 1] ?? from);
    let k = 0;
    let feet = feetBy(from, figure, rules);
    if (to !== from) {
      const there = feetBy(to, figure, rules);
      ({ k, feet } = passages[last]!(t, feet, there));
    }
    const [a, b] = [from.pin, to.pin];

    // Nobody is looked at before the pin that says so.
    const ownTurn = easeAngle(a.turn, b.turn, k);
    const calm = () => calmYaw(recorded, t);
    const towards = (i: number): number =>
      turnTo(held[i]?.pin.lookAt ?? null, ownTurn, feet, calm, feetOf);
    const turn = easeAngle(
      towards(last - 1),
      towards(last),
      last < 0 ? 0 : smoothstep(0, LOOK_S, t - times[last]!),
    );

    const { position, rotation } = figure.head;
    const q = new Quaternion()
      .setFromEuler(new Euler(0, turn, 0, AXIS_ORDER))
      .multiply(new Quaternion(...rotation))
      .multiply(
        new Quaternion().setFromEuler(
          new Euler(
            mix(a.nod, b.nod, k),
            0,
            mix(a.roll, b.roll, k),
            AXIS_ORDER,
          ),
        ),
      );
    return {
      feet,
      head: { position, rotation: [q.x, q.y, q.z, q.w] },
      size: Math.exp(mix(Math.log(a.size), Math.log(b.size), k)),
    };
  };
}
