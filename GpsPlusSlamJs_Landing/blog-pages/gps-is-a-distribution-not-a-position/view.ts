// What of the park is seen, and where on the stage.

import {
  clamp,
  KX,
  KY,
  KZ,
  Lens,
  toGround,
  toPlan,
  V,
  type Point,
  type Px,
} from "./geometry";

export interface Area {
  x: number;
  y: number;
  w: number;
  h: number;
}

export class View {
  w = 0;
  h = 0;
  /** Pixels of the screen for one of the page. */
  ratio = 1;
  /** The text runs down the left of the stage instead of below it. */
  isWide = false;
  /** The part of the stage that no text covers. */
  free: Area = { x: 0, y: 0, w: 1, h: 1 };
  readonly lens = new Lens();

  /** @param textEnd where the text ends that covers a wide stage */
  resize(size: Pick<View, "w" | "h" | "ratio" | "isWide">, textEnd: number) {
    Object.assign(this, size);
    const { w, h } = size;
    const x = textEnd + 56;
    this.free = size.isWide
      ? { x, y: 76, w: w - x - 48, h: h - 172 }
      : { x: 14, y: 12, w: w - 28, h: h - 54 };
  }

  /** Points the lens at a place of the plan, `w` metres of it in view. */
  pointAt({ x, y, w }: { x: number; y: number; w: number }): void {
    const f = this.free;
    // The last scene shows the whole park.
    const whole = 1 - 0.24 * clamp((w - 47) / 19, 0, 1);
    const s = (Math.min(f.w, f.h * 1.12) / w) * whole;
    const c = toGround(V(x, y));
    this.lens.set(
      s,
      f.x + f.w / 2 - (c.x - c.y) * KX * s,
      f.y + f.h / 2 - ((c.x + c.y) * KY - 1.2 * KZ) * s,
    );
  }

  /** Where a place of the plan is drawn, `z` metres above it. */
  at(p: Point, z = 0): Px {
    return this.lens.atPlan(p, z);
  }

  /** The place of the plan that is drawn at a pixel. */
  planAt(x: number, y: number): Point {
    return toPlan(this.lens.ground(x, y));
  }

  /** The nearest place that no text and no edge covers. */
  inside(p: Point): Point {
    const f = this.free;
    const [x, y] = this.at(p);
    return this.planAt(
      clamp(x, f.x + 20, f.x + f.w - 20),
      clamp(y, f.y + 28, f.y + f.h - 26),
    );
  }

  /** Pixels of a metre for people and signs, which stay readable. */
  get big(): number {
    return Math.max(this.lens.s, this.isWide ? 22 : 18.5);
  }

  /** How much larger than the park people and signs are drawn. */
  get enlarged(): number {
    return this.big / this.lens.s;
  }
}
