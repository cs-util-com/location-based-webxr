// How the first scene looks at the room, in one place, so that the test of the
// sweep sees exactly what the reader sees.

import type { Grid } from "./physics";
import type { RoomView } from "./stage";
import type { Reading } from "./sweep";

/** Two readings make a cube: one alone could be nonsense. */
const ENOUGH = 2;

/** Points the camera for a stage of `w` by `h` pixels. */
export function frameScan(view: RoomView, w: number, h: number): void {
  const aspect = w / h;
  const wide = aspect > 1.3;
  view.frame(
    wide
      ? { at: [-0.12, 0.8, -0.1], w: 4.7, h: 3.8, pitch: 0.4 }
      : { at: [0, 0.9, 0], w: 4.75, h: 3.9, pitch: 0.46 },
    aspect,
  );
  // On a wide stage the words stand beside the room, not on it.
  view.shift(wide ? 0.055 : 0, 0, w, h);
}

/** The cubes that can be seen from here at all: the 100 % of the counter. */
export function visibleCubes(view: RoomView, grid: Grid): Set<number> {
  const cubes = new Set<number>();
  const n = 90;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const ray = view.ray((i + 0.5) / n, (j + 0.5) / n);
      cubes.add(grid.cubeSeen(view.eye, ray));
    }
  }
  cubes.delete(-1);
  return cubes;
}

/**
 * Reads the depth at random points of an area around one point; `w` and `h`
 * are the size of that area as a share of the picture. Returns the cubes that
 * have just become known.
 */
export function readAround(
  view: RoomView,
  grid: Grid,
  random: () => number,
  { u, v, rays }: Reading,
  { w, h }: { w: number; h: number },
): number[] {
  const found: number[] = [];
  const { eye } = view;
  for (let k = 0; k < rays; k++) {
    const ray = view.ray(u + (random() - 0.5) * w, v + (random() - 0.5) * h);
    const i = grid.addReading(eye, ray);
    if (i >= 0 && grid.hits[i] === ENOUGH) {
      found.push(i);
    }
  }
  return found;
}

/** How much of `visible` is scanned, in whole percent. */
export function knownShare(visible: ReadonlySet<number>, grid: Grid): number {
  let known = 0;
  for (const i of visible) {
    known += grid.hits[i]! >= ENOUGH ? 1 : 0;
  }
  return visible.size && Math.round((100 * known) / visible.size);
}
