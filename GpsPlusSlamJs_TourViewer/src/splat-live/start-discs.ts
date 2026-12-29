/**
 * Start splats made from the depth readings: one flat disc for each place of
 * the measured surface, turned as the surface is and about two photo pixels
 * wide. A round cloud covers dozens of pixels and takes the trainer hundreds
 * of steps to shrink; a disc begins where it belongs. Pure.
 *
 * @see start-discs.ts.md
 */

import { createDepthUnprojector } from "gps-plus-slam-app-framework/ar/depth-unprojection";
import type { Vector3 } from "gps-plus-slam-app-framework/core";
import type { DepthSample } from "gps-plus-slam-app-framework/state";
import { pinholeFromProjection } from "gps-plus-slam-app-framework/utils/pinhole-from-projection";

import { bentPosition, type LensBend } from "../splat-trainer/camera-lens.js";
import type { SplatCameraEntry } from "../splat-trainer/splat-js.js";
import { splatCamera, type CameraPose } from "../splat-trainer/splat-inputs.js";
import {
  colourSampler,
  type DecodedPhoto,
} from "../splat-trainer/worker-train.js";

/** Numbers a start splat has: position 3, log size 3, turn 4 (w, x, y, z),
 *  colour logit 3, opacity logit 1, 2 unused. */
export const ROW = 16;

/** Side of a disc's place in photo pixels, on textured surface. */
const PLACE_PX = 2;
/** The smallest place, metres; a larger one doubles it. */
const SMALLEST_PLACE_M = 0.004;
/** Mean colour change to the next pixels: below the first a place is four
 *  times as wide, below the second twice. */
const LOW_TEXTURE = 0.03;
const SOME_TEXTURE = 0.08;
/** Depth maps before this one that may contradict a disc. */
const CHECKED_VIEWS = 4;
/** Depths that differ by less are the same surface. */
const SAME_DEPTH = 0.08;
/** A photo from this much farther away does not replace a nearer one. */
const NEARER = 1.5;
/** Largest kink (second difference of 1/z along a row, over 1/z; a flat wall
 *  has none, however slanted) and largest step of 1/z on one surface. */
const EDGE = { kink: 0.1, step: 0.35 } as const;
const OPACITY = 0.4;
/** A disc's half width and thickness in parts of its place. */
const SIGMA = 0.75;
const THIN = 0.25;

/** A photo the discs are made from, in the order it was taken. */
export interface DiscPhoto {
  readonly pose: CameraPose;
  readonly camera: SplatCameraEntry;
  readonly depth: readonly DepthSample[];
  /** As it is trained on, but with the lens's bend still in it. */
  readonly image: DecodedPhoto;
}

/** Place in the photo in shares of its size, and depth along the view. */
interface Seen {
  readonly sx: number;
  readonly sy: number;
  readonly z: number;
}

/** Where `X` lies in the picture of `c`; null behind it or outside. */
function seenBy(c: SplatCameraEntry, X: Vector3, bend?: LensBend): Seen | null {
  const R = c.R_w2c_rowmajor;
  const row = (i: number): number =>
    (R[i * 3] ?? 0) * X[0] +
    (R[i * 3 + 1] ?? 0) * X[1] +
    (R[i * 3 + 2] ?? 0) * X[2] +
    (c.t_w2c[i] ?? 0);
  const z = row(2);
  if (!(z > 0.05)) return null;
  const [x, y] = [(row(0) / z) * c.fx, (row(1) / z) * c.fy];
  // Far outside, a lens polynomial can fold a ray back into the picture.
  if (Math.abs(x) > 0.75 * c.width || Math.abs(y) > 0.75 * c.height) {
    return null;
  }
  let [u, v] = [x + c.cx, y + c.cy];
  if (bend !== undefined) [u, v] = bentPosition(c, bend, u, v);
  const [sx, sy] = [u / c.width, v / c.height];
  return sx >= 0 && sy >= 0 && sx < 1 && sy < 1 ? { sx, sy, z } : null;
}

/** One depth map as a camera with a grid of readings ("nodes"). */
interface DepthView {
  readonly eye: Vector3;
  readonly camera: SplatCameraEntry;
  readonly cols: number;
  readonly rows: number;
  /** Place of the first node, and the way to the next one, in shares. */
  readonly x0: number;
  readonly y0: number;
  readonly dx: number;
  readonly dy: number;
  /** Depth per node, row by row; NaN without a reading. */
  readonly z: Float64Array;
  /** Per node the way at depth 1, world axes, three numbers each. */
  readonly rays: Float64Array;
  /** Nearest and farthest of the 3 x 3 readings round a node; 0 without. */
  readonly near: Float64Array;
  readonly far: Float64Array;
}

