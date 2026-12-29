/**
 * Lets a figure go over a cut in its recording so softly that nobody sees it.
 * What was recorded behind the cut plays from its start, and what the figure
 * differs by from where it was before the cut fades out, its speed included.
 *
 * Sidecar: `soft-cut.ts.md`.
 */

import { Quaternion, Vector3 } from "three";
import { wrapAngle } from "../angle-easing";
import { headingOf, ledOf, type PlacedFigure } from "./figure-place";
import { mouthOf } from "./voice-loudness";

/** What is left out of a recording, in its seconds: `fromS` is the last
 *  moment that is seen before it, `toS` the first one behind it. */
export interface Cut {
  readonly fromS: number;
  readonly toS: number;
}

/** A cut whose place fades out too, however far that is. */
export interface FadingCut extends Cut {
  /** So long nobody speaks behind it, seconds: a long way may take
   *  `PEAK` times as long, and no longer. */
  readonly quietS: number;
  /** When it begins to fade, by the clock with which the figure is asked for;
   *  `toS` unless given. */
  readonly atS?: number | undefined;
  /** By this second of that clock all is over. */
  readonly untilS?: number | undefined;
}

/** A stretch of a recording in which nobody speaks, in its seconds. */
export interface Silence {
  readonly fromS: number;
  readonly toS: number;
}

type PlacedAt = (t: number) => PlacedFigure | null;
/** The figure at the recorded second `t`. What fades does so by `clockS`,
 *  which goes on where the recording is held or slowed down; it is `t` unless
 *  given. */
type SeenAt = (t: number, clockS?: number) => PlacedFigure | null;

interface SoftCutSettings {
  /** The difference fades out within this, seconds. */
  readonly blendS: number;
  /** A larger turn takes longer: on its way it is this fast, radians a
   *  second. */
  readonly turnRate: number;
  /** But no longer than this, seconds. */
  readonly longestS: number;
  /** So much of a difference of place fades out, a part of the height of the
   *  head; by the rest all that follows is moved. */
  readonly slidePart: number;
  /** The same for a way that fades out whole, metres a second. */
  readonly wayRate: number;
  /** Speeds are taken over this time, seconds. */
  readonly speedS: number;
  /** Faster than this nobody is: the phone found its place again just then.
   *  Metres and radians a second. */
  readonly mostSpeed: number;
  readonly mostTurn: number;
}

const SOFT_CUT: SoftCutSettings = Object.freeze({
  blendS: 0.4,
  turnRate: 4,
  longestS: 1.2,
  slidePart: 0.07,
  wayRate: 1.2,
  speedS: 0.1,
  mostSpeed: 3,
  mostTurn: 12,
});

/** The fastest moment of what fades out is so many times its mean. */
const PEAK = 1.5;

const UP = new Vector3(0, 1, 0);

/** What a figure differs by from another one. */
interface Difference {
  /** Of the feet, then of the head above them, metres. */
  readonly place: readonly number[];
  /** About the vertical, radians. */
  readonly yaw: number;
  /** What is left then, about the head's own axes: an axis as long as the
   *  angle. */
  readonly tilt: readonly number[];
  /** Of the surface below it, metres, and of its squash: 0 for a figure that
   *  is not led, whose surface is at its feet. */
  readonly led: readonly [groundY: number, squash: number];
}

/** An axis as long as its angle, the short way. */
function axisOf(q: Quaternion): number[] {
  const sign = q.w < 0 ? -1 : 1;
  const sin = Math.hypot(q.x, q.y, q.z);
  if (sin === 0) return [0, 0, 0];
  const k = (sign * 2 * Math.atan2(sin, Math.abs(q.w))) / sin;
  return [q.x * k, q.y * k, q.z * k];
}

function turnOf(axis: readonly number[]): Quaternion {
  const [x, y, z] = axis as [number, number, number];
  const angle = Math.hypot(x, y, z);
  // One part of so little cannot be divided by it any more.
  if (angle < 1e-300) return new Quaternion();
  return new Quaternion().setFromAxisAngle(
    new Vector3(x, y, z).divideScalar(angle),
    angle,
  );
}

const placesOf = ({ feet, head }: PlacedFigure): number[] => [
  ...feet,
  ...head.position,
];

function ledDifference(
  from: PlacedFigure,
  to: PlacedFigure,
): Difference["led"] {
  if (!from.led && !to.led) return [0, 0];
  const [was, is] = [ledOf(from), ledOf(to)];
  return [was.groundY - is.groundY, was.squash - is.squash];
}

