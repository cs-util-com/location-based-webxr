/**
 * The walk as numbers, without three.js or a page: reads the positions out of
 * a stretch's file, finds the walked line and the ground, and says for every
 * splat how high above the ground it is, how far from the line, how many
 * metres into the walk, and whether somebody on the line could have seen it.
 */
import { PackageError } from '../splat-viewer-shared/splat-demo-package.mjs';

export const EYE_M = 1.5;
/** A stretch may reach this far past the ends of the whole walk. */
export const END_M = 2;
/** Nobody can have walked through a thing: this tube round the line is air. */
const AIR = { radius: 0.45, from: 0.35, to: 1.9 };

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const median = (values) => {
  const sorted = Float32Array.from(values).sort();
  return sorted.length === 0 ? 0 : sorted[sorted.length >> 1];
};

const SIZES = { char: 1, uchar: 1, int8: 1, uint8: 1, short: 2, ushort: 2, int16: 2, uint16: 2, int: 4, uint: 4, int32: 4, uint32: 4, float: 4, float32: 4, double: 8, float64: 8 };

/** Positions and largest radius of each splat, in the order of the file. */
export function readSplats(buffer) {
  const broken = () => new PackageError('damaged', 'A stretch in this file cannot be read.');
  const text = new TextDecoder('latin1').decode(new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 16384)));
  const end = text.indexOf('end_header\n');
  if (!text.startsWith('ply') || end < 0 || !text.includes('binary_little_endian')) throw broken();
  const count = Number(/element vertex (\d+)/.exec(text)?.[1] ?? Number.NaN);
  const offsets = {};
  let stride = 0;
  for (const [, type, name] of text.slice(0, end).matchAll(/property (\w+) (\w+)/g)) {
    offsets[name] = stride;
    stride += SIZES[type] ?? Number.NaN;
  }
  const start = end + 'end_header\n'.length;
  const needed = ['x', 'y', 'z', 'scale_0', 'scale_1', 'scale_2'];
  if (!needed.every((n) => n in offsets) || !(start + count * stride <= buffer.byteLength)) throw broken();
  const view = new DataView(buffer, start);
  const position = new Float32Array(count * 3);
  const radius = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const at = i * stride;
    for (let k = 0; k < 3; k++) position[i * 3 + k] = view.getFloat32(at + offsets[needed[k]], true);
    let largest = -Infinity;
    for (let k = 3; k < 6; k++) largest = Math.max(largest, view.getFloat32(at + offsets[needed[k]], true));
    radius[i] = Math.exp(largest);
  }
  return { count, position, radius };
}

/** The ground under a stretch: the lowest height at which many splats lie. */
function groundOf(splats) {
  const bins = new Map();
  for (let i = 0; i < splats.count; i++) {
    if (splats.radius[i] > 0.4) continue;
    const bin = Math.round(splats.position[i * 3 + 1] / 0.1);
    bins.set(bin, (bins.get(bin) ?? 0) + 1);
  }
  const most = Math.max(...bins.values());
  const low = [...bins].filter(([, n]) => n >= most * 0.5).map(([bin]) => bin);
  return low.length === 0 ? -EYE_M : Math.min(...low) * 0.1;
}

/**
 * The walked line as knots { x, z, ground, m }. With the camera's path it is
 * that path. Without it (every real file today) it is a guess: a line through
 * the middle of each stretch, in their order.
 */
export function walkLine(pkg, splatsOf) {
  const infos = pkg.stretches.map((s) => s.info);
  const first = Math.min(...infos.map((s) => s.fromM));
  const last = Math.max(...infos.map((s) => s.toM));
  if (pkg.path !== null) {
    const knots = [];
    for (const [x, y, z, m] of pkg.path) {
      if (m < first - 0.01 || m > last + 0.01) continue;
      if (knots.length > 0 && m < last && m - knots.at(-1).m < 1.99) continue;
      knots.push({ x, z, ground: y - EYE_M, m });
    }
    return makeLine(knots, true);
  }
  const middles = [];
  for (const [i, s] of pkg.stretches.entries()) {
    const splats = splatsOf[i];
    if (splats === null) continue;
    // Small splats lie near the camera; the far background is large.
    const typical = median(splats.radius.filter((_, k) => k % 7 === 0));
    const xs = [];
    const zs = [];
    for (let k = 0; k < splats.count; k += 3) {
      if (splats.radius[k] > typical * 1.5) continue;
      xs.push(splats.position[k * 3]);
      zs.push(splats.position[k * 3 + 2]);
    }
    middles.push({ x: median(xs), z: median(zs), xs, zs, ground: groundOf(splats), m: (s.info.fromM + s.info.toM) / 2 });
  }
  if (middles.length === 1) {
    // One stretch alone: it runs along its longer side, away from the start.
    const only = middles[0];
    let [xx, xz, zz] = [0, 0, 0];
    for (let i = 0; i < only.xs.length; i++) {
      const dx = clamp(only.xs[i] - only.x, -20, 20);
      const dz = clamp(only.zs[i] - only.z, -20, 20);
      xx += dx * dx;
      xz += dx * dz;
      zz += dz * dz;
    }
    const angle = 0.5 * Math.atan2(2 * xz, xx - zz);
    let [tx, tz] = [Math.cos(angle), Math.sin(angle)];
    if (tx * only.x + tz * only.z < 0) [tx, tz] = [-tx, -tz];
    return makeLine([first, last].map((m) => ({ x: only.x + tx * (m - only.m), z: only.z + tz * (m - only.m), ground: only.ground, m })), false);
  }
  const reach = (a, b, m) => {
    const t = (m - a.m) / (b.m - a.m);
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, ground: a.ground, m };
  };
  const knots = [reach(middles[0], middles[1], first), ...middles, reach(middles.at(-1), middles.at(-2), last)];
  return makeLine(knots.filter((k, i) => i === 0 || k.m > knots[i - 1].m), false);
}