/** The even steps of `values`, or null when they are not even. */
function evenAxis(
  values: readonly number[],
): { from: number; step: number; count: number } | null {
  const own: number[] = [];
  for (const v of [...values].sort((a, b) => a - b)) {
    const last = own.at(-1);
    if (last === undefined || v - last > 1e-4) own.push(v);
  }
  const [from, to] = [own[0], own.at(-1)];
  if (from === undefined || to === undefined || own.length < 2) return null;
  const step = (to - from) / (own.length - 1);
  return own.every((v, i) => Math.abs(v - from - i * step) < 1e-3)
    ? { from, step, count: own.length }
    : null;
}

/** `s` as a view, or null when its readings are no even grid. */
function depthView(
  s: DepthSample,
  width: number,
  height: number,
): DepthView | null {
  const un = createDepthUnprojector(
    s.cameraPos,
    s.cameraRot,
    s.projectionMatrix,
  );
  const P = s.projectionMatrix;
  const across = evenAxis(s.points.map((p) => p.screenX));
  const down = evenAxis(s.points.map((p) => p.screenY));
  if (un === null || P === undefined || across === null || down === null) {
    return null;
  }
  const [cols, rows] = [across.count, down.count];
  const z = new Float64Array(cols * rows).fill(NaN);
  const rays = new Float64Array(cols * rows * 3).fill(NaN);
  for (const p of s.points) {
    const i =
      Math.round((p.screenY - down.from) / down.step) * cols +
      Math.round((p.screenX - across.from) / across.step);
    if (p.depthM > 0 && Number.isFinite(p.depthM)) z[i] = p.depthM;
    const X = un.unproject({ ...p, depthM: 1 });
    if (X === null) continue;
    rays.set(
      X.map((c, k) => c - (s.cameraPos[k] ?? 0)),
      i * 3,
    );
  }
  const near = new Float64Array(z.length);
  const far = new Float64Array(z.length);
  for (let i = 0; i < z.length; i++) {
    let [lo, hi] = [Infinity, 0];
    const [x, y] = [i % cols, Math.floor(i / cols)];
    for (let b = Math.max(0, y - 1); b <= Math.min(rows - 1, y + 1); b++) {
      for (let a = Math.max(0, x - 1); a <= Math.min(cols - 1, x + 1); a++) {
        const v = z[b * cols + a] ?? NaN;
        if (!(v > 0)) continue;
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
    }
    if (hi > 0) [near[i], far[i]] = [lo, hi];
  }
  return {
    ...{ eye: s.cameraPos, cols, rows, z, rays, near, far },
    camera: splatCamera(
      "",
      { position: s.cameraPos, rotation: s.cameraRot },
      pinholeFromProjection(P, width, height),
      width,
      height,
    ),
    ...{ x0: across.from, y0: down.from, dx: across.step, dy: down.step },
  };
}

/** 1 for every node with a reading on a smooth piece of surface. */
function smoothNodes({ cols, rows, z }: DepthView): Uint8Array {
  const out = new Uint8Array(z.length);
  const at = (i: number): number => z[i] ?? NaN;
  for (let i = 0; i < z.length; i++) {
    if (!(at(i) > 0)) continue;
    let ok = true;
    let sides = 0;
    for (const [k, n, d] of [
      [i % cols, cols, 1],
      [Math.floor(i / cols), rows, cols],
    ] as const) {
      const a = k > 0 ? at(i) / at(i - d) - 1 : NaN;
      const b = k < n - 1 ? at(i) / at(i + d) - 1 : NaN;
      for (const step of [a, b]) {
        // A missing neighbour says nothing against the node.
        if (Number.isNaN(step)) continue;
        sides++;
        ok &&= Math.abs(step) <= EDGE.step;
      }
      if (Math.abs(a + b) > EDGE.kink) ok = false;
    }
    out[i] = ok && sides >= 2 ? 1 : 0;
  }
  return out;
}

const cross = (a: Vector3, b: Vector3): Vector3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const between = (a: Vector3, b: Vector3): Vector3 => [
  b[0] - a[0],
  b[1] - a[1],
  b[2] - a[2],
];
/** `v` at length 1; null for one without a direction. */
function unit(v: Vector3): Vector3 | null {
  const long = Math.hypot(...v);
  return long > 0 && Number.isFinite(long)
    ? [v[0] / long, v[1] / long, v[2] / long]
    : null;
}

const rayOf = ({ rays }: DepthView, i: number): Vector3 => [
  rays[i * 3] ?? NaN,
  rays[i * 3 + 1] ?? NaN,
  rays[i * 3 + 2] ?? NaN,
];

/** The surface's normal at node `i`, towards the camera; null at an edge. */
function normalAt(v: DepthView, smooth: Uint8Array, i: number): Vector3 | null {
  if (smooth[i] !== 1) return null;
  const point = (k: number): Vector3 => {
    const ray = rayOf(v, k);
    const z = v.z[k] ?? NaN;
    return [ray[0] * z, ray[1] * z, ray[2] * z];
  };
  const along = (at: number, n: number, d: number): Vector3 | null => {
    const lo = at > 0 && smooth[i - d] === 1 ? i - d : i;
    const hi = at < n - 1 && smooth[i + d] === 1 ? i + d : i;
    return lo === hi ? null : between(point(lo), point(hi));
  };
  const a = along(i % v.cols, v.cols, 1);
  const b = along(Math.floor(i / v.cols), v.rows, v.cols);
  if (a === null || b === null) return null;
  const n = unit(cross(a, b));
  if (n === null) return null;
  const ray = rayOf(v, i);
  const away = n[0] * ray[0] + n[1] * ray[1] + n[2] * ray[2] > 0;
  return away ? [-n[0], -n[1], -n[2]] : n;
}

/** The surface at a place of the picture. At an edge, where the four readings
 *  round it are not one surface, the nearest reading counts. */
function surfaceAt(
  v: DepthView,
  smooth: Uint8Array,
  sx: number,
  sy: number,
): {
  readonly X: Vector3;
  readonly node: number;
  readonly flat: boolean;
} | null {
  const { cols, rows } = v;
  const gx = (sx - v.x0) / v.dx;
  const gy = (sy - v.y0) / v.dy;
  if (!(gx >= 0 && gy >= 0 && gx <= cols - 1 && gy <= rows - 1)) return null;
  const x = Math.min(cols - 2, Math.floor(gx));
  const y = Math.min(rows - 2, Math.floor(gy));
  const [a, b] = [gx - x, gy - y];
  const i = y * cols + x;
  const nodes = [i, i + 1, i + cols, i + cols + 1];
  const parts = [(1 - a) * (1 - b), a * (1 - b), (1 - a) * b, a * b];
  const node = Math.round(gy) * cols + Math.round(gx);
  const flat = nodes.every((k) => smooth[k] === 1);
  // Linear in 1/z, which is exact on a flat surface.
  const z = flat
    ? 1 / nodes.reduce((s, k, j) => s + (parts[j] ?? 0) / (v.z[k] ?? NaN), 0)
    : (v.z[node] ?? NaN);
  if (!(z > 0)) return null;
  const on = (c: 0 | 1 | 2): number =>
    v.eye[c] +
    z *
      nodes.reduce(
        (s, k, j) => s + (parts[j] ?? 0) * (v.rays[k * 3 + c] ?? NaN),
        0,
      );
  const X: Vector3 = [on(0), on(1), on(2)];
  return X.every(Number.isFinite) ? { X, node, flat } : null;
}

/** How a depth map sees a point: `through` it to something farther, `ends` at
 *  it, or neither. Null where it has no reading near it. `own` says that the
 *  nearest node has one itself: only there could the map's photo lay a disc. */
function readingAt(
  v: DepthView,
  X: Vector3,
): {
  readonly z: number;
  readonly through: boolean;
  readonly ends: boolean;
  readonly own: boolean;
} | null {
  const at = seenBy(v.camera, X);
  if (at === null) return null;
  const col = Math.round((at.sx - v.x0) / v.dx);
  const row = Math.round((at.sy - v.y0) / v.dy);
  // One node beyond the rim still has readings beside it.
  if (col < -1 || row < -1 || col > v.cols || row > v.rows) return null;
  const inside = (n: number, count: number): number =>
    Math.min(count - 1, Math.max(0, n));
  const i = inside(row, v.rows) * v.cols + inside(col, v.cols);
  const [lo, hi] = [v.near[i] ?? 0, v.far[i] ?? 0];
  if (!(hi > 0)) return null;
  const { z } = at;
  const through = z < lo * (1 - SAME_DEPTH);
  return {
    ...{ z, through, ends: !through && z <= hi * (1 + SAME_DEPTH) },
    own: (v.z[i] ?? NaN) > 0,
  };
}

/** True when more of the views look through the point than end at it. */
function seenThrough(X: Vector3, views: readonly DepthView[]): boolean {
  let balance = 0;
  for (const v of views) {
    const r = readingAt(v, X);
    if (r !== null) balance += Number(r.through) - Number(r.ends);
  }
  return balance > 0;
}

/** The turn (w, x, y, z) that takes the z axis to `n`, of length 1. */
export function turnTo(n: Vector3): [number, number, number, number] {
  if (n[2] < -0.9999) return [0, 1, 0, 0];
  const w = Math.sqrt((1 + n[2]) / 2);
  return [w, -n[1] / (2 * w), n[0] / (2 * w), 0];
}

const logit = (share: number): number => {
  const p = Math.min(0.98, Math.max(0.02, share));
  return Math.log(p / (1 - p));
};

/** The sample taken with the photo: of those near it in time the one whose
 *  camera stood nearest, unless an earlier photo has it. */
function sampleOf(
  photo: DiscPhoto,
  used: ReadonlySet<number>,
): DepthSample | undefined {
  const off = (s: DepthSample): number =>
    Math.hypot(...between(photo.pose.position, s.cameraPos)) +
    Math.hypot(...s.cameraRot.map((q, i) => q - (photo.pose.rotation[i] ?? 0)));
  return photo.depth
    .filter((s) => !used.has(s.timestamp))
    .sort((a, b) => off(a) - off(b))[0];
}

export interface Discs {
  /** {@link ROW} numbers for each disc. */
  readonly data: Float32Array;
  readonly n: number;
  /** Photos that had a depth map to use. */
  readonly views: number;
}

/**
 * The discs of `photos`, photo after photo. A place gets one only where no
 * earlier photo from about as near saw the same surface, and none where the
 * depth maps just before look through it. `bend` is the lens the photos were
 * taken with, when the cameras are for photos freed from it.
 */
export function startDiscs(
  photos: readonly DiscPhoto[],
  bend?: LensBend,
): Discs {
  const rows: number[] = [];
  const taken = new Set<string>();
  const samples = new Set<number>();
  const used: DepthView[] = [];
  /** The view that explained the last place: it mostly explains the next. */
  let last = 0;
  const explained = (X: Vector3, z: number): boolean => {
    const by = (v: DepthView | undefined): boolean => {
      const r = v === undefined ? null : readingAt(v, X);
      return r !== null && r.own && r.z <= NEARER * z && r.ends;
    };
    if (by(used[last])) return true;
    const found = used.findIndex(by);
    if (found < 0) return false;
    last = found;
    return true;
  };

  for (const photo of photos) {
    const { camera, image } = photo;
    const sample = sampleOf(photo, samples);
    if (sample === undefined) continue;
    const view = depthView(sample, camera.width, camera.height);
    if (view === null) continue;
    samples.add(sample.timestamp);
    const smooth = smoothNodes(view);
    const colour = colourSampler(image, 1, 1);
    /** Mean colour change to the pixels left, right, above and below. */
    const texture = (sx: number, sy: number): number => {
      const [dx, dy] = [1 / image.width, 1 / image.height];
      const [l, r] = [colour(sx - dx, sy), colour(sx + dx, sy)];
      const [u, d] = [colour(sx, sy - dy), colour(sx, sy + dy)];
      if (l === null || r === null || u === null || d === null) return 1;
      const change = ([0, 1, 2] as const).reduce<number>(
        (s, k) => s + Math.abs(r[k] - l[k]) + Math.abs(d[k] - u[k]),
        0,
      );
      return change / 6;
    };
    const eye = photo.pose.position;
    const metresPerPx = camera.width / (camera.fx * image.width);
    for (let py = 1; py < image.height; py += 2) {
      for (let px = 1; px < image.width; px += 2) {
        const s = surfaceAt(view, smooth, px / image.width, py / image.height);
        const at = s === null ? null : seenBy(camera, s.X, bend);
        const rgb = at === null ? null : colour(at.sx, at.sy);
        if (s === null || at === null || rgb === null) continue;
        if (explained(s.X, at.z)) continue;
        const rough = texture(at.sx, at.sy);
        const level =
          Math.max(
            0,
            Math.floor(
              Math.log2((PLACE_PX * at.z * metresPerPx) / SMALLEST_PLACE_M),
            ),
          ) + (rough < LOW_TEXTURE ? 2 : rough < SOME_TEXTURE ? 1 : 0);
        const size = SMALLEST_PLACE_M * 2 ** level;
        const key = `${String(level)}:${s.X.map((c) => Math.floor(c / size)).join()}`;
        if (taken.has(key)) continue;
        if (seenThrough(s.X, used.slice(-CHECKED_VIEWS))) continue;
        taken.add(key);
        // At an edge it faces the camera, the least that can go wrong.
        const n = (s.flat ? normalAt(view, smooth, s.node) : null) ??
          unit(between(s.X, eye)) ?? [0, 0, 1];
        const wide = Math.log(SIGMA * size);
        rows.push(...s.X, wide, wide, wide + Math.log(THIN), ...turnTo(n));
        rows.push(...rgb.map(logit), logit(OPACITY), 0, 0);
      }
    }
    used.push(view);
  }
  return {
    data: Float32Array.from(rows),
    n: rows.length / ROW,
    views: used.length,
  };
}