/** What has to be added to `to` so that it is where `from` is. */
function differenceOf(from: PlacedFigure, to: PlacedFigure): Difference {
  const there = placesOf(to);
  const yaw = wrapAngle(headingOf(from.head) - headingOf(to.head));
  const turned = new Quaternion()
    .setFromAxisAngle(UP, yaw)
    .multiply(new Quaternion(...to.head.rotation));
  return {
    place: placesOf(from).map((v, i) => v - there[i]!),
    yaw,
    tilt: axisOf(
      turned.invert().multiply(new Quaternion(...from.head.rotation)),
    ),
    led: ledDifference(from, to),
  };
}

/** `to` with `difference` added. */
function withDifference(
  to: PlacedFigure,
  { place, yaw, tilt, led }: Difference,
): PlacedFigure {
  const [x, y, z, headX, headY, headZ] = placesOf(to).map(
    (v, i) => v + place[i]!,
  ) as [number, number, number, number, number, number];
  const q = new Quaternion()
    .setFromAxisAngle(UP, yaw)
    .multiply(new Quaternion(...to.head.rotation))
    .multiply(turnOf(tilt));
  return {
    ...to,
    feet: [x, y, z],
    head: { position: [headX, headY, headZ], rotation: [q.x, q.y, q.z, q.w] },
    ...(to.led && {
      led: {
        ...to.led,
        groundY: to.led.groundY + led[0],
        squash: Math.min(1, Math.max(0, to.led.squash + led[1])),
      },
    }),
  };
}

/** What is left of a difference `x` that changes by `v` a second, `s` seconds
 *  after it began to fade: none from `lengthS` on, and it has stopped then. */
function faded(x: number, v: number, lengthS: number, s: number): number {
  if (s >= lengthS) return 0;
  const u = s / lengthS;
  return (1 - u) ** 2 * (x * (1 + 2 * u) + v * s);
}

/** How hard it is pushed while it fades: its acceleration squared, summed up
 *  over the time. */
const effort = (x: number, v: number, lengthS: number): number =>
  (4 * (3 * x * x + 3 * x * v * lengthS + (v * lengthS) ** 2)) / lengthS ** 3;

/** How a figure goes over from one moment to another. */
interface Crossing {
  /** By this is all moved that follows, metres to the right and back. */
  readonly shift: readonly [x: number, z: number];
  readonly first: Difference;
  /** What `first` changes by in a second. */
  readonly speed: Difference;
  /** How long the way and the turn take, seconds. */
  readonly wayS: number;
  readonly turnS: number;
}

const lengthOf = (v: readonly number[]): number => Math.hypot(...v);

/** A figure at a moment, and `speedS / 2` before and after it. */
type Around = readonly [
  before: PlacedFigure,
  at: PlacedFigure,
  after: PlacedFigure,
];

function around(placedAt: PlacedAt, t: number, speedS: number): Around | null {
  const [before, at, after] = [-0.5, 0, 0.5].map((part) =>
    placedAt(t + part * speedS),
  );
  return before && at && after ? [before, at, after] : null;
}

