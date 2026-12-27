/**
 * The way of a figure that is led by a hand like a puppet: carried, standing,
 * ducked or flying, and never through the mesh of the room.
 *
 * Sidecar: `puppet-walk.ts.md`.
 */

import { wrapAngle } from "../../angle-easing";
import { stringsOf, type PuppetSettings } from "./puppet-settings";
import { EMPTY_ROOM, type Point, type Room } from "./room-mesh";

/** The hand that leads, in one frame. */
export interface Hand {
  readonly at: Point;
  /** Where the phone points, as a turn to the left of -z, radians. */
  readonly yaw: number;
}

export type Doing = "carried" | "standing" | "ducked" | "flying";

export interface PuppetState {
  readonly feet: Point;
  /** The height of the ground below it: the last one known. `null` before
   *  the first. */
  readonly groundY: number | null;
  /** Whether the mesh has a surface below it now. */
  readonly isKnown: boolean;
  readonly doing: Doing;
  /** Where it looks, as a turn to the left of -z, radians. */
  readonly yaw: number;
  /** 0 upright to 1 ducked fully. */
  readonly squash: number;
  /** How far something keeps it from where the hand wants it, across and
   *  upwards, metres. */
  readonly strayM: number;
}

export interface PuppetWalk {
  /** The figure at `timeS`. `null`: the phone does not know its place; the
   *  hand stays where it was. */
  step(
    hand: Hand | null,
    timeS: number,
    room: Room,
    settings: PuppetSettings,
  ): PuppetState | null;
  /** Begins anew at the next hand. */
  reset(): void;
}

/** Steps a second of the way itself, whatever the frame rate is. */
const STEPS_HZ = 120;
const H = 1 / STEPS_HZ;
/** A frame that comes later than this tells nothing of the hand's speed. */
const PAUSE_S = 0.25;

/** How tall a figure is for what is before it and over it, metres. */
const TALL_M = 0.3;
/** Half of how wide it is there. */
const RADIUS_M = 0.05;
/** What is no higher than this is walked over: the mesh of a level floor has
 *  such steps. */
const STEP_M = 0.1;
/** From inside of something it is lifted out up to this far. */
const LIFT_M = 0.8;
/** On the ground: rounding, not height. */
const TOUCH_M = 1e-3;

/** The fastest it follows a hand, on the ground and upwards, metres a
 *  second. */
export const FASTEST_MPS = 4;
/** The fastest it gets onto something. */
const CLIMB_MPS = 2;
/** A bit less than on earth: a small figure would fall too fast to be seen. */
const GRAVITY = 8;

const JUMP = {
  /** So long after a duck a swing still counts, seconds. */
  readyS: 0.25,
  /** The hand's speed is that of about so long, seconds. */
  speedS: 0.04,
  /** It flies so much higher than the hand goes, metres. */
  overM: 0.12,
  /** And at least and at most so high above where it left. */
  leastM: 0.15,
  mostM: 1.2,
} as const;

/** After a jump the hand may go up by this without taking the figure along:
 *  no hand is still, metres. */
const SPARE_M = 0.1;

const LANDING = {
  /** How long the squash of a landing lasts, seconds. */
  lastsS: 0.28,
  /** From this speed down it is as deep as `most`, metres a second. */
  hardMps: 4,
  most: 0.6,
} as const;

const LOOK = {
  /** It looks where it goes above the second speed, where the phone points
   *  below the first, metres a second. */
  slowMps: 0.12,
  fastMps: 0.35,
  speedS: 0.08,
  turnS: 0.1,
} as const;

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
/** The part of the way that is gone in one step with this softness. */
const partOf = (softS: number): number =>
  softS > 0 ? 1 - Math.exp(-H / softS) : 1;

interface Inner {
  /** The hand as it was last, and as it is followed. */
  readonly hand: { raw: Point; soft: Point; upMps: number; yaw: number };
  x: number;
  y: number;
  z: number;
  /** Upwards, while it flies or falls. */
  speedY: number;
  groundY: number | null;
  isKnown: boolean;
  /** How far below the hand it hangs or may stand. */
  strings: number;
  /** Whether it hangs at the end of its strings. */
  isHanging: boolean;
  readyS: number;
  /** The top of what the mesh put around it, until it is up there. */
  outY: number | null;
  flight: { readonly fromY: number; topY: number } | null;
  landing: { ageS: number; depth: number };
  goes: { x: number; z: number };
  yaw: number;
}

