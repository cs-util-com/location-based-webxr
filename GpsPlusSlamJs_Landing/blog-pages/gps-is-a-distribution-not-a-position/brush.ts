// The strokes the scenes are drawn with, on the canvas of the stage.

import { clamp, FLAT, TAU, type Point, type Px } from "./geometry";
import { GPS_RED, INK, SHADE, WHITE, type Ink } from "./shapes";
import type { View } from "./view";

export const FONT = "Archivo, system-ui, sans-serif";

/** The colours of a name plate and its words. */
export type Plate = readonly [plate: string, words: string];
export const GPS: Plate = [GPS_RED, WHITE];
export const DARK: Plate = [INK, WHITE];
export const LIGHT: Plate = [WHITE, INK];

export class Brush {
  constructor(
    readonly c: Ink,
    readonly view: View,
  ) {}

  /** Paints with an opacity, and leaves the canvas opaque again. */
  faded(alpha: number, paint: () => void): void {
    if (alpha < 0.02) {
      return;
    }
    this.c.globalAlpha = Math.min(1, alpha);
    paint();
    this.c.globalAlpha = 1;
  }

  /** A line through places of the picture. */
  stroke(
    points: readonly Px[],
    color: string,
    width: number,
    dash?: readonly number[],
  ): void {
    const { c } = this;
    c.beginPath();
    points.forEach((p, i) => (i ? c.lineTo(...p) : c.moveTo(...p)));
    c.strokeStyle = color;
    c.lineWidth = width;
    if (dash) {
      c.setLineDash([...dash]);
    }
    c.stroke();
    if (dash) {
      c.setLineDash([]);
    }
  }

  /** A line through places of the plan. */
  line(
    points: readonly Point[],
    color: string,
    width: number,
    dash?: readonly number[],
  ): void {
    this.stroke(
      points.map((p) => this.view.at(p)),
      color,
      width,
      dash,
    );
  }

  disc([x, y]: Px, r: number, color: string): void {
    const { c } = this;
    c.beginPath();
    c.arc(x, y, r, 0, TAU);
    c.fillStyle = color;
    c.fill();
  }

  /** A circle of `r` metres on the ground. */
  hoop(
    p: Point,
    r: number,
    fill: string | null,
    edge?: readonly [color: string, width: number],
  ): void {
    const { c, view } = this;
    const [x, y] = view.at(p);
    const { s } = view.lens;
    c.beginPath();
    c.ellipse(x, y, r * s, r * s * FLAT, 0, 0, TAU);
    if (fill) {
      c.fillStyle = fill;
      c.fill();
    }
    if (edge) {
      [c.strokeStyle, c.lineWidth] = edge;
      c.stroke();
    }
  }

  footShade(x: number, y: number, r: number): void {
    const { c } = this;
    c.fillStyle = SHADE;
    c.beginPath();
    c.ellipse(x, y, r, r * FLAT, 0, 0, TAU);
    c.fill();
  }

  /**
   * A name on a small plate beside its thing, with a short leader, kept inside
   * the part of the stage that no text covers.
   *
   * @param by the way from the thing to the plate, in pixels
   */
  name(
    words: string,
    [px, py]: Px,
    [dx, dy]: Px,
    [plate, ink]: Plate,
    alpha: number,
    size?: number,
  ): void {
    this.faded(alpha, () => {
      const { c, view } = this;
      const f = view.free;
      const q = size ?? (view.isWide ? 16 : 13);
      c.font = `700 ${q}px ${FONT}`;
      const w = c.measureText(words).width + q * 1.1;
      const h = q * 1.7;
      const k = view.isWide ? 1.35 : 1;
      const x0 = px + dx * k - (dx < 0 ? w : dx > 0 ? 0 : w / 2);
      const x = clamp(x0, f.x, f.x + f.w - w);
      const y = clamp(py + dy * k - h / 2, f.y, f.y + f.h - h);
      const end: Px = [
        clamp(px, x + 6, x + w - 6),
        clamp(py, y + 2, y + h - 2),
      ];
      this.stroke([[px, py], end], plate, 2);
      c.beginPath();
      c.roundRect(x, y, w, h, 3);
      c.fillStyle = plate;
      c.fill();
      c.fillStyle = ink;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText(words, x + w / 2, y + h / 2 + q * 0.06);
    });
  }
}
