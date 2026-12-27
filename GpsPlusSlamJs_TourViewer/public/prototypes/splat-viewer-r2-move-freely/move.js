/**
 * Moving freely, without a page: poses, steps and what a tap points at.
 * A pose is { p: [x, y, z], yaw, pitch }; yaw 0 looks along -z, positive to
 * the left; the horizon is always level.
 */
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
export const MOST_PITCH = 1.45;

/** The way the pose looks, its right and straight up. */
export function axesOf({ yaw, pitch }) {
  const flat = Math.cos(pitch);
  return {
    ahead: [-Math.sin(yaw) * flat, Math.sin(pitch), -Math.cos(yaw) * flat],
    right: [Math.cos(yaw), 0, -Math.sin(yaw)],
  };
}

/** Moved by metres ahead, to the right and up; ahead is where one looks. */
export function moved(pose, { ahead = 0, right = 0, up = 0 }) {
  const axes = axesOf(pose);
  return {
    ...pose,
    p: pose.p.map((v, i) => v + axes.ahead[i] * ahead + axes.right[i] * right + (i === 1 ? up : 0)),
  };
}

export const turned = (pose, yaw, pitch) => ({
  ...pose,
  yaw: pose.yaw + yaw,
  pitch: clamp(pose.pitch + pitch, -MOST_PITCH, MOST_PITCH),
});

/** Turned round a point `far` metres ahead, which stays where it is. */
export function turnedRound(pose, far, yaw, pitch) {
  const pivot = moved(pose, { ahead: far }).p;
  return moved({ ...turned(pose, yaw, pitch), p: pivot }, { ahead: -far });
}

/** Kept within `most` metres of the middle, so that nobody gets lost. */
export function kept(pose, middle, most) {
  const off = pose.p.map((v, i) => v - middle[i]);
  const far = Math.hypot(...off);
  return far <= most ? pose : { ...pose, p: middle.map((m, i) => m + (off[i] * most) / far) };
}

/** Where the splats are, from the PLY: at most `most` of the solid ones. */
export function pointsOf(ply, most = 60_000) {
  const head = new TextDecoder('latin1').decode(new Uint8Array(ply, 0, Math.min(8192, ply.byteLength)));
  const end = head.indexOf('end_header\n') + 'end_header\n'.length;
  const lines = head.slice(0, end).split('\n');
  const count = Number(lines.find((l) => l.startsWith('element vertex'))?.split(' ')[2]);
  const names = lines.filter((l) => l.startsWith('property ')).map((l) => l.split(' ').at(-1));
  // The trainer saves floats only, so a splat is four bytes for each name.
  const row = names.length * 4;
  const at = ['x', 'y', 'z', 'opacity'].map((n) => names.indexOf(n) * 4);
  const view = new DataView(ply, end);
  const points = [];
  for (let i = 0, step = Math.max(1, Math.ceil(count / most)); i < count; i += step) {
    const [x, y, z, solid] = at.map((o) => view.getFloat32(i * row + o, true));
    if (solid > -0.8) points.push([x, y, z]);
  }
  return { count, points };
}

/** The middle of the splats and how far most of them reach; a few far away
 *  do not count. */
export function reachOf(points) {
  const middle = [0, 1, 2].map((k) => points.map((p) => p[k]).sort((a, b) => a - b)[points.length >> 1] ?? 0);
  const far = points.map((p) => Math.hypot(...p.map((v, i) => v - middle[i]))).sort((a, b) => a - b);
  return { middle, far: far[Math.floor(far.length * 0.9)] ?? 5 };
}

/** How far away the thing is that a ray meets; null for nothing. `way` has
 *  length 1. A few single splats that float in the air do not stop it. */
export function hitBy(points, from, way) {
  const met = [];
  for (const p of points) {
    const off = p.map((v, i) => v - from[i]);
    const t = off[0] * way[0] + off[1] * way[1] + off[2] * way[2];
    if (t < 0.2) continue;
    const beside = Math.sqrt(Math.max(0, off[0] ** 2 + off[1] ** 2 + off[2] ** 2 - t * t));
    if (beside < 0.02 + 0.025 * t) met.push(t);
  }
  met.sort((a, b) => a - b);
  return met.length < 3 ? null : met[Math.floor(met.length * 0.15)];
}
