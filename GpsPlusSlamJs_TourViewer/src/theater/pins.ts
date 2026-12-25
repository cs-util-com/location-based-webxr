/**
 * Puts a take right where its creator pinned the figure to a place: the
 * recorded movement stays, laid over the way that the pins say. Between two
 * pins the figure goes over while it walks, or it jumps.
 *
 * Sidecar: `pins.ts.md`.
 */

import { Euler, Quaternion } from "three";
import { easeAngle, wrapAngle } from "../angle-easing";
import { smoothstep } from "../smoothstep";
import type { ActorBase, Pin } from "../theater-document";
import type { PlacedFigure } from "./figure-place";
import { raised, turnedWay } from "./joint";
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
/** Another actor at one moment. */
interface OtherActor {
  readonly feet: Point;
  /** Seconds since it came on. */
  readonly sinceS: number;
}
/** An actor as it is now, or was `agoS` seconds ago; `null`: it is not there
 *  then. */
export type OtherAt = (actorId: string, agoS: number) => OtherActor | null;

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

export const distance = (a: Point, b: Point): number =>
  Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** From `a` (0) to `b` (1) through the air, as something thrown. */
function thrown(a: Point, b: Point, k: number, hopM: number): Point {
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
 * it is with `k` of that time gone. `farM` is how far apart the two are; both
 * may move meanwhile, and then it is the most they are.
 */
export function goingOver(
  farM: number,
  isOnThing: boolean,
  jumpS: number = JUMP_S,
): { readonly leavesS: number; at(a: Point, b: Point, k: number): Point } {
  const isNear = farM < (isOnThing ? SAME_PLACE_M : NO_CHANGE_M);
  const hopM = Math.min(HOP_M, farM / 2);
  const jump = (a: Point, b: Point, k: number) => thrown(a, b, k, hopM);
  return { leavesS: jumpS, at: isNear ? straight : jump };
}

/** One pin with the place around which its take is turned. */
export interface Held {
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
  const turned = turnedWay([x - around[0], z - around[1]], turn);
  const way = shift[1] > heightM ? heldNear(turned, radiusM) : turned;
  return [
    around[0] + shift[0] + way[0],
    raised(y, shift[1]),
    around[1] + shift[2] + way[1],
  ];
}

/** From `fromS` to `toS` in steps of `WAY_STEP_S` or a little less. */
function momentsIn(fromS: number, toS: number): number[] {
  const steps = Math.max(1, Math.ceil((toS - fromS) / WAY_STEP_S));
  return Array.from(
    { length: steps + 1 },
    (_, i) => fromS + ((toS - fromS) * i) / steps,
  );
}

/** Metres walked up to each of `figures`, a figure at one moment after the
 *  other. One that sways has not walked: the way is that of a stone it pulls
 *  on a rope. */
function wayWalked(figures: readonly PlacedFigure[], swayM: number): number[] {
  let [x, , z] = figures[0]!.feet;
  let walked = 0;
  return figures.map(({ feet: [feetX, , feetZ] }) => {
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
interface Passage {
  /** It goes along with its steps, or else it jumps. */
  readonly isWalked: boolean;
  at(
    t: number,
    a: Point,
    b: Point,
  ): { readonly k: number; readonly feet: Point };
}

function passage(
  recorded: Recorded,
  [from, fromS]: readonly [Held, number],
  [to, toS]: readonly [Held, number],
  rules: PinRules,
): Passage {
  const spanS = toS - fromS;
  // The two corrections are compared, not the places: what was acted well
  // needs no second jump. Turned about two places they are apart by another
  // way at every moment.
  const farthestAt = (figures: readonly PlacedFigure[]): number =>
    figures.reduce((most, figure) => {
      const [a, b] = [feetBy(from, figure, rules), feetBy(to, figure, rules)];
      return Math.max(most, distance(a, b));
    }, 0);
  const last = recorded(toS);
  const offM = Math.max(
    ...[from, to].map((held) =>
      Math.abs(feetBy(held, last, rules)[1] - last.feet[1]),
    ),
  );
  const isOnThing = offM > rules.heightM;

  if (!isOnThing) {
    // Looked up once: this is most of the work while a hand drags a figure.
    const figures = momentsIn(fromS, toS).map(recorded);
    const walked = wayWalked(figures, rules.swayM);
    const wholeM = walked.at(-1)!;
    if (wholeM > 0 && wholeM >= rules.walkK * farthestAt(figures)) {
      const at: Passage["at"] = (t, here, there) => {
        const i = (Math.max(0, t - fromS) / spanS) * (walked.length - 1);
        const before = walked[Math.floor(i)]!;
        const after = walked[Math.ceil(i)]!;
        const k = (before + (after - before) * (i % 1)) / wholeM;
        return { k, feet: straight(here, there, k) };
      };
      return { isWalked: true, at };
    }
  }
  const airS = Math.min(rules.jumpS, spanS);
  const farM = farthestAt(momentsIn(toS - airS, toS).map(recorded));
  const over = goingOver(farM, isOnThing, rules.jumpS);
  return {
    isWalked: false,
    at(t, here, there) {
      const k = Math.max(0, (t - (toS - airS)) / airS);
      return { k, feet: over.at(here, there, k) };
    },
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

/** The turn that lets the figure on `feet` look at `other`, `null` when it is
 *  in no direction. */
function turnTo(feet: Point, other: Point, calm: number): number | null {
  const [dx, dz] = [other[0] - feet[0], other[2] - feet[2]];
  return Math.hypot(dx, dz) < ON_THE_SPOT_M
    ? null
    : Math.atan2(-dx, -dz) - calm;
}

/** From the angle `a` (0) to `b` (1), both as they are by now, the way round
 *  that was the shorter one, `way`, when it began: were the other one taken
 *  as soon as it is shorter, the head would snap round. */
const easeOn = (a: number, b: number, way: number, k: number): number =>
  a + (way + wrapAngle(b - a - way)) * k;

const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
/** The same for sizes. */
const mixSizes = (a: number, b: number, k: number): number =>
  Math.exp(mix(Math.log(a), Math.log(b), k));
const AXIS_ORDER = "YXZ";

/** Puts a figure where it was recorded. */
const NO_PIN: Held["pin"] = {
  shift: [0, 0, 0],
  turn: 0,
  size: 1,
  nod: 0,
  roll: 0,
  lookAt: null,
};

export interface Corrected {
  /** The corrected figure `t` seconds into the take. `otherAt` says where
   *  those are at whom it looks. `isStill`: nothing plays, so that at a pin a
   *  look is seen as it will have come to its end. */
  (t: number, otherAt: OtherAt, isStill?: boolean): PlacedFigure;
  /** What a take that goes on from this one at `t` begins with: the pin that
   *  holds, the one it jumps to, or on a walked way what is reached of it. */
  readonly heldAt: (t: number) => Held;
  /** What a pin set at `t` begins with. */
  readonly standAt: (t: number, otherAt: OtherAt) => Standing;
}

/** How a figure stands at one moment, to be put elsewhere. */
export interface Standing {
  /** Where its feet were recorded. */
  readonly around: Point;
  /** The pin that puts it there as it is, and changes nothing. */
  readonly pin: Held["pin"];
  /** How far that pin turns it, also by its look. */
  readonly turn: number;
}
/** The same of a figure that nothing corrects. */
export const unpinned = ({ feet }: PlacedFigure): Standing => ({
  ...{ around: feet, pin: NO_PIN, turn: 0 },
});

/** The moment of a pin is found again within this, seconds: it is counted in
 *  the scene and in the take. */
const ROUNDED_S = 1e-6;

/** Whether a figure with its `feet` there was acted where the base has put
 *  it, and not where it was first recorded. */
export function isActedAtBase({ around, shift }: ActorBase, feet: Point) {
  const put: Point = [
    around[0] + shift[0],
    raised(around[1], shift[1]),
    around[2] + shift[2],
  ];
  return distance(feet, put) < distance(feet, around);
}

/** All pins of a take in order: the base was set in one of the takes, and is
 *  one of its pins. */
export const ownPins = (
  takeId: string,
  pins: readonly Pin[],
  base: ActorBase | null,
): readonly Pin[] =>
  [...pins, ...(base?.takeId === takeId ? [base] : [])].sort(
    (a, b) => a.atS - b.atS,
  );

/**
 * A take as its pins put it, or `null` when nothing is pinned and it plays as
 * it was recorded. `pins` are its own, `base` that of its actor, `takeId`
 * the take. A take without pins of its own is put where the base says, whole.
 *
 * `start` is for a take that goes on from another: what that one ended with,
 * `null` when nothing. It holds from second 0 on in place of a base that was
 * set in another take.
 */
export function correctTake(
  recorded: Recorded,
  {
    takeId,
    pins,
    base,
    start,
  }: {
    readonly takeId: string;
    readonly pins: readonly Pin[];
    readonly base: ActorBase | null;
    readonly start?: Held | null | undefined;
  },
  rules: PinRules = RULES,
): Corrected | null {
  const own = ownPins(takeId, pins, base);
  const times = own.map((pin) => pin.atS);
  const held = own.map((pin): Held => {
    const [x, , z] = recorded(pin.atS).feet;
    return { pin, around: [x, z] };
  });
  const always = firstHeld();
  if (always !== null) {
    held.unshift(always);
    times.unshift(-Infinity);
  }
  if (held.length === 0) return null;
  /** From when on the figure may leave the pin for the next one. */
  const leaves = always === null ? times : [0, ...times.slice(1)];
  const passages = held
    .slice(1)
    .map((to, i) =>
      passage(recorded, [held[i]!, leaves[i]!], [to, times[i + 1]!], rules),
    );

  /** What holds all the time before the first pin of the take. */
  function firstHeld(): Held | null {
    if (start === undefined) {
      if (base === null || held.length > 0) return null;
      const [x, , z] = base.around;
      return { pin: base, around: [x, z] };
    }
    if (held.length === 0) return start;
    // A pin at the very start takes it off the other take.
    return times[0]! > 0 ? (start ?? { pin: NO_PIN, around: [0, 0] }) : null;
  }

  /** The place at `t`, how far it is from one pin to the next by then, and
   *  the turn that those two give. */
  function placeAt(t: number) {
    const figure = recorded(t);
    const last = times.filter((atS) => atS <= t).length - 1;
    // Before the first pin and after the last one the nearest holds.
    const from = held[Math.max(0, last)]!;
    const to = last < 0 ? from : (held[last + 1] ?? from);
    const [a, b] = [from.pin, to.pin];
    let k = 0;
    let feet = feetBy(from, figure, rules);
    let isWalked = false;
    if (to !== from) {
      const there = feetBy(to, figure, rules);
      ({ k, feet } = passages[last]!.at(t, feet, there));
      ({ isWalked } = passages[last]!);
    }
    const turn = easeAngle(a.turn, b.turn, k);
    return { figure, last, from, to, isWalked, a, b, k, feet, turn };
  }
  type Place = ReturnType<typeof placeAt>;

  /** The turn at `now` with all that is looked at. */
  function lookingTurn(
    now: number,
    here: Place,
    otherAt: OtherAt,
    isStill: boolean,
  ): number {
    const placeOf = (t: number): Place => (t === now ? here : placeAt(t));
    /** Towards whom the pin says; its own turn while nobody is there. */
    const towards = (lookAt: string | null, t: number): number => {
      const { feet, turn } = placeOf(t);
      const other = lookAt === null ? null : otherAt(lookAt, now - t);
      if (other === null) return turn;
      const to = turnTo(feet, other.feet, calmYaw(recorded, t));
      return to ?? turn;
    };
    if (isStill && times[here.last] === now) return towards(here.a.lookAt, now);
    /** The same, but one who comes on is not looked at all at once. */
    const wanted = (i: number, t: number): number => {
      const { lookAt } = held[i]!.pin;
      const sinceS = lookAt === null ? null : otherAt(lookAt, now - t)?.sinceS;
      const to = towards(lookAt, t);
      if (sinceS == null || sinceS >= LOOK_S) return to;
      // A moment later, lest it is not there yet.
      const cameS = t - sinceS + 1e-6;
      const way = wrapAngle(towards(lookAt, cameS) - placeOf(cameS).turn);
      return easeOn(placeOf(t).turn, to, way, smoothstep(0, LOOK_S, sinceS));
    };
    // Nobody is looked at before the pin that says so, and each look begins
    // where the ones before had come to, which may not be all of their way.
    const done = times.filter((atS) => atS <= now - LOOK_S).length - 1;
    const first = Math.max(0, done);
    const ways: number[] = [];
    const reached = (t: number, until: number): number => {
      let turn = placeOf(t).turn;
      for (let i = first; i <= until; i++) {
        const k = smoothstep(0, LOOK_S, t - times[i]!);
        turn = easeOn(turn, wanted(i, t), ways[i - first]!, k);
      }
      return turn;
    };
    for (let i = first; i <= here.last; i++) {
      const atS = times[i]!;
      const isDone = i === done;
      ways.push(isDone ? 0 : wrapAngle(wanted(i, atS) - reached(atS, i - 1)));
    }
    return reached(now, here.last);
  }

  const exact = (t: number): number =>
    times.find((atS) => Math.abs(atS - t) < ROUNDED_S) ?? t;

  function heldAt(t: number): Held {
    const { figure, from, to, isWalked, a, b, k, feet, turn } = placeAt(t);
    if (k === 0) return from;
    if (!isWalked) return to;
    const [x, y, z] = figure.feet;
    const pin = {
      shift: [feet[0] - x, feet[1] - y, feet[2] - z] as const,
      turn,
      size: mixSizes(a.size, b.size, k),
      nod: mix(a.nod, b.nod, k),
      roll: mix(a.roll, b.roll, k),
      lookAt: a.lookAt,
    };
    return { pin, around: [x, z] };
  }

  function standAt(sought: number, otherAt: OtherAt): Standing {
    const t = exact(sought);
    const holds = heldAt(t);
    const here = placeAt(t);
    const { feet: around } = here.figure;
    const feet = feetBy(holds, here.figure, rules);
    const { turn, size, nod, roll } = holds.pin;
    // Nobody is looked at before the pin that says so.
    const lookAt = here.last < 0 ? null : here.a.lookAt;
    const other = lookAt === null ? null : otherAt(lookAt, 0);
    return {
      around,
      pin: {
        shift: [feet[0] - around[0], feet[1] - around[1], feet[2] - around[2]],
        ...{ turn, size, nod, roll, lookAt },
      },
      turn: (other && turnTo(feet, other.feet, calmYaw(recorded, t))) ?? turn,
    };
  }

  const corrected = (
    sought: number,
    otherAt: OtherAt,
    isStill = false,
  ): PlacedFigure => {
    const t = exact(sought);
    const here = placeAt(t);
    const { figure, a, b, k, feet } = here;
    const turn = lookingTurn(t, here, otherAt, isStill);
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
      size: mixSizes(a.size, b.size, k),
    };
  };
  return Object.assign(corrected, { heldAt, standAt });
}
