// A figure's picture as a coarse grid, and distances measured INSIDE of its
// outline: from the hand to the hip the way goes through the arm, never across
// the gap beside it. Plain numbers, no page.

const SOLID = 127;
/** Rows of the grid. A gap narrower than one of them is closed. */
export const ROWS = 240;
const ASIDE = [1, -1, 0, 0, 1, -1, 1, -1];
const DOWN = [0, 0, 1, -1, 1, 1, -1, -1];

/**
 * @param {{ data: ArrayLike<number>, width: number, height: number }} pixels
 * @returns {{ w: number, h: number, solid: Uint8Array }} a cell is solid when
 *   the pixel in its middle is
 */
export function groundOf({ data, width, height }, rows = ROWS) {
  const h = Math.min(rows, height);
  const w = Math.max(1, Math.round((width * h) / height));
  const solid = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = Math.floor(((y + 0.5) * height) / h) * width;
    for (let x = 0; x < w; x++) solid[y * w + x] = data[(row + Math.floor(((x + 0.5) * width) / w)) * 4 + 3] > SOLID ? 1 : 0;
  }
  return { w, h, solid };
}

/** From the cells `seeds` to every cell that `isOpen`, in cells; `Infinity`
 *  where no way leads. `from[i]` is the seed the way began at. */
export function spread({ w, h }, seeds, isOpen) {
  const far = new Float32Array(w * h).fill(Infinity);
  const from = new Int32Array(w * h).fill(-1);
  // Cells by their whole distance: no step is shorter than 1, so the cells of
  // one ring never shorten each other's way.
  const rings = [[...seeds]];
  const done = new Float32Array(w * h).fill(-1);
  for (const i of rings[0]) {
    far[i] = 0;
    from[i] = i;
  }
  for (let ring = 0; ring < rings.length; ring++) {
    for (const i of rings[ring] ?? []) {
      const d = far[i];
      if (Math.floor(d) !== ring || done[i] === d) continue;
      done[i] = d;
      const x = i % w;
      const y = (i - x) / w;
      for (let k = 0; k < 8; k++) {
        const nx = x + ASIDE[k];
        const ny = y + DOWN[k];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const n = ny * w + nx;
        const next = Math.fround(d + (k < 4 ? 1 : Math.SQRT2));
        if (next >= far[n] || !isOpen(n)) continue;
        far[n] = next;
        from[n] = from[i];
        (rings[Math.floor(far[n])] ??= []).push(n);
      }
    }
  }
  return { far, from };
}

/** How deep every solid cell lies inside of the outline, in cells. */
export function depthOf(ground) {
  const { w, h, solid } = ground;
  if (ground.depth) return ground.depth;
  const seeds = [];
  for (let i = 0; i < w * h; i++) {
    const x = i % w;
    if (!solid[i] || x === 0 || x === w - 1 || i < w || i >= w * (h - 1)) seeds.push(i);
  }
  ground.depth = spread(ground, seeds, (i) => solid[i] === 1).far;
  return ground.depth;
}

/** Points are parts of the picture's height: x from its middle, y from its
 *  top. These two change between them and the grid. */
export const toCell = ({ w, h }, [x, y]) => [x * h + w / 2, y * h];
export const toPoint = ({ w, h }, x, y) => [(x - w / 2) / h, y / h];
/** The number of the cell at a point; the nearest one from outside. */
export function cellAt(ground, point) {
  const [x, y] = toCell(ground, point);
  const clip = (v, n) => Math.max(0, Math.min(n - 1, Math.floor(v)));
  return clip(y, ground.h) * ground.w + clip(x, ground.w);
}

/** How far a place is from the line between two others. */
export function toLine(px, py, [ax, ay], [bx, by]) {
  const [dx, dy] = [bx - ax, by - ay];
  const k = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - ax - k * dx, py - ay - k * dy);
}
