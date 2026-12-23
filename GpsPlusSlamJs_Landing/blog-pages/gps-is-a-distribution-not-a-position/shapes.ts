// Simple solids, painted with a light from the left.

import { FLAT, TAU, type Lens, type Px } from "./geometry";

export type Ink = CanvasRenderingContext2D;
/** On the ground: x and y of one corner, then of the opposite one. */
export type Rect = readonly [x0: number, y0: number, x1: number, y1: number];
/** The colours of a lit top, a bright left side and a dark right side. */
export type Tones = readonly [top: string, left: string, right: string];

export const INK = "#101c3f";
export const WHITE = "#ffffff";
/** Everything GPS says. */
export const GPS_RED = "#dc3412";
/** Everything that is placed. */
export const AR_YELLOW = "#ffc91f";
export const SHADE = "rgb(16 28 63 / 24%)";
/** Light stone. */
export const MASONRY: Tones = [WHITE, "#e6edf8", "#b9c7e0"];

/** @param seam closes the gap that is left between two fills side by side */
export function poly(
  c: Ink,
  points: readonly Px[],
  fill: string,
  seam = true,
): void {
  c.beginPath();
  points.forEach((p, i) => (i ? c.lineTo(...p) : c.moveTo(...p)));
  c.closePath();
  c.fillStyle = fill;
  c.fill();
  if (!seam) {
    return;
  }
  c.strokeStyle = fill;
  c.lineWidth = 0.5;
  c.stroke();
}

export function box(
  c: Ink,
  lens: Lens,
  [x0, y0, x1, y1]: Rect,
  z0: number,
  z1: number,
  [top, left, right]: Tones,
): void {
  const a = (x: number, y: number, z: number) => lens.at(x, y, z);
  poly(c, [a(x0, y1, z0), a(x1, y1, z0), a(x1, y1, z1), a(x0, y1, z1)], left);
  poly(c, [a(x1, y1, z0), a(x1, y0, z0), a(x1, y0, z1), a(x1, y1, z1)], right);
  poly(c, [a(x0, y0, z1), a(x1, y0, z1), a(x1, y1, z1), a(x0, y1, z1)], top);
}

export function drum(
  c: Ink,
  lens: Lens,
  [x, y, r]: readonly [x: number, y: number, r: number],
  z0: number,
  z1: number,
  [top, left, right]: Tones,
): void {
  const [px, lo] = lens.at(x, y, z0);
  const hi = lens.at(x, y, z1)[1];
  const a = r * lens.s;
  const b = a * FLAT;
  c.fillStyle = left;
  c.beginPath();
  c.ellipse(px, lo, a, b, 0, Math.PI / 2, Math.PI);
  c.lineTo(px - a, hi);
  c.lineTo(px + 0.4, hi);
  c.lineTo(px + 0.4, lo + b);
  c.fill();
  c.fillStyle = right;
  c.beginPath();
  c.ellipse(px, lo, a, b, 0, Math.PI / 2, 0, true);
  c.lineTo(px + a, hi);
  c.lineTo(px, hi);
  c.fill();
  c.fillStyle = top;
  c.beginPath();
  c.ellipse(px, hi, a, b, 0, 0, TAU);
  c.fill();
}

/** A ball of `q` pixels; its lit part ends in one clean edge. */
export function ball(
  c: Ink,
  [px, py]: Px,
  q: number,
  [lit, dark]: readonly [string, string],
  round = false,
): void {
  c.fillStyle = dark;
  c.beginPath();
  c.arc(px, py, q, 0, TAU);
  c.fill();
  c.fillStyle = lit;
  c.beginPath();
  c.arc(px, py, q, Math.PI * 0.62, Math.PI * 1.72);
  if (round) {
    c.bezierCurveTo(
      px + q * 0.72,
      py - q * 0.1,
      px + q * 0.2,
      py + q * 0.72,
      px + q * Math.cos(Math.PI * 0.62),
      py + q * Math.sin(Math.PI * 0.62),
    );
  }
  c.fill();
}
