// One picture of the stage, painted from the ground up.

import { Backdrop } from "./backdrop";
import { Brush } from "./brush";
import type { Field } from "./field";
import { middleOf, toPark } from "./fit";
import { clamp, dist, V } from "./geometry";
import {
  paintFan,
  paintFootprints,
  paintRays,
  paintSheet,
  paintShift,
  paintTrack,
  paintWorldFrame,
} from "./ground";
import { paintNames } from "./names";
import { BENCH, THINGS } from "./park";
import { paintHandle } from "./person";
import { createPins } from "./pins";
import { FEW_AT, RING } from "./scenes";
import { GPS_RED, INK, WHITE, type Rect } from "./shapes";
import { Standing } from "./standing";
import type { Story } from "./story";
import type { View } from "./view";

interface Reader {
  /** Wants no motion. */
  isStill: () => boolean;
  /** Has already moved something. */
  isTouched: () => boolean;
}

const meets = (a: Rect, b: Rect) =>
  a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

export class Picture {
  readonly #canvas: HTMLCanvasElement;
  readonly #brush: Brush;
  readonly #reader: Reader;
  readonly #backdrop: Backdrop;
  readonly #standing: Standing;

  /** @throws {Error} when the browser gives the canvas no 2D context */
  constructor(canvas: HTMLCanvasElement, view: View, reader: Reader) {
    const c = canvas.getContext("2d");
    if (!c) {
      throw new Error("no 2D context");
    }
    this.#canvas = canvas;
    this.#reader = reader;
    this.#brush = new Brush(c, view);
    this.#backdrop = new Backdrop(this.#brush);
    const pin = createPins(this.#brush);
    this.#standing = new Standing(this.#brush, pin, reader.isStill);
  }

  /** Fits the canvas to the view after its size has changed. */
  resize(): void {
    const { w, h, ratio } = this.#brush.view;
    this.#canvas.width = Math.round(w * ratio);
    this.#canvas.height = Math.round(h * ratio);
    this.#backdrop.forget();
  }

  paint(story: Story, field: Field): void {
    const brush = this.#brush;
    const { c, view } = brush;
    const { layers } = story;
    view.pointAt(story.camera);
    c.setTransform(view.ratio, 0, 0, view.ratio, 0, 0);
    c.lineCap = c.lineJoin = "round";
    this.#backdrop.paint(story);
    this.#paintGround(story);
    this.#paintStanding(story, field);
    brush.faded(layers.ties, () => {
      for (const q of story.readings) {
        const end = view.at(toPark(q.local, story.pose), 0.3);
        brush.stroke([view.at(q, 0.4), end], INK, 1.5);
      }
    });
    if (layers.phone > 0.02) {
      paintTrack(brush, story);
    }
    const isStill = this.#reader.isStill();
    const pulse = clamp(story.since / 0.7, 0, 1);
    if (layers.dot > 0.5 && pulse < 1 && !isStill) {
      const wave = [`rgb(255 255 255 / ${1 - pulse})`, 3] as const;
      const r = (0.4 + pulse * 1.3) * view.enlarged;
      brush.hoop(story.shown, r, null, wave);
    }
    if (layers.rays > 0.02) {
      paintRays(brush, story, isStill);
    }
    this.#backdrop.melt();
    paintNames(brush, story, this.#reader.isTouched());
  }

  #paintGround(story: Story): void {
    const brush = this.#brush;
    const { layers, me, label, shown } = story;
    const { isWide } = brush.view;
    brush.faded(layers.world, () => paintWorldFrame(brush));
    brush.faded(layers.aura, () => {
      brush.hoop(label, 4.2, "rgb(220 52 18 / 24%)", [GPS_RED, 3]);
      const slat = V(BENCH.x - 0.3, BENCH.y + 0.6);
      brush.line([slat, label], INK, 3, [1, 8]);
    });
    brush.faded(layers.foot * 0.9, () => paintFootprints(brush, story));
    paintFan(brush, story);
    paintSheet(brush, story);
    paintShift(brush, story);
    brush.faded(layers.ahead, () => brush.line([me, label], INK, 4, [1, 10]));
    if (story.isNearGlass && dist(shown, me) > 12) {
      brush.faded(layers.rays, () => brush.line([me, shown], INK, 3, [1, 9]));
    }
    if (layers.mean > 0.02) {
      this.#paintMiddle(story);
    }
    brush.faded(layers.ring, () => {
      const wash = "rgb(220 52 18 / 12%)";
      brush.hoop(shown, RING, wash, [WHITE, isWide ? 8 : 6]);
      brush.hoop(shown, RING, null, [GPS_RED, isWide ? 4.5 : 3.5]);
    });
    const { isStill, isTouched } = this.#reader;
    const isCalm = isTouched() || isStill();
    const beat = isCalm ? 0.5 : 0.5 + 0.5 * Math.sin(story.t * 2.6);
    paintHandle(brush, me, story.isHeld, beat);
  }

  /** Lines from the stray reading to the mean, and a cross on the true spot. */
  #paintMiddle({ few, stray, layers }: Story): void {
    const brush = this.#brush;
    const { mean, median } = middleOf(few);
    brush.faded(layers.mean, () => {
      brush.line([median, mean], INK, 3, [1, 7]);
      brush.line([stray, mean], WHITE, 3, [1, 9]);
      brush.hoop(stray, 2.1, "rgb(255 255 255 / 45%)", [WHITE, 3]);
      const { x, y } = FEW_AT;
      for (const q of [-0.7, 0.7]) {
        brush.line([V(x - 0.7, y - q), V(x + 0.7, y + q)], INK, 4);
      }
    });
  }

  #paintStanding(story: Story, field: Field): void {
    const { c } = this.#brush;
    const { items, spots } = this.#standing;
    this.#standing.collect(story, field);
    // Trees and lamps that stand before any of them are painted again.
    for (const thing of THINGS) {
      if (thing.behind) {
        continue;
      }
      const bounds = this.#backdrop.boundsOf(thing);
      if (spots.some((spot) => meets(bounds, spot))) {
        const paint = () => this.#backdrop.again(thing);
        items.push({ depth: thing.depth, paint });
      }
    }
    items.sort((a, b) => a.depth - b.depth);
    c.save();
    c.beginPath();
    for (const [x0, y0, x1, y1] of spots) {
      c.rect(x0, y0, x1 - x0, y1 - y0);
    }
    c.clip();
    for (const { paint } of items) {
      paint();
    }
    c.restore();
  }
}
