/**
 * A figure that was led, as it is seen: where its files say it was, looking
 * the way it went. Where they end too soon it is carried on, and what ends in
 * the air comes down.
 *
 * Sidecar: `led-figure.ts.md`.
 */

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { Quaternion, Vector3 } from "three";
import { smoothstep } from "../smoothstep";
import { mixPlaced, placeFigure, type PlacedFigure } from "./figure-place";
import type { FigureSize } from "./head-body-map";
import { interpolateLed, type LedFrame, type LedTrack } from "./led-track";
import { GRAVITY } from "./puppet-walk";

/** The way of a figure as far as its files hold it. */
export interface StoredLed {
  readonly track: LedTrack;
  /** Some of it is missing: from where it ends on the figure is carried. */
  readonly isShort: boolean;
}

const UP = new Vector3(0, 1, 0);
const ACROSS = new Vector3(1, 0, 0);

/** A full duck takes this part of the head's height. */
export const DUCK_PART = 0.4;
/** And lets the head look down by so much, radians. The body leans with a
 *  third of it. */
export const DUCK_LEAN = 0.6;

/** The head of `figure` as it is drawn: lower, and looking down in a duck. */
export function seenHead({ head, led }: PlacedFigure): Pose {
  if (!led?.squash) return head;
  const [x, y, z] = head.position;
  const lean = new Quaternion().setFromAxisAngle(
    ACROSS,
    -DUCK_LEAN * led.squash,
  );
  const q = new Quaternion(...head.rotation).multiply(lean);
  return {
    position: [x, y * (1 - DUCK_PART * led.squash), z],
    rotation: [q.x, q.y, q.z, q.w],
  };
}

/** Within this it stands up again from the squash of a landing, seconds. */
const RISE_S = 0.2;

/** `figure`, `s` seconds after nobody leads it any more: it falls onto the
 *  surface below it. Who was ducked stays so. */
export function letDown(figure: PlacedFigure, s: number): PlacedFigure {
  const { led, feet } = figure;
  if (led === undefined || s <= 0) return figure;
  const [x, y, z] = feet;
  const isDucked = led.doing === "ducked";
  return {
    ...figure,
    feet: [x, Math.max(Math.min(y, led.groundY), y - (GRAVITY * s * s) / 2), z],
    led: {
      ...led,
      squash: isDucked
        ? led.squash
        : led.squash * (1 - smoothstep(0, RISE_S, s)),
      doing: isDucked ? "ducked" : "standing",
    },
  };
}

/** The figure of a led `frame` whose head is `headM` above its feet. */
export function placedLed(
  { feet, yaw, ...led }: LedFrame,
  headM: number,
): PlacedFigure {
  // Without the nod of the phone: that points to where the figure goes.
  const q = new Quaternion().setFromAxisAngle(UP, yaw);
  return {
    feet,
    head: { position: [0, headM, 0], rotation: [q.x, q.y, q.z, q.w] },
    led,
  };
}

/** From where it was led to where it is carried, seconds. */
const TAKEN_S = 0.3;

/**
 * The figure of a take that was led by `led`, which has a frame: at each
 * second; where it is carried, with the phone at `phone` then. `recorded` is
 * where the phone was, whatever is corrected in how it moved.
 */
export function placeLed(
  { track, isShort }: StoredLed,
  size: FigureSize,
  recorded: (t: number) => Pose,
): (t: number, phone: Pose) => PlacedFigure {
  const ledAt = (t: number): PlacedFigure =>
    placedLed(interpolateLed(track, t)!, size.headM);
  if (!isShort) return ledAt;

  const endS = track.times.at(-1)!;
  const { feet, groundY } = track.frames.at(-1)!;
  const carry = placeFigure(recorded(endS), size, {
    surfaceY: groundY,
    startPoint: [feet[0], feet[2]],
  });
  return (t, phone) => {
    const s = t - endS;
    if (s <= 0) return ledAt(t);
    const carried: PlacedFigure = {
      ...carry(phone),
      // Of the surface that it was carried off, too: a take that goes on from
      // here begins on that one.
      led: { groundY, squash: 0, doing: "standing" },
    };
    if (s >= TAKEN_S) return carried;
    const falling = letDown(ledAt(endS), s);
    return mixPlaced(falling, carried, smoothstep(0, TAKEN_S, s));
  };
}