function begin(hand: Hand, strings: number): Inner {
  const [x, y, z] = hand.at;
  return {
    hand: { raw: hand.at, soft: hand.at, upMps: 0, yaw: hand.yaw },
    ...{ x, y, z, speedY: 0 },
    ...{ groundY: null, isKnown: false },
    // Without a ground it is at the hand, and gets its strings with it.
    ...{ strings, isHanging: false },
    readyS: 0,
    outY: null,
    flight: null,
    landing: { ageS: Infinity, depth: 0 },
    goes: { x: 0, z: 0 },
    yaw: hand.yaw,
  };
}

/** Goes on the ground towards the hand. The height of what it has to get
 *  onto first, or `null`. */
function goAcross(s: Inner, room: Room): number | null {
  const [hx, hy, hz] = s.hand.soft;
  let [dx, dz] = [hx - s.x, hz - s.z];
  const far = Math.hypot(dx, dz);
  if (far < 1e-6) return null;
  const share = Math.min(1, (FASTEST_MPS * H) / far);
  [dx, dz] = [dx * share, dz * share];
  const reachY = Math.max(s.y + STEP_M, hy);

  for (let tries = 0; tries < 2; tries++) {
    const length = Math.hypot(dx, dz);
    if (length < 1e-7) return null;
    const [x, z] = [s.x + dx, s.z + dz];
    const [ax, az] = [
      x + (dx / length) * RADIUS_M,
      z + (dz / length) * RADIUS_M,
    ];
    const top = Math.max(
      room.topAt(x, z, reachY) ?? -Infinity,
      room.topAt(ax, az, reachY) ?? -Infinity,
    );
    // Up first: across it would be below that surface.
    if (top > s.y + 1e-6) return top;
    const wall = [STEP_M, 0.8 * TALL_M]
      .map((up) => room.wallBetween([s.x, s.y + up, s.z], [ax, s.y + up, az]))
      .find((found) => found !== null);
    if (!wall) {
      // Right along a side, rounding decides whether that side is met.
      const isIn = room.insideTop([x, s.y, z], LIFT_M) !== null;
      if (isIn && room.insideTop([s.x, s.y, s.z], LIFT_M) === null) return null;
      [s.x, s.z] = [x, z];
      return null;
    }
    // Along the wall.
    const into = dx * wall[0] + dz * wall[1];
    [dx, dz] = [dx - into * wall[0], dz - into * wall[1]];
  }
  return null;
}

/** As high as `toY`, or as far as the ceiling lets it. */
function goUp(s: Inner, room: Room, toY: number): boolean {
  const head = 0.8 * TALL_M;
  // What is right at the feet is the underside of the skin they stand on.
  if (room.hasCeiling(s.x, s.z, s.y + STEP_M, toY + head)) return false;
  s.y = toY;
  return true;
}

function land(s: Inner, groundY: number): void {
  s.landing = {
    ageS: 0,
    depth: LANDING.most * clamp01(-s.speedY / LANDING.hardMps),
  };
  s.y = groundY;
  s.speedY = 0;
}

/** One step in the air. */
function fly(s: Inner, flight: NonNullable<Inner["flight"]>, room: Room): void {
  goAcross(s, room);
  if (s.speedY > 0) {
    flight.topY = Math.min(
      flight.fromY + JUMP.mostM,
      Math.max(flight.topY, s.hand.raw[1] + JUMP.overM),
    );
    // Higher while the hand still goes up.
    const needed = Math.sqrt(2 * GRAVITY * Math.max(0, flight.topY - s.y));
    s.speedY = Math.max(s.speedY, needed);
  }
  const under = room.topAt(s.x, s.z, s.y + TOUCH_M);
  const nextY = s.y + s.speedY * H - (GRAVITY * H * H) / 2;
  s.speedY -= GRAVITY * H;
  if (nextY > s.y) {
    if (!goUp(s, room, nextY)) s.speedY = 0;
    return;
  }
  s.isKnown = under !== null;
  // Over a hole the last ground holds, as long as it is not above.
  const ground = under ?? Math.min(s.y, s.groundY ?? s.y);
  if (nextY > ground) {
    s.y = nextY;
    return;
  }
  land(s, ground);
  s.groundY = ground;
  s.flight = null;
  // It stays there, however high the hand is by now.
  s.strings = Math.max(s.strings, s.hand.soft[1] - ground + SPARE_M);
  s.isHanging = false;
}