/** From `from`, where the figure is seen, to `to`. */
function crossingOf(
  from: Around,
  to: Around,
  headM: number,
  {
    blendS,
    turnRate,
    longestS,
    slidePart,
    wayRate,
    speedS,
    mostSpeed,
    mostTurn,
  }: SoftCutSettings,
  fading?: FadingCut,
): Crossing {
  const [before, now, after] = [0, 1, 2].map((i) =>
    differenceOf(from[i]!, to[i]!),
  ) as [Difference, Difference, Difference];
  const rate = (a: number, b: number): number => (a - b) / speedS;
  let place = now.place.map((_, i) => rate(after.place[i]!, before.place[i]!));
  if (lengthOf(place) > mostSpeed) place = place.map(() => 0);
  let yawRate = wrapAngle(after.yaw - before.yaw) / speedS;
  let tilt = now.tilt.map((_, i) => rate(after.tilt[i]!, before.tilt[i]!));
  if (Math.hypot(yawRate, ...tilt) > mostTurn) {
    yawRate = 0;
    tilt = tilt.map(() => 0);
  }
  const { quietS = 0, untilS = Infinity, toS = 0, atS = toS } = fading ?? {};
  const mostS = untilS - atS;
  const turnTime = (yaw: number): number =>
    Math.min(
      mostS,
      longestS,
      Math.max(
        blendS,
        (PEAK * Math.max(Math.abs(yaw), lengthOf(now.tilt))) / turnRate,
      ),
    );
  // Turned half round it goes on the way it was turning already.
  const other = now.yaw - Math.sign(now.yaw) * 2 * Math.PI;
  const costs = (yaw: number): number => effort(yaw, yawRate, turnTime(other));
  const yaw = costs(other) < costs(now.yaw) ? other : now.yaw;

  const [x, , z] = now.place as [number, number, number];
  const mostM = fading ? Infinity : slidePart * headM;
  const farM = Math.hypot(x, z);
  const moved = farM > mostM ? 1 - mostM / farM : 0;
  const shift = [moved * x, moved * z] as const;
  // Within the quiet and half as long again it is no faster than all that
  // was left out would be when it was hurried through instead.
  const wayTime = PEAK * Math.min(quietS, lengthOf(now.place) / wayRate);
  return {
    shift,
    first: {
      ...now,
      yaw,
      place: now.place.map((v, i) =>
        i === 0 ? v - shift[0] : i === 2 ? v - shift[1] : v,
      ),
    },
    speed: { place, yaw: yawRate, tilt, led: [0, 0] },
    wayS: Math.min(mostS, Math.max(blendS, wayTime)),
    turnS: turnTime(yaw),
  };
}

/**
 * `placedAt` with its `cuts`: the same recorded seconds, to be asked for all
 * but those that are left out, with the clock beside them when that is another
 * one. Each cut begins behind the one before.
 * Without any it is `placedAt` itself. Behind a `FadingCut` nothing is moved
 * for good.
 */
export function softCuts(
  placedAt: PlacedAt,
  cuts: readonly (Cut | FadingCut)[],
  headM: number,
  settings: Partial<SoftCutSettings> = {},
): SeenAt {
  const how = { ...SOFT_CUT, ...settings };
  const real = cuts.filter(({ fromS, toS }) => toS > fromS);
  if (real.length === 0) return placedAt;
  const made: {
    readonly toS: number;
    readonly atS: number;
    readonly crossing: Crossing | null;
  }[] = [];

  /** The figure at `t`, behind the first `count` cuts. */
  function seenBehind(
    count: number,
    t: number,
    clockS: number,
  ): PlacedFigure | null {
    const figure = placedAt(t);
    const last = made[count - 1];
    if (figure === null || !last?.crossing) return figure;
    const { shift, first, speed, wayS, turnS } = last.crossing;
    const s = Math.max(0, clockS - last.atS);
    if (s >= Math.max(wayS, turnS)) {
      if (shift[0] === 0 && shift[1] === 0) return figure;
      const [x, y, z] = figure.feet;
      return { ...figure, feet: [x + shift[0], y, z + shift[1]] };
    }
    const place = first.place.map((v, i) => faded(v, speed.place[i]!, wayS, s));
    place[0]! += shift[0];
    place[2]! += shift[1];
    return withDifference(figure, {
      place,
      yaw: faded(first.yaw, speed.yaw, turnS, s),
      tilt: first.tilt.map((v, i) => faded(v, speed.tilt[i]!, turnS, s)),
      led: [
        faded(first.led[0], speed.led[0], wayS, s),
        faded(first.led[1], speed.led[1], wayS, s),
      ],
    });
  }

  for (const [i, cut] of real.entries()) {
    const { fromS, toS } = cut;
    const fading = "quietS" in cut ? cut : undefined;
    const atS = fading?.atS ?? toS;
    // What the clock is ahead of the recording at `fromS`.
    const aheadS = fading?.atS === undefined ? 0 : atS - fromS;
    const from = around((t) => seenBehind(i, t, t + aheadS), fromS, how.speedS);
    const to = around(placedAt, toS, how.speedS);
    const crossing = from && to && crossingOf(from, to, headM, how, fading);
    made.push({ toS, atS, crossing });
  }
  return (t, clockS = t) => {
    let count = 0;
    while (count < made.length && t >= made[count]!.toS) count += 1;
    return seenBehind(count, t, clockS);
  };
}

/** How a good place for a cut is looked for. */
interface CutSearch extends SoftCutSettings {
  /** How long nobody may speak at the cut, seconds: as near to `pauseS` as
   *  the movement lets it, and no further from it than `spareS`. */
  readonly pauseS: number;
  readonly spareS: number;
  /** Both moments are tried this often, seconds. */
  readonly stepS: number;
  /** A turn by one radian is as much as a way of this part of the height of
   *  the head. */
  readonly turnPart: number;
}

