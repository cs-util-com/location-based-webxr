/**
 * Puts a take right where its creator pinned the figure to a place: the
 * recorded movement stays, laid over the way that the pins say. From one pin
 * to the next that way is even, as between any two keyframes.
 *
 * Sidecar: `pins.ts.md`.
 */

import { Euler, Quaternion } from "three";
import { easeAngle, wrapAngle } from "../angle-easing";
import { smoothstep } from "../smoothstep";
import type { ActorBase, Pin } from "../theater-document";
import type { PlacedFigure } from "./figure-place";
import { turnedWay } from "./joint";
import { turnsOf } from "./quiet-stretches";

type Point = PlacedFigure["feet"];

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

export const distance = (a: Point, b: Point): number =>
  Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** One pin with the place around which its take is turned. */
export interface Held {
  readonly pin: Omit<Pin, "atS">;
  readonly around: readonly [x: number, z: number];
}

/** The feet of `figure` as this pin puts them. */
function feetBy(
  { pin: { shift, turn }, around }: Held,
  { feet: [x, y, z] }: PlacedFigure,
): Point {
  const way = turnedWay([x - around[0], z - around[1]], turn);
  return [
    around[0] + shift[0] + way[0],
    y + shift[1],
    around[1] + shift[2] + way[1],
  ];
}