/** One step at the hand or on the ground. */
function walk(s: Inner, room: Room): void {
  const ahead = goAcross(s, room);
  const under = room.topAt(s.x, s.z, s.y + STEP_M);
  s.isKnown = under !== null;
  if (under !== null) s.groundY = under;
  if (s.outY !== null && s.y >= s.outY - TOUCH_M) s.outY = null;
  // A mesh that came late may lie around it.
  const out = s.outY ?? room.insideTop([s.x, s.y, s.z], LIFT_M);

  // Before the first ground there is nothing to hang down to.
  const hangY = s.hand.soft[1] - (s.groundY === null ? 0 : s.strings);
  const standY = Math.max(
    s.groundY ?? -Infinity,
    ahead ?? -Infinity,
    out ?? -Infinity,
  );
  const goalY = Math.max(hangY, standY);
  if (goalY >= s.y) {
    const y = Math.max(
      Math.min(hangY, s.y + FASTEST_MPS * H),
      Math.min(standY, s.y + CLIMB_MPS * H),
    );
    if (s.outY !== null) s.y = Math.max(s.y, y);
    else if (y > s.y) goUp(s, room, y);
    s.speedY = 0;
    s.isHanging = hangY >= s.y - TOUCH_M;
  } else if (s.isHanging) {
    // The hand lets it down.
    s.y = Math.max(goalY, s.y - FASTEST_MPS * H);
    s.speedY = 0;
    s.isHanging = hangY >= s.y - TOUCH_M;
  } else {
    s.speedY = Math.max(-FASTEST_MPS, s.speedY - GRAVITY * H);
    s.y += s.speedY * H;
    if (s.y <= goalY) {
      if (standY >= hangY) land(s, goalY);
      s.y = goalY;
      s.speedY = 0;
      s.isHanging = hangY > standY;
    }
  }
}

const isOnGround = (s: Inner): boolean =>
  s.flight === null && s.groundY !== null && s.y <= s.groundY + TOUCH_M;

/** How far the hand is below the surface it stands on. */
const pressedM = (s: Inner): number =>
  isOnGround(s) ? s.groundY! - s.hand.soft[1] : -Infinity;

/** The mesh of what a figure is in may be a skin, which has no inside. It came
 *  over the figure when nothing was above it before, and nothing is known
 *  below it: nobody saw the floor within a chair. */
function comeOut(s: Inner, before: Room, room: Room): void {
  const at: Point = [s.x, s.y, s.z];
  if (s.flight !== null || room.topAt(s.x, s.z, s.y + STEP_M) !== null) return;
  if (before.firstAbove(at, LIFT_M) === null) {
    s.outY = room.firstAbove(at, LIFT_M) ?? s.outY;
  }
}

function look(s: Inner, fromX: number, fromZ: number): void {
  const slow = partOf(LOOK.speedS);
  s.goes.x += ((s.x - fromX) / H - s.goes.x) * slow;
  s.goes.z += ((s.z - fromZ) / H - s.goes.z) * slow;
  const speed = Math.hypot(s.goes.x, s.goes.z);
  const way = clamp01((speed - LOOK.slowMps) / (LOOK.fastMps - LOOK.slowMps));
  const { yaw } = s.hand;
  let wanted = yaw;
  if (way > 0) {
    const toGoing = wrapAngle(Math.atan2(-s.goes.x, -s.goes.z) - yaw);
    wanted = yaw + way * toGoing;
  }
  s.yaw = wrapAngle(s.yaw + wrapAngle(wanted - s.yaw) * partOf(LOOK.turnS));
}

function advance(
  s: Inner,
  hand: Hand,
  room: Room,
  settings: PuppetSettings,
): void {
  const { raw, soft } = s.hand;
  const upMps = (hand.at[1] - raw[1]) / H;
  s.hand.upMps += (upMps - s.hand.upMps) * partOf(JUMP.speedS);
  s.hand.raw = hand.at;
  s.hand.yaw = hand.yaw;
  const part = partOf(settings.softS);
  s.hand.soft = [0, 1, 2].map(
    (i) => soft[i]! + (hand.at[i]! - soft[i]!) * part,
  ) as unknown as Point;

  const [fromX, fromZ] = [s.x, s.z];
  if (s.flight === null) {
    // After a jump they are longer, until the hand is near again.
    const least = stringsOf(settings);
    s.strings = Math.max(
      least,
      Math.min(s.strings, s.hand.soft[1] - s.y + SPARE_M),
    );
    walk(s, room);
    s.readyS =
      pressedM(s) >= settings.duckM ? JUMP.readyS : Math.max(0, s.readyS - H);
    if (s.readyS > 0 && s.hand.upMps >= settings.jumpMps) {
      s.flight = { fromY: s.y, topY: s.y + JUMP.leastM };
      s.speedY = Math.sqrt(2 * GRAVITY * JUMP.leastM);
      s.readyS = 0;
      s.isHanging = false;
    }
  } else fly(s, s.flight, room);
  s.landing.ageS += H;
  look(s, fromX, fromZ);
}

