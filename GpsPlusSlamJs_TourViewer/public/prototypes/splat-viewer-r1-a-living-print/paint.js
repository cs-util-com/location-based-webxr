/**
 * Draws a still picture of splats without a graphics card: every print on
 * the page is such a still first. It is the small print at the edge, the
 * cover over the first (empty) frames of the live picture, and what a
 * browser without WebGL 2 gets.
 */
import { readSplat } from "./ply.js";

/**
 * @param sources [{ ply, rows: Uint32Array | null }], null meaning every row
 * @param pose { p, f, r, u } of `poseOf` or `overviewPose`
 * @returns premultiplied-free RGBA bytes, see-through where nothing lies
 */
export function paintStill(sources, pose, fov, w, h) {
  const focal = h / 2 / Math.tan((fov * Math.PI) / 360);
  const { p, f, r, u } = pose;
  const depth = [];
  const owner = [];
  const index = [];
  sources.forEach(({ ply, rows }, k) => {
    const n = rows === null ? ply.count : rows.length;
    for (let j = 0; j < n; j++) {
      const i = rows === null ? j : rows[j];
      const x = ply.points[i * 3] - p[0];
      const y = ply.points[i * 3 + 1] - p[1];
      const z = ply.points[i * 3 + 2] - p[2];
      const d = x * f[0] + y * f[1] + z * f[2];
      if (d < 0.25) continue;
      const sx = Math.abs(x * r[0] + z * r[2]) * focal;
      const sy = Math.abs(x * u[0] + y * u[1] + z * u[2]) * focal;
      if (sx > d * w * 0.7 || sy > d * h * 0.7) continue;
      depth.push(d);
      owner.push(k);
      index.push(i);
    }
  });
  const order = Uint32Array.from(depth, (_, i) => i).sort((a, b) => depth[a] - depth[b]);
  // Front to back: what already covers a pixel fully ends its work.
  const sum = new Float32Array(w * h * 4);
  const s = {};
  for (const o of order) {
    readSplat(sources[owner[o]].ply, index[o], s);
    const d = depth[o];
    const x = s.x - p[0];
    const y = s.y - p[1];
    const z = s.z - p[2];
    const cx = w / 2 + ((x * r[0] + z * r[2]) * focal) / d;
    const cy = h / 2 - ((x * u[0] + y * u[1] + z * u[2]) * focal) / d;
    // The splat's three axes, seen by the camera, as arrows in the picture.
    let xx = 0.25;
    let yy = 0.25;
    let xy = 0;
    const { qw, qx, qy, qz } = s;
    const px = (cx - w / 2) / focal;
    const py = (h / 2 - cy) / focal;
    for (const [size, a, b, c] of [
      [s.sx, 1 - 2 * (qy * qy + qz * qz), 2 * (qx * qy + qw * qz), 2 * (qx * qz - qw * qy)],
      [s.sy, 2 * (qx * qy - qw * qz), 1 - 2 * (qx * qx + qz * qz), 2 * (qy * qz + qw * qx)],
      [s.sz, 2 * (qx * qz + qw * qy), 2 * (qy * qz - qw * qx), 1 - 2 * (qx * qx + qy * qy)],
    ]) {
      const deep = a * f[0] + b * f[1] + c * f[2];
      const k = (size * focal) / d;
      const gx = (a * r[0] + c * r[2] - px * deep) * k;
      const gy = -(a * u[0] + b * u[1] + c * u[2] - py * deep) * k;
      xx += gx * gx;
      yy += gy * gy;
      xy += gx * gy;
    }
    const det = xx * yy - xy * xy;
    const reachX = Math.min(w, 2.45 * Math.sqrt(xx));
    const reachY = Math.min(h, 2.45 * Math.sqrt(yy));
    const x0 = Math.max(0, Math.ceil(cx - reachX));
    const x1 = Math.min(w - 1, Math.floor(cx + reachX));
    const y0 = Math.max(0, Math.ceil(cy - reachY));
    const y1 = Math.min(h - 1, Math.floor(cy + reachY));
    for (let yi = y0; yi <= y1; yi++) {
      const dy = yi - cy;
      for (let xi = x0, at = (yi * w + x0) * 4; xi <= x1; xi++, at += 4) {
        const free = 1 - sum[at + 3];
        if (free < 0.01) continue;
        const dx = xi - cx;
        const e = (yy * dx * dx - 2 * xy * dx * dy + xx * dy * dy) / det;
        if (e > 6) continue;
        const a = s.a * Math.exp(-0.5 * e) * free;
        sum[at] += s.r * a;
        sum[at + 1] += s.g * a;
        sum[at + 2] += s.b * a;
        sum[at + 3] += a;
      }
    }
  }
  const out = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < out.length; i += 4) {
    const a = sum[i + 3];
    if (a <= 0) continue;
    out[i] = (sum[i] / a) * 255;
    out[i + 1] = (sum[i + 1] / a) * 255;
    out[i + 2] = (sum[i + 2] / a) * 255;
    out[i + 3] = a * 255;
  }
  return out;
}

/** The nearest solid thing at a spot of the picture (-1..1 right and up), or
 *  null. A few splats in front of it (haze) do not count. */
export function pickSpot(points, pose, fov, aspect, spot) {
  const k = Math.tan((fov * Math.PI) / 360);
  const dir = [0, 1, 2].map((i) => pose.f[i] + pose.r[i] * spot.x * k * aspect + pose.u[i] * spot.y * k);
  const n = Math.hypot(...dir);
  const hits = [];
  for (let i = 0; i < points.length; i += 3) {
    const x = points[i] - pose.p[0];
    const y = points[i + 1] - pose.p[1];
    const z = points[i + 2] - pose.p[2];
    const t = (x * dir[0] + y * dir[1] + z * dir[2]) / n;
    if (t < 0.6) continue;
    const off = Math.sqrt(Math.max(0, x * x + y * y + z * z - t * t));
    if (off < 0.025 * t + 0.03) hits.push(t);
  }
  if (hits.length < 8) return null;
  const t = hits.sort((a, b) => a - b)[Math.min(hits.length - 1, 4 + Math.floor(hits.length * 0.05))];
  return [0, 1, 2].map((i) => pose.p[i] + (dir[i] / n) * t);
}
