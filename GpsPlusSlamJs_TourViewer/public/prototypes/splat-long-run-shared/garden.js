// A made-up garden, described by simple shapes. The same description gives the
// drawn "photo" (one ray per pixel) and the soft blobs (points on the shapes),
// so the splat stands exactly where the photo showed it.

const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const clamp = (x) => Math.min(1, Math.max(0, x));
const step = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

let seed = 7;
export function random() {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function hash(x, y, z) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise(p, scale) {
  const c = p.map((v) => v * scale);
  const i = c.map(Math.floor);
  const f = c.map((v, k) => step(0, 1, v - i[k]));
  let sum = 0;
  for (let k = 0; k < 8; k++) {
    const o = [k & 1, (k >> 1) & 1, k >> 2];
    const w = o.reduce((m, bit, a) => m * (bit ? f[a] : 1 - f[a]), 1);
    sum += w * hash(i[0] + o[0], i[1] + o[1], i[2] + o[2]);
  }
  return sum;
}

// ---------------------------------------------------------------- the shapes

const shapes = [];
/** `yaw` turns it round the upright axis, `roll` tips it round its own z. */
function box(mat, c, h, { yaw = 0, pitch = 0, dense = 1 } = {}) {
  const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
  const ax = [
    [cy, 0, -sy],
    [sy * sp, cp, cy * sp],
    [sy * cp, -sp, cy * cp],
  ];
  shapes.push({ kind: "box", mat, c, h, ax, dense });
}
const ball = (mat, c, r, dense = 1) => shapes.push({ kind: "ball", mat, c, r, dense });
const tube = (mat, c, r, h, dense = 1) => shapes.push({ kind: "tube", mat, c, r, h, dense });

// The garden house, its long side to the visitor.
box("plaster", [-0.6, 1.2, -3.2], [2.1, 1.2, 1.2], { dense: 3 });
for (let i = 0; i < 6; i++) box("plaster", [-0.6, 2.4 + i * 0.16, -3.2], [2.05, 0.09, 1.12 - i * 0.2]);
box("roof", [-0.6, 2.86, -2.52], [2.35, 0.05, 0.92], { pitch: 0.67, dense: 3 });
box("roof", [-0.6, 2.86, -3.88], [2.35, 0.05, 0.92], { pitch: -0.67 });
box("door", [-1.35, 0.95, -1.99], [0.45, 0.95, 0.04], { dense: 4 });
box("window", [0.35, 1.4, -1.99], [0.6, 0.48, 0.04], { dense: 5 });
box("wood", [0.35, 0.82, -1.86], [0.68, 0.1, 0.14], { dense: 3 });
for (let i = 0; i < 7; i++)
  ball(i % 2 ? "red" : "pink", [-0.2 + i * 0.18, 1.0, -1.82], 0.1, 4);
box("brick", [0.7, 3.4, -3.5], [0.22, 0.5, 0.22], { dense: 2 });

// The round fountain in the middle.
tube("stone", [0.5, 0, 0.6], 1.05, 0.42, 3);
tube("water", [0.5, 0, 0.6], 0.88, 0.44, 3);
tube("stone", [0.5, 0, 0.6], 0.14, 1.05, 4);
tube("stone", [0.5, 1.05, 0.6], 0.42, 0.12, 4);
ball("stone", [0.5, 1.28, 0.6], 0.15, 5);

// A bench, a lamp, pots.
const bench = { yaw: 0.75, dense: 4 };
for (const [dy, dz] of [[0.45, 0], [0.45, 0.17], [0.66, -0.16], [0.86, -0.2]])
  box("wood", [-2.15 + dz * 0.68, dy, 0.55 + dz * 0.73], [0.75, dz < 0 ? 0.07 : 0.025, dz < 0 ? 0.025 : 0.07], bench);
for (const s of [-0.6, 0.6])
  box("iron", [-2.13 + s * 0.73, 0.22, 0.6 - s * 0.68], [0.03, 0.22, 0.16], bench);
export const LAMP = [2.35, 2.35, -0.7];
tube("iron", [LAMP[0], 0, LAMP[2]], 0.05, 2.15, 3);
ball("lamp", LAMP, 0.2, 5);
for (const [x, z, m] of [[-2.15, -1.6, "pink"], [1.45, -1.65, "yellow"], [1.95, -1.5, "red"]]) {
  tube("clay", [x, 0, z], 0.2, 0.36, 4);
  ball("leaf", [x, 0.5, z], 0.24, 3);
  for (let i = 0; i < 5; i++)
    ball(m, [x + Math.cos(i * 1.26) * 0.16, 0.66, z + Math.sin(i * 1.26) * 0.16], 0.075, 6);
}

// Trees: one close, some behind, and a hedge all round.
function tree(x, z, h, r) {
  tube("bark", [x, 0, z], 0.05 * h, h * 0.62, 2);
  for (const [dx, dy, dz, k] of [[0, 0, 0, 1], [0.6, -0.25, 0.2, 0.7], [-0.6, -0.2, 0.1, 0.75], [0.1, 0.55, -0.1, 0.7], [0, -0.1, 0.65, 0.65]])
    ball("leaf", [x + dx * r, h * 0.8 + dy * r, z + dz * r], r * k, 0.6);
}
tree(3.7, -2.7, 3.6, 1.1);
tree(-4.2, -1.6, 3.2, 1);
tree(-3.3, -5.6, 5, 1.5);
tree(2.4, -6, 4.6, 1.4);
for (let i = 0; i < 20; i++) {
  const a = (i / 20) * Math.PI * 2;
  if (Math.sin(a) > 0.75) continue; // the way in
  ball("hedge", [Math.cos(a) * 7.6, 0.55, Math.sin(a) * 7.6 - 0.4], 1.35 + 0.25 * hash(i, 1, 1), 0.35);
}

// -------------------------------------------------------------------- colours

const COLOURS = {
  plaster: [0.9, 0.82, 0.68],
  roof: [0.68, 0.31, 0.22],
  brick: [0.62, 0.34, 0.27],
  door: [0.2, 0.42, 0.45],
  wood: [0.62, 0.42, 0.25],
  stone: [0.68, 0.66, 0.62],
  water: [0.32, 0.56, 0.64],
  iron: [0.2, 0.22, 0.24],
  lamp: [1, 0.95, 0.8],
  clay: [0.72, 0.4, 0.26],
  bark: [0.38, 0.28, 0.2],
  leaf: [0.34, 0.52, 0.22],
  hedge: [0.22, 0.4, 0.2],
  red: [0.85, 0.2, 0.2],
  pink: [0.93, 0.5, 0.66],
  yellow: [0.97, 0.79, 0.26],
};
const frac = (x) => x - Math.floor(x);
/** The colour of a place; `detail` 0 leaves out everything small. */
function paint(mat, p, detail) {
  const grain = (noise(p, 9) - 0.5) * detail;
  if (mat === "ground") {
    const off = Math.abs(p[0] - 0.5 + (p[2] - 0.6) * 0.12);
    const way = p[2] > 0.6 ? 0.75 : 0;
    const round = Math.hypot(p[0] - 0.5, p[2] - 0.6) < 1.75;
    if (off < way || round || (p[2] > -2 && p[2] < -1.2 && Math.abs(p[0] + 0.4) < 2.6)) {
      const row = Math.floor(p[2] / 0.34);
      const seam =
        frac(p[2] / 0.34) < 0.09 || frac(p[0] / 0.46 + (row % 2) * 0.5) < 0.07;
      const tone = 1 + (hash(row, Math.floor(p[0] / 0.46 + (row % 2) * 0.5), 3) - 0.5) * 0.22 * detail;
      return [0.74, 0.68, 0.58].map((v) => v * tone * (seam ? 1 - 0.35 * detail : 1) + grain * 0.06);
    }
    const g = noise(p, 1.6) * 0.5 + noise(p, 14) * 0.5 * detail;
    const c = mix([0.3, 0.46, 0.2], [0.5, 0.62, 0.3], g);
    return detail > 0.7 && hash(Math.floor(p[0] * 12), Math.floor(p[2] * 12), 5) > 0.975 ? [0.95, 0.93, 0.85] : c;
  }
  if (mat === "window") {
    const x = Math.abs(p[0] - 0.35);
    const y = Math.abs(p[1] - 1.4);
    return x > 0.52 || y > 0.4 || x < 0.035 || y < 0.03
      ? [0.96, 0.95, 0.9]
      : mix([0.3, 0.4, 0.48], [0.62, 0.74, 0.8], clamp(p[1] - 1 + (p[0] - 0.35) * 0.4));
  }
  const c = COLOURS[mat];
  let k = 1 + grain * 0.25;
  if (mat === "leaf" || mat === "hedge") k = 0.72 + 0.35 * noise(p, 2) + (noise(p, 11) - 0.35) * 0.75 * detail;
  if (mat === "roof") k *= frac(p[1] / 0.12) < 0.2 || frac(p[0] / 0.24 + Math.floor(p[1] / 0.12) * 0.5) < 0.08 ? 1 - 0.38 * detail : 1;
  if (mat === "brick") k *= frac(p[1] / 0.1) < 0.18 ? 1 + 0.3 * detail : 1;
  if (mat === "door") {
    const x = Math.abs(p[0] + 1.35);
    if (Math.hypot(p[0] + 1.02, p[1] - 0.95) < 0.045) return [0.9, 0.75, 0.4];
    k *= x < 0.03 || (x > 0.29 && x < 0.32) || (Math.abs(p[1] - 1) < 0.03 && x < 0.32) ? 1 - 0.35 * detail : 1;
  }
  if (mat === "plaster" && p[1] < 0.3) return [0.6, 0.57, 0.52].map((v) => v * k);
  if (mat === "water") k += (noise([p[0], 0, p[2] * 2], 7) - 0.5) * 0.6 * detail;
  return c.map((v) => v * k);
}

// --------------------------------------------------------------------- tracing

function hitShape(s, o, d, far) {
  const q = sub(o, s.c);
  if (s.kind === "ball") {
    const b = dot(q, d);
    const w = b * b - dot(q, q) + s.r * s.r;
    if (w < 0) return null;
    const t = -b - Math.sqrt(w);
    return t > 1e-3 && t < far ? { t, n: norm(add(q, d, t)) } : null;
  }
  if (s.kind === "tube") {
    let best = null;
    const a = d[0] * d[0] + d[2] * d[2];
    const b = q[0] * d[0] + q[2] * d[2];
    const w = b * b - a * (q[0] * q[0] + q[2] * q[2] - s.r * s.r);
    if (w < 0) return null;
    const t = (-b - Math.sqrt(w)) / a;
    const y = q[1] + d[1] * t;
    if (t > 1e-3 && t < far && y >= 0 && y <= s.h)
      best = { t, n: [(q[0] + d[0] * t) / s.r, 0, (q[2] + d[2] * t) / s.r] };
    const cap = (s.h - q[1]) / d[1];
    if (cap > 1e-3 && cap < (best?.t ?? far) && Math.hypot(q[0] + d[0] * cap, q[2] + d[2] * cap) <= s.r)
      best = { t: cap, n: [0, Math.sign(-d[1]) || 1, 0] };
    return best;
  }
  let near = -Infinity;
  let end = far;
  let n = null;
  for (let i = 0; i < 3; i++) {
    const e = dot(q, s.ax[i]);
    const f = dot(d, s.ax[i]) || 1e-9;
    const t1 = (-Math.sign(f) * s.h[i] - e) / f;
    const t2 = (Math.sign(f) * s.h[i] - e) / f;
    if (t1 > near) {
      near = t1;
      n = s.ax[i].map((v) => -v * Math.sign(f));
    }
    end = Math.min(end, t2);
  }
  return near > 1e-3 && near < end ? { t: near, n } : null;
}

function trace(o, d) {
  let best = d[1] < -1e-4 ? { t: -o[1] / d[1], n: [0, 1, 0], mat: "ground" } : { t: 60 };
  for (const s of shapes) {
    const h = hitShape(s, o, d, best.t);
    if (h) best = { ...h, mat: s.mat };
  }
  return best.mat ? best : null;
}

const SUN = norm([0.55, 0.85, 0.65]);
function lit(p, n, mat, detail, night) {
  const c = paint(mat, p, detail);
  if (mat === "lamp") return night ? [1, 0.9, 0.62] : [0.95, 0.94, 0.88];
  const from = add(p, n, 0.02);
  const facing = Math.max(0, dot(n, SUN));
  const free = facing > 0 && !shapes.some((s) => s.mat !== "lamp" && hitShape(s, from, SUN, 30)) ? 1 : 0;
  const up = 0.5 + 0.5 * n[1];
  if (!night) {
    const l = [0.42 + 0.1 * up + 0.62 * facing * free, 0.45 + 0.1 * up + 0.56 * facing * free, 0.54 + 0.1 * up + 0.42 * facing * free];
    return c.map((v, i) => clamp(v * l[i] * 1.06));
  }
  if (mat === "window" && Math.abs(p[0] - 0.35) < 0.52 && c[0] < 0.9) return [0.98, 0.76, 0.4];
  const to = sub(LAMP, p);
  const far = dot(to, to);
  const warm = (2.3 * Math.max(0.12, dot(n, norm(to)))) / (1 + 0.6 * far);
  const l = [0.26 + 0.2 * facing * free + warm, 0.31 + 0.22 * facing * free + warm * 0.72, 0.46 + 0.25 * facing * free + warm * 0.38];
  return c.map((v, i) => clamp(v * l[i]));
}

export const SKY = {
  day: { high: [0.5, 0.7, 0.88], low: [0.93, 0.93, 0.88] },
  night: { high: [0.04, 0.06, 0.13], low: [0.15, 0.18, 0.29] },
};

/** Draws the photo: `corner(x, y)` gives a far point for -1..1 on the screen. */
export function drawPhoto(canvas, eye, corner, night) {
  const [w, h] = [canvas.width, canvas.height];
  const g = canvas.getContext("2d");
  const img = g.createImageData(w, h);
  const [bl, br, tl] = [corner(-1, -1), corner(1, -1), corner(-1, 1)];
  const sky = night ? SKY.night : SKY.day;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const fx = (x + 0.5) / w;
      const fy = 1 - (y + 0.5) / h;
      const far = bl.map((v, i) => v + (br[i] - v) * fx + (tl[i] - v) * fy);
      const d = norm(sub(far, eye));
      const air = mix(sky.low, sky.high, step(0, 0.55, d[1]));
      const hit = trace(eye, d);
      let c = air;
      if (hit) {
        const p = add(eye, d, hit.t);
        c = mix(lit(p, hit.n, hit.mat, 1, night), air, step(9, 40, hit.t));
      }
      // A little of what a lens does: darker corners, film grain.
      const v = 1.03 - 0.28 * ((fx - 0.5) ** 2 + (fy - 0.5) ** 2) * 2;
      const grain = (hash(x, y, 9) - 0.5) * 0.03;
      const at = (y * w + x) * 4;
      for (let k = 0; k < 3; k++) img.data[at + k] = (c[k] * v + grain) * 255;
      img.data[at + 3] = 255;
    }
  g.putImageData(img, 0, 0);
}

