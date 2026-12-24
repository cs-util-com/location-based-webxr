// The room as plain numbers: what a figure can stand on. No pictures here.
// Metres; the camera looks along -Z, the floor is at 0.

/** Half the floor. */
export const FLOOR = Object.freeze({ x: 2.1, z: 2.1 });

/** Furniture tops: the middle of the top, and its size. */
export const TOPS = Object.freeze([
  Object.freeze({ name: "table", x: 0, z: -0.4, w: 0.95, d: 0.6, y: 0.48 }),
  Object.freeze({ name: "chair", x: 0.78, z: 0.3, w: 0.44, d: 0.44, y: 0.34 }),
  Object.freeze({ name: "sofa", x: 0.15, z: -1.42, w: 1.3, d: 0.46, y: 0.36 }),
]);

/** A figure's feet stay this far inside an edge. */
const EDGE_M = 0.07;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const isOver = (top, x, z) => Math.abs(x - top.x) <= top.w / 2 && Math.abs(z - top.z) <= top.d / 2;

/** The furniture top at (x, z), or null for the floor. */
export const topAt = (x, z) => TOPS.find((top) => isOver(top, x, z)) ?? null;

/** The height of what lies below (x, z). */
export const surfaceAt = (x, z) => topAt(x, z)?.y ?? 0;

/**
 * Where a figure dragged along a ray lands: on the first furniture the ray
 * meets, whose side counts as its top, or on the floor.
 * @param {{ x, y, z }} from
 * @param {{ x, y, z }} way the ray's direction
 * @returns {{ x, y, z } | null} null when the ray never comes down
 */
export function landing(from, way) {
  let best = null;
  for (const top of TOPS) {
    // The slab test on the block from the floor to the top.
    let near = 0;
    let far = Infinity;
    for (const [axis, lo, hi] of [
      ["x", top.x - top.w / 2, top.x + top.w / 2],
      ["y", 0, top.y],
      ["z", top.z - top.d / 2, top.z + top.d / 2],
    ]) {
      const a = (lo - from[axis]) / (way[axis] || 1e-9);
      const b = (hi - from[axis]) / (way[axis] || 1e-9);
      near = Math.max(near, Math.min(a, b));
      far = Math.min(far, Math.max(a, b));
    }
    if (near <= far && (!best || near < best.near)) best = { near, top };
  }
  if (best) {
    const { near, top } = best;
    return {
      x: clamp(from.x + near * way.x, top.x - top.w / 2 + EDGE_M, top.x + top.w / 2 - EDGE_M),
      y: top.y,
      z: clamp(from.z + near * way.z, top.z - top.d / 2 + EDGE_M, top.z + top.d / 2 - EDGE_M),
    };
  }
  if (way.y >= -1e-6) return null;
  const k = -from.y / way.y;
  return {
    x: clamp(from.x + k * way.x, EDGE_M - FLOOR.x, FLOOR.x - EDGE_M),
    y: 0,
    z: clamp(from.z + k * way.z, EDGE_M - FLOOR.z, FLOOR.z - EDGE_M),
  };
}
