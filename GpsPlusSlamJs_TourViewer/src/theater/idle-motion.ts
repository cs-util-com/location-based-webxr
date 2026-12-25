/**
 * How a figure stands while nobody acts it: with the quiet moments of its own
 * takes, one after the other, and a breath. It depends on the scene's second
 * alone, so a moment looks the same however one comes to it.
 *
 * Sidecar: `idle-motion.ts.md`.
 */

import { Euler, Quaternion } from "three";
import { smoothstep } from "../smoothstep";
import type { PlacedFigure } from "./figure-place";
import {
  mixOffsets,
  turnsOf,
  type HeadOffset,
  type QuietStretch,
} from "./quiet-stretches";

/** One quiet moment goes over into the next one, seconds. Every stretch is
 *  longer than two of these. */
const BLEND_S = 1;
/** The head goes no further than this part of its height: the feet go with
 *  it, and a figure that stands does not slide. */
const SWAY_PART = 0.02;
const BREATH = {
  everyS: 4,
  /** Part of the head's height. */
  rise: 0.005,
  nodRad: 0.01,
} as const;

const LEVEL: HeadOffset = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };

/** The head at a second of the scene, about where the figure stands. */
export type Idle = (sceneS: number) => HeadOffset;

/** `stretch` with its movement, not its turns, made smaller where the head
 *  went too far. */
function calm(stretch: QuietStretch, mostM: number): QuietStretch {
  let farM = 0;
  for (let t = 0; t <= stretch.lengthS; t += 0.1) {
    const { x, y, z } = stretch.at(t);
    farM = Math.max(farM, Math.hypot(x, y, z));
  }
  const k = Math.min(1, mostM / Math.max(farM, 1e-6));
  return {
    ...stretch,
    at(t) {
      const o = stretch.at(t);
      return { ...o, x: o.x * k, y: o.y * k, z: o.z * k };
    },
  };
}

/** Plays `stretches` for a figure whose head is `headM` above its feet.
 *  Without any it only breathes, its head level. */
export function createIdle(
  stretches: readonly QuietStretch[],
  headM: number,
): Idle {
  const parts = stretches.map((one) => calm(one, SWAY_PART * headM));
  const turnS = parts.reduce((sum, { lengthS }) => sum + lengthS - BLEND_S, 0);

  function played(sceneS: number): HeadOffset {
    if (parts.length === 0) return LEVEL;
    let t = Math.max(0, sceneS) % turnS;
    let i = 0;
    while (i < parts.length - 1 && t >= parts[i]!.lengthS - BLEND_S) {
      t -= parts[i]!.lengthS - BLEND_S;
      i += 1;
    }
    const now = parts[i]!.at(t);
    if (t >= BLEND_S) return now;
    const last = parts.at(i - 1)!;
    const before = last.at(last.lengthS - BLEND_S + t);
    return mixOffsets(before, now, smoothstep(0, BLEND_S, t));
  }

  return (sceneS) => {
    const head = played(sceneS);
    const breath = (1 - Math.cos((2 * Math.PI * sceneS) / BREATH.everyS)) / 2;
    return {
      ...head,
      y: head.y + breath * BREATH.rise * headM,
      pitch: head.pitch + breath * BREATH.nodRad,
    };
  };
}

/** The figure `at` as it stands with its head at `offset`: on the same
 *  ground and turned the same way, but as upright as its actor stood. */
export function idleFrom(at: PlacedFigure, offset: HeadOffset): PlacedFigure {
  const { yaw } = turnsOf(at.head.rotation);
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const [x, y, z] = at.feet;
  const [headX, headY, headZ] = at.head.position;
  const q = new Quaternion().setFromEuler(
    new Euler(offset.pitch, yaw + offset.yaw, offset.roll, "YXZ"),
  );
  return {
    ...at,
    feet: [
      x + cos * offset.x + sin * offset.z,
      y,
      z - sin * offset.x + cos * offset.z,
    ],
    head: {
      position: [headX, headY + offset.y, headZ],
      rotation: [q.x, q.y, q.z, q.w],
    },
  };
}
