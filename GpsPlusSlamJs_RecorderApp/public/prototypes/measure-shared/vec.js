// Small vector maths on plain [x, y, z] arrays, in metres, with y up.

export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const size = (a) => Math.hypot(a[0], a[1], a[2]);
export const times = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
/** `a` plus `k` times `b`. */
export const plus = (a, b, k = 1) => [
  a[0] + b[0] * k,
  a[1] + b[1] * k,
  a[2] + b[2] * k,
];
export const unit = (a) => times(a, 1 / size(a));
export const distance = (a, b) => size(sub(a, b));
export const mean = (list) =>
  times(
    list.reduce((sum, p) => plus(sum, p), [0, 0, 0]),
    1 / list.length
  );
export const toDeg = (rad) => (rad * 180) / Math.PI;
export const toRad = (deg) => (deg * Math.PI) / 180;
/** The angle between two directions, exact for tiny angles too. */
export const angleDeg = (a, b) =>
  toDeg(Math.atan2(size(cross(a, b)), dot(a, b)));

// A symmetric 3x3 matrix is [xx, xy, xz, yy, yz, zz].

const det = ([xx, xy, xz, yy, yz, zz]) =>
  xx * (yy * zz - yz * yz) -
  xy * (xy * zz - yz * xz) +
  xz * (xy * yz - yy * xz);

/** The smallest and the largest eigenvalue. */
export function eigenRange(m) {
  const [xx, xy, xz, yy, yz, zz] = m;
  const q = (xx + yy + zz) / 3;
  const p = Math.sqrt(
    ((xx - q) ** 2 +
      (yy - q) ** 2 +
      (zz - q) ** 2 +
      2 * (xy * xy + xz * xz + yz * yz)) /
      6
  );
  if (p === 0) return { min: q, max: q };
  const b = [xx - q, xy, xz, yy - q, yz, zz - q].map((v) => v / p);
  const third = Math.acos(Math.max(-1, Math.min(1, det(b) / 2))) / 3;
  return {
    min: q + 2 * p * Math.cos(third + (2 * Math.PI) / 3),
    max: q + 2 * p * Math.cos(third),
  };
}

/** The direction of the smallest eigenvalue, or null when it has no single one. */
export function smallestAxis(m) {
  const { min, max } = eigenRange(m);
  const [xx, xy, xz, yy, yz, zz] = m;
  const a = [xx - min, xy, xz];
  const b = [xy, yy - min, yz];
  const c = [xz, yz, zz - min];
  const best = [cross(a, b), cross(a, c), cross(b, c)].reduce((x, y) =>
    size(y) > size(x) ? y : x
  );
  return size(best) > 1e-9 * max * max ? unit(best) : null;
}

/** Solves `m * x = b`. */
export function solveSymmetric(m, b) {
  const [xx, xy, xz, yy, yz, zz] = m;
  const d = det(m);
  const ixy = xz * yz - xy * zz;
  const ixz = xy * yz - xz * yy;
  const iyz = xy * xz - xx * yz;
  return [
    dot([yy * zz - yz * yz, ixy, ixz], b) / d,
    dot([ixy, xx * zz - xz * xz, iyz], b) / d,
    dot([ixz, iyz, xx * yy - xy * xy], b) / d,
  ];
}