const CUT_SEARCH: CutSearch = Object.freeze({
  ...SOFT_CUT,
  pauseS: 0.4,
  spareS: 0.1,
  stepS: 0.02,
  turnPart: 0.17,
});

/** The moments from `fromS` to `toS`, both of them too. */
function moments({ fromS, toS }: Silence, stepS: number): number[] {
  const count = Math.max(0, Math.floor((toS - fromS) / stepS + 1e-9));
  const all = Array.from({ length: count + 1 }, (_, i) =>
    Math.min(toS, fromS + i * stepS),
  );
  if (toS - all.at(-1)! > 1e-9) all.push(toS);
  return all;
}

/**
 * Where to cut between two sentences: `before` is the silence after the last
 * one that is kept, `after` the one before the first one that is kept again.
 * The two moments at which the figure stands and moves most alike, with what
 * is left of both silences about `pauseS` long; when they are too short for
 * that all of them is left. `null` when a silence ends before it begins.
 */
export function chooseCut(
  placedAt: PlacedAt,
  before: Silence,
  after: Silence,
  headM: number,
  settings: Partial<CutSearch> = {},
): Cut | null {
  const how = { ...CUT_SEARCH, ...settings };
  const { pauseS, spareS, stepS, speedS, turnPart } = how;
  if (!(before.toS >= before.fromS && after.toS >= after.fromS)) return null;
  const wholeS = before.toS - before.fromS + (after.toS - after.fromS);
  const wantedS = Math.min(pauseS, wholeS);
  const spare = Math.max(spareS, stepS / 2) + 1e-9;
  const whole = { ...how, slidePart: Infinity };
  /** How hard the figure is pushed when it goes over from the one to the
   *  other. */
  function costOf(from: Around, to: Around): number {
    const { first, speed, turnS } = crossingOf(from, to, headM, whole);
    const sum = (
      a: readonly number[],
      b: readonly number[],
      s: number,
    ): number => a.reduce((total, v, i) => total + effort(v, b[i]!, s), 0);
    const turn = sum(
      [first.yaw, ...first.tilt],
      [speed.yaw, ...speed.tilt],
      turnS,
    );
    const place = sum(first.place, speed.place, how.blendS);
    return place / headM ** 2 + turnPart ** 2 * turn;
  }
  const ends = moments(before, stepS);
  const begins = moments(after, stepS);
  const lefts = ends.map((t) => around(placedAt, t, speedS));
  const comes = begins.map((t) => around(placedAt, t, speedS));
  let best: Cut | null = null;
  let least = Infinity;
  for (const [i, fromS] of ends.entries()) {
    for (const [j, toS] of begins.entries()) {
      const restS = after.toS - toS;
      const offS = Math.abs(fromS - before.fromS + restS - wantedS);
      if (offS > spare) continue;
      const [left, come] = [lefts[i], comes[j]];
      // Of two that are as good the one with the wanted pause; the last ones
      // are those where nobody knows how the figure stands.
      const cost = 1e-6 * offS + (left && come ? costOf(left, come) : 1e6);
      if (cost < least) {
        least = cost;
        best = { fromS, toS };
      }
    }
  }
  return best;
}

/** How often the voice is asked for, seconds. */
const VOICE_STEP_S = 0.02;

/**
 * The silence around `t`, at most `mostS` to each side; `loudnessAt` is the
 * voice from 0 to 1. `nearS` before a word and after one belong to it: the
 * breath, and the end of its last sound. `null` when somebody speaks at `t`.
 */
export function silenceAround(
  loudnessAt: (t: number) => number,
  t: number,
  { mostS = 1.5, nearS = 0.06 } = {},
): Silence | null {
  const isSilent = (at: number): boolean => mouthOf(loudnessAt(at)) === "idle";
  if (!isSilent(t)) return null;
  const reach = (way: 1 | -1): number => {
    const steps = Math.ceil(mostS / VOICE_STEP_S);
    for (let i = 1; i <= steps; i++) {
      if (!isSilent(t + way * i * VOICE_STEP_S))
        return Math.max(0, (i - 1) * VOICE_STEP_S - nearS);
    }
    return mostS;
  };
  return { fromS: t - reach(-1), toS: t + reach(1) };
}
