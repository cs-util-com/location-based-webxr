// Drawing with plain projection: flat shapes that stand in the place.
import { QR, QUIET, runs, SHEET } from "./code";
import type { Now, P2, P3 } from "./place";

export const INK = "#0b0b0b";
export const SPOT = "#ff5a00";
export const FLOOR = "#f0f0ed";

export interface Camera {
  /** Height of the eye; without one every top is seen from above. */
  eye?: number;
  /** Where a point is on the screen, or `null` when it is behind the eye. */
  p: (at: P3) => P2 | null;
  /** Whether a side at (x, y) that faces (nx, ny) is seen from the front. */
  sees: (nx: number, ny: number, x: number, y: number) => boolean;
}

/** The reader's view: no perspective, so a metre is the same everywhere. */
export interface FlatCamera extends Camera {
  p: (at: P3) => P2;
  /** Order of drawing: larger is nearer. */
  near: (x: number, y: number) => number;
}

export interface Screen {
  width: number;
  height: number;
  /** Pixels per metre. */
  scale: number;
}

export function flatCamera(now: Now, screen: Screen): FlatCamera {
  const { width, height, scale } = screen;
  const [c, n] = [Math.cos(now.az), Math.sin(now.az)];
  const [sin, cos] = [Math.sin(now.el), Math.cos(now.el)];
  const near = (x: number, y: number): number => y * c - x * n;
  return {
    p([x, y, z]) {
      const dx = x - now.x;
      const dy = y - now.y;
      return [
        width / 2 + scale * (dx * c + dy * n),
        height * 0.52 + scale * (near(dx, dy) * sin - (z - now.z) * cos),
      ];
    },
    sees: (nx, ny) => near(nx, ny) > 0.001,
    near,
  };
}

export interface Look {
  fill?: string;
  stroke?: string;
  width?: number;
}

export function polygon(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  points: readonly P3[],
  { fill, stroke, width = 1 }: Look,
): void {
  const seen = points.map(cam.p).filter((q) => q !== null);
  if (seen.length < points.length) {
    return;
  }
  ctx.beginPath();
  for (const q of seen) {
    ctx.lineTo(q[0], q[1]);
  }
  ctx.closePath();
  if (fill !== undefined) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke !== undefined) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}

/** The corners of a rectangle on the ground. */
export function rectangle(
  x: number,
  y: number,
  w: number,
  d: number,
  turn = 0,
): P2[] {
  const [c, n] = [Math.cos(turn), Math.sin(turn)];
  return [
    [-0.5, -0.5],
    [0.5, -0.5],
    [0.5, 0.5],
    [-0.5, 0.5],
  ].map(([a = 0, b = 0]) => [
    x + a * w * c - b * d * n,
    y + a * w * n + b * d * c,
  ]);
}

export const atHeight = (points: readonly P2[], z: number): P3[] =>
  points.map(([x, y]) => [x, y, z]);

/** Each side of a polygon: a corner and the next one. */
export const sides = (points: readonly P2[]): [P2, P2][] =>
  points.map((a, i) => [a, points[(i + 1) % points.length] ?? a]);

export interface Box {
  x: number;
  y: number;
  z: number;
  w: number;
  d: number;
  h: number;
  turn?: number;
  /** Colours of the top, the front and the sides. */
  tones: readonly [string, string, string];
}

/** A box shows its lit top and the sides that face the viewer. */
export function box(ctx: CanvasRenderingContext2D, cam: Camera, b: Box): void {
  const base = rectangle(b.x, b.y, b.w, b.d, b.turn);
  const top = b.z + b.h;
  for (const [i, [from, to]] of sides(base).entries()) {
    const mid: P2 = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
    if (cam.sees(to[1] - from[1], from[0] - to[0], ...mid)) {
      polygon(
        ctx,
        cam,
        [...atHeight([from, to], b.z), ...atHeight([to, from], top)],
        { fill: b.tones[i % 2 ? 2 : 1] },
      );
    }
  }
  if (cam.eye === undefined || cam.eye > top) {
    polygon(ctx, cam, atHeight(base, top), { fill: b.tones[0] });
  }
}

/** The printed code, upright, with its middle at `at`. */
export function print(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  at: P3,
  size: number,
): void {
  const place = (u: number, v: number): P3 => [
    at[0] + (u / SHEET - 0.5) * size,
    at[1],
    at[2] + (0.5 - v / SHEET) * size,
  ];
  polygon(
    ctx,
    cam,
    [place(0, 0), place(SHEET, 0), place(SHEET, SHEET), place(0, SHEET)],
    { fill: "#fff" },
  );
  ctx.fillStyle = INK;
  ctx.beginPath();
  for (const [r, row] of QR.entries()) {
    const y = r + QUIET;
    for (const [a, b] of runs(row)) {
      const [from, to] = [a + QUIET, b + QUIET];
      // A little taller than its row, so that no light line shows between two.
      const corners = [
        place(from, y),
        place(to, y),
        place(to, y + 1.04),
        place(from, y + 1.04),
      ].map(cam.p);
      for (const [i, q] of corners.entries()) {
        if (!q) {
          return;
        }
        if (i === 0) {
          ctx.moveTo(q[0], q[1]);
        } else {
          ctx.lineTo(q[0], q[1]);
        }
      }
      ctx.closePath();
    }
  }
  ctx.fill();
}