// ----------------------------------------------------------------- the blobs

const inside = (s, p) => {
  const q = sub(p, s.c);
  if (s.kind === "ball") return dot(q, q) < s.r * s.r * 0.97;
  if (s.kind === "tube") return Math.hypot(q[0], q[2]) < s.r * 0.98 && q[1] > 0 && q[1] < s.h - 0.005;
  return s.ax.every((a, i) => Math.abs(dot(q, a)) < s.h[i] - 0.004);
};
const areaOf = (s) =>
  s.kind === "ball"
    ? 4 * Math.PI * s.r ** 2
    : s.kind === "tube"
      ? 2 * Math.PI * s.r * s.h + Math.PI * s.r ** 2
      : 8 * (s.h[0] * s.h[1] + s.h[1] * s.h[2] + s.h[0] * s.h[2]);

function pointOn(s) {
  if (s.kind === "ground") {
    const r = 7.6 * random() ** 0.72;
    const a = random() * Math.PI * 2;
    return { p: [Math.cos(a) * r, 0, Math.sin(a) * r], n: [0, 1, 0] };
  }
  if (s.kind === "ball") {
    const n = norm([0, 0, 0].map(() => random() + random() + random() - 1.5));
    return { p: add(s.c, n, s.r), n };
  }
  if (s.kind === "tube") {
    const a = random() * Math.PI * 2;
    const [x, z] = [Math.cos(a), Math.sin(a)];
    const side = 2 * s.h;
    if (random() * (side + s.r) < side) return { p: add(s.c, [x * s.r, random() * s.h, z * s.r]), n: [x, 0, z] };
    const r = s.r * Math.sqrt(random());
    return { p: add(s.c, [x * r, s.h, z * r]), n: [0, 1, 0] };
  }
  const [a, b, c] = s.h;
  const pick = random() * (a * b + b * c + a * c);
  const i = pick < a * b ? 2 : pick < a * b + b * c ? 0 : 1;
  const sign = random() < 0.5 ? -1 : 1;
  let p = add(s.c, s.ax[i], sign * s.h[i]);
  for (const k of [0, 1, 2]) if (k !== i) p = add(p, s.ax[k], (random() * 2 - 1) * s.h[k]);
  return { p, n: s.ax[i].map((v) => v * sign) };
}

