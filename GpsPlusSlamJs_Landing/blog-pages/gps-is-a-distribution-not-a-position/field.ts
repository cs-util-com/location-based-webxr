// The field of small pins: holes at fixed places in the ground. Where the
// phone may be, pins rise; how high says how likely. Further out only dots are
// left.

import {
  clamp,
  KX,
  KY,
  KZ,
  mix,
  randomFrom,
  toGround,
  V,
  type Point,
} from "./geometry";
import { HALL } from "./park";
import type { Ease } from "./story";

interface Hole extends Point {
  /** A fixed chance between 0 and 1 that makes the field uneven. */
  luck: number;
  /** Height of its pin in metres, and how much of it is seen. */
  h: number;
  dot: number;
}

/** What the field shows just now. */
export interface FieldState {
  /** The reported point, and how far the readings scatter around it. */
  dot: Point;
  sigma: number;
  /** How far the field has opened, and how much of it is seen: 0 to 1. */
  bloom: number;
  cloud: number;
  me: Point;
  /** How much larger than the park the person is drawn. */
  enlarged: number;
}

/**
 * How high a pin may stand without hiding the person: nothing on the person's
 * own spot, and in front of it only up to the shoes.
 *
 * @param h the height it would like to have
 */
export function roomFor(
  p: Point,
  h: number,
  me: Point,
  enlarged: number,
): number {
  const [a, b] = [toGround(p), toGround(me)];
  const [dx, dy] = [a.x - b.x, a.y - b.y];
  const near = Math.hypot(dx, dy) / enlarged;
  const open = clamp((near - 0.9) / 0.5, 0, 1);
  const front = (dx + dy) * KY;
  if (front < 0) {
    return h * open;
  }
  const beside = Math.max(0, Math.abs(dx - dy) * KX - enlarged * 0.85);
  return Math.min(h * open, (front + beside * 3) / KZ + 0.25 * enlarged * open);
}

function drillHoles(): Hole[] {
  const { next } = randomFrom(5);
  const holes: Hole[] = [];
  for (let j = 0; j < 86; j++) {
    for (let i = 0; i < 84; i++) {
      const x = 14 + i + (j % 2) / 2 + (next() - 0.5) * 0.44;
      const y = 10 + j * 0.866 + (next() - 0.5) * 0.44;
      const luck = next();
      const isInHall =
        x > HALL.x - 0.4 &&
        x < HALL.x + HALL.w + 0.4 &&
        y > HALL.y - 0.4 &&
        y < HALL.y + HALL.h + 0.4;
      if (!isInHall) {
        holes.push({ ...V(x, y), luck, h: 0, dot: 0 });
      }
    }
  }
  return holes;
}

export class Field {
  /** The holes with something in them. */
  readonly up: Readonly<Hole>[] = [];
  readonly #holes = drillHoles();
  #h = 0;
  #dot = 0;

  step(state: FieldState, ease: Ease): void {
    const sigma = state.sigma * 0.95;
    const most = Math.min(4.2, 2.75 * state.enlarged) * state.cloud;
    const grow = ease(8);
    this.up.length = 0;
    for (const hole of this.#holes) {
      this.#ask(hole, state, sigma, most);
      hole.h = mix(hole.h, this.#h, grow);
      hole.dot = mix(hole.dot, this.#dot, grow);
      if (hole.dot > 0.04) {
        this.up.push(hole);
      } else {
        hole.h = hole.dot = 0;
      }
    }
  }

  /**
   * Leaves in `#h` and `#dot` what the pin of a hole should become. It is asked
   * for thousands of holes in each frame, so it returns no object.
   */
  #ask(
    q: Hole,
    { dot: center, bloom, cloud, me, enlarged }: FieldState,
    sigma: number,
    most: number,
  ): void {
    this.#h = 0;
    this.#dot = 0;
    const d =
      ((q.x - center.x) ** 2 + (q.y - center.y) ** 2) / (2 * sigma * sigma);
    if (d >= 6.5 || cloud <= 0.03) {
      return;
    }
    const isPin = d < 2.9;
    if (!isPin && q.luck >= Math.exp(2.1 - d) * 0.75) {
      return;
    }
    const free = roomFor(q, 9, me, enlarged);
    if (free < 0.05) {
      return;
    }
    // It starts at the reported point and spreads.
    this.#dot = clamp(bloom * 2.4 - d * 0.35 - q.luck * 0.3, 0, 1);
    if (isPin) {
      const height = most * Math.exp(-d) * (0.8 + q.luck * 0.4) * this.#dot;
      this.#h = Math.min(height, free);
    }
  }
}
