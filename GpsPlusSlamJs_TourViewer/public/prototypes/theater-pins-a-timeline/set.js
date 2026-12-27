// The stage's ground plan: what a figure can stand on. No pictures here.
// Metres; x to the right, z towards the audience.

export const FLOOR = Object.freeze({ x: 0.1, z: -0.2, w: 4.4, d: 4 });
/** Each top a figure can stand on: the middle, the size and the height. */
export const TOPS = Object.freeze([
  Object.freeze({ name: "table", x: 0.05, z: -0.1, w: 1.2, d: 0.72, y: 0.62 }),
  Object.freeze({ name: "chair", x: 1.1, z: 0.05, w: 0.46, d: 0.46, y: 0.45 }),
  Object.freeze({ name: "sofa", x: 0.45, z: -1.5, w: 1.75, d: 0.8, y: 0.42 }),
]);
/** A figure put at an edge stands this far inside it. */
const EDGE_M = 0.05;

const inside = (box, x, z) => Math.abs(x - box.x) <= box.w / 2 && Math.abs(z - box.z) <= box.d / 2;

/** The top above the floor point (x, z), or null for the bare floor. */
export const topAt = (x, z) => TOPS.find((top) => inside(top, x, z)) ?? null;

/** The height of what is below (x, z). */
export const groundAt = (x, z) => topAt(x, z)?.y ?? 0;

const into = (v, middle, size) => Math.min(middle + size / 2 - EDGE_M, Math.max(middle - size / 2 + EDGE_M, v));

/** Where the ray meets a box that stands on the floor, as a distance, or
 *  null. `from` and `way` are `{ x, y, z }`. */
function reach(from, way, box) {
  let near = 0;
  let far = Infinity;
  const sides = { x: [box.x - box.w / 2, box.x + box.w / 2], y: [0, box.y], z: [box.z - box.d / 2, box.z + box.d / 2] };
  for (const axis of ["x", "y", "z"]) {
    const [lo, hi] = sides[axis];
    if (Math.abs(way[axis]) < 1e-9) {
      if (from[axis] < lo || from[axis] > hi) return null;
      continue;
    }
    const a = (lo - from[axis]) / way[axis];
    const b = (hi - from[axis]) / way[axis];
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  }
  return near <= far ? near : null;
}

/** Where a figure lands that is dragged along this ray: the first piece of
 *  furniture counts as its top, otherwise the floor, always inside the room.
 *  Null when the ray looks past the floor. */
export function landingOf(from, way) {
  const hits = TOPS.map((top) => ({ top, at: reach(from, way, top) })).filter((hit) => hit.at !== null);
  if (hits.length > 0) {
    const { top, at } = hits.reduce((a, b) => (b.at < a.at ? b : a));
    return { x: into(from.x + way.x * at, top.x, top.w), y: top.y, z: into(from.z + way.z * at, top.z, top.d) };
  }
  if (way.y >= -1e-6) return null;
  const at = -from.y / way.y;
  const x = into(from.x + way.x * at, FLOOR.x, FLOOR.w);
  const z = into(from.z + way.z * at, FLOOR.z, FLOOR.d);
  return { x, y: groundAt(x, z), z };
}