function squashOf(s: Inner, { duckM, fullM }: PuppetSettings): number {
  const pressed = clamp01((pressedM(s) - duckM) / (fullM - duckM));
  const age = s.landing.ageS / LANDING.lastsS;
  const landed = age < 1 ? s.landing.depth * Math.sin(Math.PI * age) : 0;
  return Math.max(pressed, landed);
}

function stateOf(s: Inner, settings: PuppetSettings): PuppetState {
  let doing: Doing = "carried";
  if (s.flight !== null) doing = "flying";
  else if (pressedM(s) >= settings.duckM) doing = "ducked";
  else if (isOnGround(s)) doing = "standing";
  // In the air and on its way up it is where it should be.
  const hangs = s.flight === null && s.groundY !== null;
  const tooLow = hangs ? Math.max(0, s.hand.soft[1] - s.strings - s.y) : 0;
  return {
    feet: [s.x, s.y, s.z],
    ...{ groundY: s.groundY, isKnown: s.isKnown, doing, yaw: s.yaw },
    squash: squashOf(s, settings),
    strayM: Math.hypot(s.hand.soft[0] - s.x, tooLow, s.hand.soft[2] - s.z),
  };
}

const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
const mixPoints = (a: Point, b: Point, k: number): Point => [
  mix(a[0], b[0], k),
  mix(a[1], b[1], k),
  mix(a[2], b[2], k),
];

/** From `a` (0) to `b` (1). What cannot be between is that of `b`. */
export function mixStates(
  a: PuppetState,
  b: PuppetState,
  k: number,
): PuppetState {
  return {
    ...b,
    feet: mixPoints(a.feet, b.feet, k),
    yaw: wrapAngle(a.yaw + wrapAngle(b.yaw - a.yaw) * k),
    squash: mix(a.squash, b.squash, k),
    strayM: mix(a.strayM, b.strayM, k),
  };
}

/** One figure through one time in one room. */
export function createPuppetWalk(): PuppetWalk {
  let inner: Inner | null = null;
  let last: { readonly hand: Hand; readonly timeS: number } | null = null;
  /** The last two steps, and which one the later is. */
  let [before, now]: [PuppetState | null, PuppetState | null] = [null, null];
  let done = 0;
  let lastRoom: Room = EMPTY_ROOM;

  return {
    step(given, timeS, room, settings) {
      const hand = given ?? last?.hand ?? null;
      if (hand === null) return null;
      if (inner === null || last === null || timeS < last.timeS) {
        lastRoom = room;
        inner = begin(hand, stringsOf(settings));
        before = now = stateOf(inner, settings);
        done = Math.floor(timeS * STEPS_HZ);
        last = { hand, timeS };
        return now;
      }
      if (room !== lastRoom) comeOut(inner, lastRoom, room);
      lastRoom = room;
      const from = last;
      const gapS = timeS - from.timeS;
      const isLate = gapS > PAUSE_S;
      if (isLate) {
        // Where the hand was in between, and how fast, nobody saw.
        inner.hand.raw = hand.at;
        inner.hand.upMps = 0;
        inner.readyS = 0;
        // As if a frame had come just now.
        done = Math.max(done, Math.floor((timeS - PAUSE_S) * STEPS_HZ));
      }
      const until = Math.floor(timeS * STEPS_HZ);
      for (; done < until; done++) {
        const k = isLate
          ? 1
          : clamp01(((done + 1) * H - from.timeS) / Math.max(gapS, 1e-9));
        const at = mixPoints(from.hand.at, hand.at, k);
        const yaw = from.hand.yaw + wrapAngle(hand.yaw - from.hand.yaw) * k;
        advance(inner, { at, yaw }, room, settings);
        [before, now] = [now, stateOf(inner, settings)];
      }
      last = { hand, timeS };
      return mixStates(before!, now!, clamp01(timeS * STEPS_HZ - done));
    },
    reset() {
      inner = last = before = now = null;
    },
  };
}
