/** Test-only: the drawn figures as pixels, for tests without a canvas. */

import {
  DRAWN_SIZE,
  type DrawnFigure,
  type Shape,
} from "../checks/theater-skeleton/drawn-figures";
import { toLine } from "../theater/figure-ground";
import type { Pixels } from "../theater/figure-picture";
import { drawn } from "./figure-pixels";

function has(shape: Shape, x: number, y: number): boolean {
  const { line } = shape;
  if (shape.is === "oval") {
    const [cx, cy] = shape.at;
    const [rx, ry] = [shape.rx + line / 2, shape.ry + line / 2];
    return ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
  }
  const { points } = shape;
  const near = (most: number, isClosed: boolean): boolean =>
    points.some((b, i) => {
      const a = i > 0 ? points[i - 1] : isClosed ? points.at(-1) : undefined;
      return a !== undefined && toLine([x, y], a, b) <= most;
    });
  if (shape.is === "limb") return near((shape.wide + line) / 2, false);
  let isIn = false;
  points.forEach(([bx, by], i) => {
    const [ax, ay] = points.at(i - 1)!;
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) {
      isIn = !isIn;
    }
  });
  return isIn || near(line / 2, true);
}

/** The outline of a drawn figure in its whole picture. */
export const pixelsOfDrawn = ({ shapes }: DrawnFigure): Pixels =>
  drawn(
    DRAWN_SIZE.w,
    DRAWN_SIZE.h,
    shapes.map(
      (shape) => (x: number, y: number) => has(shape, x + 0.5, y + 0.5),
    ),
  );

/** `picture` without the air around it, as a figure of the page is cut. */
export function cutTo(
  { data, width }: Pixels,
  box: {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
  },
): Pixels {
  const cut = new Uint8ClampedArray(box.w * box.h * 4);
  for (let y = 0; y < box.h; y++) {
    const from = ((box.y + y) * width + box.x) * 4;
    cut.set(data.subarray(from, from + box.w * 4), y * box.w * 4);
  }
  return { data: cut, width: box.w, height: box.h };
}