/** From few large blobs to many small ones; the numbers are for this drawing.
 *  How large follows from how many: each level covers everything once. */
export const LEVELS = [
  { count: 900, detail: 0 },
  { count: 2600, detail: 0.1 },
  { count: 7000, detail: 0.4 },
  { count: 20000, detail: 0.8 },
  { count: 58000, detail: 1 },
];
export const CENTRE = [0.1, 0, -0.9];

/** Every blob of every level: where, which way it faces, how large, its level,
 *  and `turn` (0 to 1): when the light of a round comes by. */
export function makeBlobs() {
  const ground = { kind: "ground", mat: "ground" };
  const all = [ground, ...shapes];
  const weights = [105, ...shapes.map((s) => areaOf(s) * s.dense)];
  const total = weights.reduce((a, b) => a + b, 0);
  const blobs = [];
  LEVELS.forEach(({ count }, level) => {
    const size = 0.9 * Math.sqrt(total / count);
    for (let made = 0; made < count; ) {
      let r = random() * total;
      let k = 0;
      while (r > weights[k]) r -= weights[k++];
      const s = all[k];
      const { p, n } = pointOn(s);
      if (p[1] < 0 || (n[1] < -0.7 && p[1] < 1)) continue;
      if (all.some((o) => o !== s && o !== ground && inside(o, p))) continue;
      // Nobody sees the hedge from outside.
      if (s.mat === "hedge" && n[0] * p[0] + n[2] * p[2] > 2) continue;
      made++;
      const angle = Math.atan2(p[0] - CENTRE[0], p[2] - CENTRE[2]);
      const own = s.dense ? 1 / Math.sqrt(s.dense) : 1 + Math.hypot(p[0], p[2]) * 0.06;
      blobs.push({
        ...{ p, n, level, mat: s.mat },
        size: size * (level > 0 ? own : own ** 0.5) * (0.85 + random() * 0.4),
        turn: angle / (2 * Math.PI) + 0.5,
      });
    }
  });
  return blobs;
}

export const colourOf = (b, night) => lit(b.p, b.n, b.mat, LEVELS[b.level].detail, night);