/** `held` as a pin that was set on `figure`: it puts all where it did. */
function heldOn(held: Held, figure: PlacedFigure): Held {
  const [x, y, z] = figure.feet;
  const put = feetBy(held, figure);
  const shift = [put[0] - x, put[1] - y, put[2] - z] as const;
  return { pin: { ...held.pin, shift }, around: [x, z] };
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

/** A turn at one moment. */
interface Turn {
  readonly angle: number;
  /** How far it has come up to then, from wherever that is counted, without
   *  a jump where the angle is a full circle round. */
  readonly led: number;
}
/** The shorter way from `a` to `b`, without how far both had been led: with
 *  how far they are led later it says on which side that way still goes. */
const wayOf = (a: Turn, b: Turn): number =>
  wrapAngle(b.angle - a.angle) - (b.led - a.led);
/** From `a` (0) to `b` (1), both as they are by now, the way round that was
 *  the shorter one, `way`, when it began: were the other one taken as soon as
 *  it is shorter, the head would snap round. */
function easeOn(a: Turn, b: Turn, way: number, k: number): Turn {
  const about = way + b.led - a.led;
  const by = (about + wrapAngle(b.angle - a.angle - about)) * k;
  return { angle: a.angle + by, led: a.led + by };
}

const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
/** The same for sizes. */
const mixSizes = (a: number, b: number, k: number): number =>
  Math.exp(mix(Math.log(a), Math.log(b), k));
const AXIS_ORDER = "YXZ";

/** What holds between two pins, with `k` of the time from `a` to `b` gone.
 *  The pins are mixed and not the places where they put the figure: halfway
 *  between two that are turned against each other the mean of the places
 *  would leave nothing of its steps. */
function mixHeld(a: Held, b: Held, k: number): Held {
  if (k === 0) return a;
  const [from, to] = [a.pin, b.pin];
  return {
    pin: {
      shift: [
        mix(from.shift[0], to.shift[0], k),
        mix(from.shift[1], to.shift[1], k),
        mix(from.shift[2], to.shift[2], k),
      ],
      turn: easeAngle(from.turn, to.turn, k),
      size: mixSizes(from.size, to.size, k),
      nod: mix(from.nod, to.nod, k),
      roll: mix(from.roll, to.roll, k),
      // Until the next pin.
      lookAt: from.lookAt,
    },
    around: [
      mix(a.around[0], b.around[0], k),
      mix(a.around[1], b.around[1], k),
    ],
  };
}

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
   *  holds, or what is reached on the way to the next one. */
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
    around[1] + shift[1],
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
 * `null` when nothing. It holds from second `fromS` on, with which the take
 * begins, in place of a base that was set in another take.
 *
 * `origin` is the figure as it was recorded, when that is not how it is seen
 * at each second: a pin is set to that.
 */
export function correctTake(
  recorded: Recorded,
  {
    takeId,
    pins,
    base,
    start,
    fromS = 0,
    origin = recorded,
  }: {
    readonly takeId: string;
    readonly pins: readonly Pin[];
    readonly base: ActorBase | null;
    readonly start?: Held | null | undefined;
    readonly fromS?: number | undefined;
    readonly origin?: Recorded | undefined;
  },
): Corrected | null {
  const own = ownPins(takeId, pins, base);
  const times = own.map((pin) => pin.atS);
  const held = own.map((pin): Held => {
    const [x, , z] = origin(pin.atS).feet;
    return { pin, around: [x, z] };
  });
  const always = firstHeld();
  if (always !== null) {
    held.unshift(always);
    times.unshift(-Infinity);
  }
  if (held.length === 0) return null;
  /** How far the pins have turned the figure up to each. */
  const leds = [0];
  held.slice(1).forEach(({ pin }, i) => {
    leds.push(leds[i]! + wrapAngle(pin.turn - held[i]!.pin.turn));
  });
  /** What holds all the time before the first pin of the take. */
  function firstHeld(): Held | null {
    if (start === undefined) {
      if (base === null || held.length > 0) return null;
      const [x, , z] = base.around;
      return { pin: base, around: [x, z] };
    }
    if (held.length === 0) return start;
    // A pin at the very start takes it off the other take.
    if (times[0]! <= fromS) return null;
    // It turns about where this take begins, and not where that one was put.
    return heldOn(start ?? { pin: NO_PIN, around: [0, 0] }, recorded(fromS));
  }

  /** The recorded figure at `t`, what holds then, and where that puts it. */
  function placeAt(t: number) {
    const figure = recorded(t);
    const last = times.filter((atS) => atS <= t).length - 1;
    // Before the first pin and after the last one the nearest holds.
    const from = held[Math.max(0, last)]!;
    const to = last < 0 ? undefined : held[last + 1];
    // What always holds until the first pin does so from its start on.
    const sinceS = Math.max(
      times[last] ?? 0,
      always === null ? -Infinity : fromS,
    );
    const k = to ? Math.max(0, (t - sinceS) / (times[last + 1]! - sinceS)) : 0;
    const holds = to ? mixHeld(from, to, k) : from;
    return { figure, last, holds, feet: feetBy(holds, figure) };
  }
  type Place = ReturnType<typeof placeAt>;

  /** The turn at `now` with all that is looked at. */
  function lookingTurn(
    now: number,
    here: Place,
    otherAt: OtherAt,
    isStill: boolean,
  ): number {
    // In a row of close pins each moment is asked for by all later ones.
    const places = new Map([[now, here]]);
    const placeOf = (t: number): Place => {
      const place = places.get(t) ?? placeAt(t);
      places.set(t, place);
      return place;
    };
    const calms = new Map<number, number>();
    const calmAt = (t: number): number => {
      const yaw = calms.get(t) ?? calmYaw(recorded, t);
      calms.set(t, yaw);
      return yaw;
    };
    const turnAt = (t: number): Turn => {
      const { last, holds } = placeOf(t);
      const angle = holds.pin.turn;
      const i = Math.max(0, last);
      return { angle, led: leds[i]! + wrapAngle(angle - held[i]!.pin.turn) };
    };
    /** Towards whom the pin says; its own turn while nobody is there. */
    const towards = (lookAt: string | null, t: number): Turn => {
      const other = lookAt === null ? null : otherAt(lookAt, now - t);
      if (other === null) return turnAt(t);
      const to = turnTo(placeOf(t).feet, other.feet, calmAt(t));
      return to === null ? turnAt(t) : { angle: to, led: 0 };
    };
    if (isStill && times[here.last] === now) {
      return towards(here.holds.pin.lookAt, now).angle;
    }
    // Nobody is looked at before the pin that says so, and each look begins
    // where the ones before had come to, which may not be all of their way.
    // So the first that counts is the last that came to its end before the
    // next one began.
    const isDone = (i: number): boolean =>
      (i === here.last ? now : times[i + 1]!) - times[i]! >= LOOK_S;
    let first = Math.max(0, here.last);
    while (first > 0 && !isDone(first)) first -= 1;
    const isAllDone = first === here.last && isDone(first);
    /** The same, but one who comes on is not looked at all at once. */
    const wanted = (i: number, t: number): Turn => {
      const { lookAt } = held[i]!.pin;
      const sinceS = lookAt === null ? null : otherAt(lookAt, now - t)?.sinceS;
      const to = towards(lookAt, t);
      if (sinceS == null) return to;
      // Nobody has to know the side any more once all looks are over that
      // began before the turn to that one had ended.
      const endedS = t - sinceS + LOOK_S;
      if (sinceS >= LOOK_S && (isAllDone || endedS <= times[first]!)) return to;
      // A moment later, lest it is not there yet.
      const cameS = t - sinceS + 1e-6;
      const way = wayOf(turnAt(cameS), towards(lookAt, cameS));
      return easeOn(turnAt(t), to, way, smoothstep(0, LOOK_S, sinceS));
    };
    const ways: number[] = [];
    const reached = (t: number, until: number): Turn => {
      let turn = turnAt(t);
      for (let i = first; i <= until; i++) {
        const k = smoothstep(0, LOOK_S, t - times[i]!);
        turn = easeOn(turn, wanted(i, t), ways[i - first]!, k);
      }
      return turn;
    };
    for (let i = first; i <= here.last; i++) {
      const atS = times[i]!;
      const isEnded = i === first && isDone(i);
      ways.push(isEnded ? 0 : wayOf(reached(atS, i - 1), wanted(i, atS)));
    }
    return reached(now, here.last).angle;
  }

  const exact = (t: number): number =>
    times.find((atS) => Math.abs(atS - t) < ROUNDED_S) ?? t;

  const heldAt = (t: number): Held => placeAt(t).holds;

  function standAt(sought: number, otherAt: OtherAt): Standing {
    const t = exact(sought);
    const { last, holds, feet } = placeAt(t);
    const figure = origin(t);
    const { pin } = heldOn(holds, figure);
    // Nobody is looked at before the pin that says so.
    const lookAt = last < 0 ? null : pin.lookAt;
    const other = lookAt === null ? null : otherAt(lookAt, 0);
    const looks = other && turnTo(feet, other.feet, calmYaw(recorded, t));
    return {
      around: figure.feet,
      pin: { ...pin, lookAt },
      turn: looks ?? pin.turn,
    };
  }

  const corrected = (
    sought: number,
    otherAt: OtherAt,
    isStill = false,
  ): PlacedFigure => {
    const t = exact(sought);
    const here = placeAt(t);
    const { figure, feet } = here;
    const { nod, roll, size } = here.holds.pin;
    const turn = lookingTurn(t, here, otherAt, isStill);
    const { position, rotation } = figure.head;
    const q = new Quaternion()
      .setFromEuler(new Euler(0, turn, 0, AXIS_ORDER))
      .multiply(new Quaternion(...rotation))
      .multiply(
        new Quaternion().setFromEuler(new Euler(nod, 0, roll, AXIS_ORDER)),
      );
    return {
      feet,
      head: { position, rotation: [q.x, q.y, q.z, q.w] },
      size,
      ...(figure.led && {
        led: {
          ...figure.led,
          // The surface goes where the figure on it is put.
          groundY: figure.led.groundY + feet[1] - figure.feet[1],
        },
      }),
    };
  };
  return Object.assign(corrected, { heldAt, standAt });
}
