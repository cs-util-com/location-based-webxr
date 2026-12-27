/**
 * Measures how a figure goes over a cut, sixty times a second, for
 * `src/theater/soft-cut.ts`: made-up recordings with any difference at the
 * cut, two other ways to go over it, and what an eye would see of each.
 */

import { Quaternion, Vector3 } from "three";
import {
  headingOf,
  mixPlaced,
  placeFigure,
  startPoint,
  type PlacedFigure,
} from "../theater/figure-place";
import type { FigureSize } from "../theater/head-body-map";
import { smoothstep } from "../smoothstep";
import { headPoseAt, type HeadMotion } from "../theater/synthetic-head-motion";

export type Moving = (t: number) => PlacedFigure;

export const KING: FigureSize = { sizeM: 1.7, headM: 1.36 };
export const SQUIRREL: FigureSize = { sizeM: 0.3, headM: 0.24 };
const UP = new Vector3(0, 1, 0);

/** A figure of `size` that is acted with `motion`. */
export function acted(motion: HeadMotion, size: FigureSize): Moving {
  const first = headPoseAt(motion, 0);
  const place = placeFigure(first, size, {
    surfaceY: 0,
    startPoint: startPoint(first, size.sizeM),
  });
  return (t) => place(headPoseAt(motion, t));
}

/** `moving` put so that at `atS` it is `awayM` beside `from` and turned
 *  `turnDeg` further. */
export function putBeside(
  moving: Moving,
  atS: number,
  from: PlacedFigure,
  awayM: number,
  turnDeg: number,
): Moving {
  const at = moving(atS);
  const turn =
    headingOf(from.head) + (turnDeg * Math.PI) / 180 - headingOf(at.head);
  const q = new Quaternion().setFromAxisAngle(UP, turn);
  return (t) => {
    const { feet, head } = moving(t);
    const way = new Vector3(
      feet[0] - at.feet[0],
      0,
      feet[2] - at.feet[2],
    ).applyQuaternion(q);
    const r = q.clone().multiply(new Quaternion(...head.rotation));
    return {
      feet: [
        from.feet[0] + 0.6 * awayM + way.x,
        feet[1],
        from.feet[2] + 0.8 * awayM + way.z,
      ],
      head: { position: head.position, rotation: [r.x, r.y, r.z, r.w] },
    };
  };
}

/** The second at which the recording of `spliced` goes on with `after`. */
export const BEHIND_S = 1000;

/** One recording: `before`, and much later `after`. */
export const spliced =
  (before: Moving, after: Moving): Moving =>
  (t) =>
    t < BEHIND_S / 2 ? before(t) : after(t - BEHIND_S);

/** Both movements are seen at once and go over into each other. */
export const crossFade =
  (before: Moving, after: Moving, a: number, b: number, lengthS: number) =>
  (s: number): PlacedFigure =>
    s < 0
      ? before(a + s)
      : s >= lengthS
        ? after(b + s)
        : mixPlaced(before(a + s), after(b + s), smoothstep(0, lengthS, s));

/** It stops, moves over to where it goes on, and waits there for its time. */
export const holdStill =
  (before: Moving, after: Moving, a: number, b: number, lengthS: number) =>
  (s: number): PlacedFigure =>
    s < 0
      ? before(a + s)
      : s >= lengthS
        ? after(b + s)
        : mixPlaced(before(a), after(b + lengthS), smoothstep(0, lengthS, s));

/** One recording: `before`, and from `fromS` on the actor goes over within
 *  `restS` to where `after` goes on. */
export const goesOver =
  (before: Moving, after: Moving, fromS: number, restS: number): Moving =>
  (t) =>
    holdStill(before, after, fromS, 0, restS)(t - fromS);

export interface Measured {
  /** The largest step between two pictures, metres and degrees. */
  stepM: number;
  stepDeg: number;
  /** The fastest and the hardest moment. */
  speed: number;
  turnSpeed: number;
  push: number;
  turnPush: number;
  /** How far the feet go beside what was acted, metres. */
  slideM: number;
}

const RATE_HZ = 60;

const angle = (a: PlacedFigure, b: PlacedFigure): number => {
  const [p, q] = [a, b].map(({ head }) => new Quaternion(...head.rotation));
  return (p!.angleTo(q!) * 180) / Math.PI;
};
const spin = (a: PlacedFigure, b: PlacedFigure): Vector3 => {
  const q = new Quaternion(...b.head.rotation).multiply(
    new Quaternion(...a.head.rotation).invert(),
  );
  if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
  const sin = Math.hypot(q.x, q.y, q.z);
  const k = sin === 0 ? 0 : (2 * Math.atan2(sin, q.w)) / sin;
  return new Vector3(q.x, q.y, q.z).multiplyScalar((k * 180) / Math.PI);
};
const move = (a: PlacedFigure, b: PlacedFigure): Vector3 =>
  new Vector3(
    b.feet[0] - a.feet[0],
    b.feet[1] + b.head.position[1] - a.feet[1] - a.head.position[1],
    b.feet[2] - a.feet[2],
  );

/** `seen` from `fromS` to `toS`, its second 0 the cut. `own` is what was acted
 *  behind it. */
export function measure(
  seen: Moving,
  own: Moving,
  fromS = -0.2,
  toS = 1.4,
): Measured {
  const m: Measured = {
    ...{ stepM: 0, stepDeg: 0, speed: 0, turnSpeed: 0 },
    ...{ push: 0, turnPush: 0, slideM: 0 },
  };
  // Half a picture off, as no picture falls on the very moment.
  const h = 1 / RATE_HZ;
  const at = (i: number): number => fromS + (i + 0.5) * h;
  const count = Math.round((toS - fromS) * RATE_HZ);
  let [last, lastMove, lastSpin] = [seen(at(0)), null, null] as [
    PlacedFigure,
    Vector3 | null,
    Vector3 | null,
  ];
  for (let i = 1; i <= count; i++) {
    const now = seen(at(i));
    const [moved, spun] = [move(last, now), spin(last, now)];
    m.stepM = Math.max(m.stepM, moved.length());
    m.stepDeg = Math.max(m.stepDeg, angle(last, now));
    if (lastMove && lastSpin) {
      const push = moved.clone().sub(lastMove).length() * RATE_HZ ** 2;
      const turnPush = spun.clone().sub(lastSpin).length() * RATE_HZ ** 2;
      m.push = Math.max(m.push, push);
      m.turnPush = Math.max(m.turnPush, turnPush);
    }
    if (at(i) > 0) {
      const acted_ = move(own(Math.max(0, at(i) - h)), own(at(i)));
      m.slideM += Math.hypot(moved.x - acted_.x, moved.z - acted_.z);
    }
    [last, lastMove, lastSpin] = [now, moved, spun];
  }
  m.speed = m.stepM * RATE_HZ;
  m.turnSpeed = m.stepDeg * RATE_HZ;
  return m;
}