function makeLine(knots, known) {
  const segments = knots.slice(1).map((b, i) => {
    const a = knots[i];
    const length = Math.hypot(b.x - a.x, b.z - a.z) || 1e-6;
    return { a, b, length, tx: (b.x - a.x) / length, tz: (b.z - a.z) / length };
  });
  const from = knots[0].m;
  const to = knots.at(-1).m;
  const line = {
    known,
    from,
    to,
    knots,
    /** The point m metres into the walk; past the ends it runs straight on. */
    at(m) {
      const s = segments.find((x) => m <= x.b.m) ?? segments.at(-1);
      const t = (m - s.a.m) / (s.b.m - s.a.m);
      return { x: s.a.x + (s.b.x - s.a.x) * t, z: s.a.z + (s.b.z - s.a.z) * t, ground: s.a.ground + (s.b.ground - s.a.ground) * clamp(t, 0, 1), tx: s.tx, tz: s.tz, m };
    },
    /** A point beside the line: `side` metres to the right of it. */
    beside(m, side) {
      const p = line.at(m);
      const q = line.at(m + 1);
      const o = line.at(m - 1);
      const [tx, tz] = [q.x - o.x, q.z - o.z];
      const n = Math.hypot(tx, tz) || 1;
      return { ...p, x: p.x - (tz / n) * side, z: p.z + (tx / n) * side };
    },
    /** How far into the walk and how far to its right (x, z) lies. */
    project(x, z, lo = -Infinity, hi = Infinity) {
      let best = null;
      for (const [i, s] of segments.entries()) {
        if (s.b.m < lo || s.a.m > hi) continue;
        const run = ((x - s.a.x) * s.tx + (z - s.a.z) * s.tz) / s.length;
        const t = clamp(run, i === 0 ? -1e3 : 0, i === segments.length - 1 ? 1e3 : 1);
        const dx = x - (s.a.x + s.tx * s.length * t);
        const dz = z - (s.a.z + s.tz * s.length * t);
        const d = Math.hypot(dx, dz);
        if (best === null || d < best.d) best = { d, side: Math.sign(s.tx * dz - s.tz * dx) * d, m: s.a.m + (s.b.m - s.a.m) * t };
      }
      return best ?? { d: Infinity, side: Infinity, m: Infinity };
    },
  };
  return line;
}

/**
 * Four numbers per splat: height above the ground with its own size added,
 * distance from the line, metres into the walk, and 1 where somebody on the
 * line could have seen it (0 not, -1 for what floats where the camera went).
 */
export function measureSplats(splats, line, info, view) {
  const out = new Float32Array(splats.count * 4);
  for (let i = 0; i < splats.count; i++) {
    const [x, y, z] = splats.position.subarray(i * 3, i * 3 + 3);
    const at = line.project(x, z, info.fromM - 12, info.toM + 12);
    const height = y - line.at(clamp(at.m, line.from, line.to)).ground;
    const air = line.known && at.d < AIR.radius && height > AIR.from && height < AIR.to && at.m > line.from && at.m < line.to - 3;
    out.set([height + Math.min(splats.radius[i], 1), at.d, at.m, air ? -1 : 0], i * 4);
  }
  markSeen(splats, line, info, out, view);
  return out;
}

/**
 * What a walker saw: a small picture of distances from every 2 m of the line,
 * and a splat counts as seen where it is about as near as the nearest one.
 * `halfAngle` is how far to each side of the walking direction the phone was
 * pointed, in degrees.
 */
export function markSeen(splats, line, info, out, { halfAngle = 75, rangeM = 25 } = {}) {
  const [width, height] = [360, 160];
  const nearest = new Float32Array(width * height);
  const cell = new Int32Array(splats.count);
  const away = new Float32Array(splats.count);
  const limit = Math.cos((halfAngle * Math.PI) / 180);
  for (let m = info.fromM - 4; m <= info.toM + 2; m += 2) {
    const eye = line.at(clamp(m, line.from, line.to));
    const eyeY = eye.ground + EYE_M;
    nearest.fill(Infinity);
    for (let i = 0; i < splats.count; i++) {
      cell[i] = -1;
      const dx = splats.position[i * 3] - eye.x;
      const dy = splats.position[i * 3 + 1] - eyeY;
      const dz = splats.position[i * 3 + 2] - eye.z;
      const flat = Math.hypot(dx, dz);
      if (flat > rangeM || flat < 0.2 || dx * eye.tx + dz * eye.tz < flat * limit) continue;
      const d = Math.hypot(flat, dy);
      const u = Math.floor(((Math.atan2(dz, dx) / Math.PI + 1) / 2) * width) % width;
      const v = clamp(Math.floor((Math.atan2(dy, flat) / Math.PI + 0.5) * height), 0, height - 1);
      cell[i] = v * width + u;
      away[i] = d;
      if (out[i * 4 + 3] < 0) continue;
      const reach = Math.min(3, Math.round((splats.radius[i] / d) * (width / 6.3)));
      for (let b = Math.max(0, v - reach); b <= Math.min(height - 1, v + reach); b++) {
        for (let a = -reach; a <= reach; a++) {
          const k = b * width + ((u + a + width) % width);
          if (d < nearest[k]) nearest[k] = d;
        }
      }
    }
    for (let i = 0; i < splats.count; i++) {
      if (cell[i] < 0 || out[i * 4 + 3] !== 0) continue;
      if (away[i] <= nearest[cell[i]] + 0.2 + away[i] * 0.04 + splats.radius[i] * 2) out[i * 4 + 3] = 1;
    }
  }
}
