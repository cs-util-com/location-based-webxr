// Which part of the body every cell of the picture belongs to. Each bone is a
// thick line; a cell belongs to the one it is nearest to INSIDE of the outline.
// Parts that move become layers of their own, the rest is the body.
import { cellAt, depthOf, spread, toCell, toLine } from "./ground.js";
import { LIMBS } from "./skeleton.js";

// Lengths are parts of the picture's height.
const THICK = { arm: [0.012, 0.045], leg: [0.02, 0.06], head: 0.8, trunk: 0.55, shoulder: 0.03 };
/** Of the way between the legs so much is solid under a robe. */
const ROBE = 0.6;
/** So far a part below goes on under the one above it. */
export const UNDER = 0.02;
/** The head is drawn over all but an arm in front of it. */
export const HEAD_ORDER = 2;

/** Whether one piece of cloth hangs around both legs. */
export function isRobe(ground, points) {
  const steps = 16;
  let closed = 0;
  for (let n = 1; n <= steps; n++) {
    const k = n / (steps + 1);
    const [a, b] = [points.hipR, points.hipL].map((hip, i) => {
      const foot = i ? points.footL : points.footR;
      return cellAt(ground, [hip[0] + (foot[0] - hip[0]) * k, hip[1] + (foot[1] - hip[1]) * k]);
    });
    // The two can be at other heights: along the line from one to the other.
    const [ax, ay, bx, by] = [a % ground.w, Math.floor(a / ground.w), b % ground.w, Math.floor(b / ground.w)];
    let clear = false;
    for (let s = 0; s <= 30; s++) clear ||= !ground.solid[Math.round(ay + ((by - ay) * s) / 30) * ground.w + Math.round(ax + ((bx - ax) * s) / 30)];
    if (!clear) closed += 1 / steps;
  }
  return closed >= ROBE;
}

/**
 * @param ground of `groundOf`
 * @param points all of them, of `pointsOf`
 * @param limbs `{ armR: { swings, front }, ... }`
 * @returns {{ robe: boolean, layers: { name: string, order: number }[],
 *   own: Record<string, Float32Array>, off: Record<string, Float32Array>,
 *   winner: string[], regions: string[] }} `own[layer]`: how far a cell lies
 *   inside of that layer, in parts of the height, below 0 outside. `off[limb]`:
 *   the same against the trunk alone. `winner[cell]` indexes `regions`
 */
export function partsOf(ground, points, limbs) {
  const { w, h, solid } = ground;
  const depth = depthOf(ground);
  const robe = isRobe(ground, points);
  const cell = Object.fromEntries(Object.entries(points).map(([name, p]) => [name, toCell(ground, p)]));
  const clip = (v, [least, most]) => Math.max(least * h, Math.min(most * h, v));
  /** How thick the figure is where the line runs: the thinnest third counts. */
  const along = (list) => {
    const seen = [];
    for (let n = 1; n < list.length; n++) for (let k = 0.2; k < 1; k += 0.1) seen.push(depth[cellAt(ground, list.slice(n - 1, n + 1).reduce((a, b) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]))]);
    return seen.sort((a, b) => a - b)[Math.floor(seen.length / 3)];
  };
  const lines = { trunk: [], head: [] };
  const half = Math.abs(cell.shoulderL[0] - cell.shoulderR[0]) / 2;
  const trunk = Math.max(0.03 * h, THICK.trunk * half);
  const top = [cell.neck[0], Math.min(cell.crotch[1], cell.neck[1] + trunk)];
  lines.trunk.push([top, cell.crotch, trunk], [cell.neck, cell.crotch, 0.02 * h]);
  for (const s of ["shoulderR", "shoulderL"]) lines.trunk.push([top, cell[s], THICK.shoulder * h]);
  const tall = cell.neck[1] - cell.crown[1];
  const wide = Math.min(0.45 * tall, THICK.head * depth[cellAt(ground, [points.neck[0], (points.neck[1] + points.crown[1]) / 2])]);
  lines.head.push([[cell.neck[0], cell.neck[1] - wide], [cell.crown[0], cell.crown[1] + wide], wide]);
  for (const [name, list] of Object.entries(LIMBS)) {
    if (robe && name.startsWith("leg")) continue;
    const thick = clip(0.75 * along(list.map((p) => points[p])), name.startsWith("leg") ? THICK.leg : THICK.arm);
    lines[name] = [1, 2].map((n) => [cell[list[n - 1]], cell[list[n]], thick]);
  }
  const regions = Object.keys(lines);
  const far = {};
  for (const name of regions) {
    const seeds = [];
    for (let i = 0; i < w * h; i++) {
      if (solid[i] && lines[name].some(([a, b, r]) => toLine((i % w) + 0.5, Math.floor(i / w) + 0.5, a, b) <= r)) seeds.push(i);
    }
    far[name] = spread(ground, seeds, (i) => solid[i] === 1).far;
  }
  // Sparks, and the clear ground around: like the nearest cell of the figure.
  const reached = [];
  for (let i = 0; i < w * h; i++) if (regions.some((name) => far[name][i] < Infinity)) reached.push(i);
  const { from } = spread(ground, reached, () => true);
  for (const name of regions) far[name] = far[name].map((_, i) => (from[i] < 0 ? h : Math.min(h, far[name][from[i]])));

  const moves = (name) => name === "head" || limbs[name]?.swings === true;
  const layers = [{ name: "body", order: 0, of: regions.filter((r) => !moves(r)) }];
  for (const name of regions.filter(moves)) {
    const { front } = limbs[name] ?? {};
    layers.push({ name, order: name === "head" ? HEAD_ORDER : name.startsWith("arm") ? (front ? 3 : -2) : front ? 1 : -1, of: [name] });
  }
  const own = {};
  const off = {};
  for (const { name, of } of layers) {
    const others = regions.filter((r) => !of.includes(r));
    own[name] = Float32Array.from({ length: w * h }, (_, i) => (Math.min(...others.map((r) => far[r][i])) - Math.min(...of.map((r) => far[r][i]))) / 2 / h);
  }
  for (const name of regions) off[name] = far[name].map((d, i) => (far.trunk[i] - d) / 2 / h);
  const winner = Uint8Array.from({ length: w * h }, (_, i) => regions.reduce((a, r, n) => (far[r][i] < far[regions[a]][i] ? n : a), 0));
  return { robe, layers: layers.sort((a, b) => a.order - b.order), own, off, winner, regions };
}
