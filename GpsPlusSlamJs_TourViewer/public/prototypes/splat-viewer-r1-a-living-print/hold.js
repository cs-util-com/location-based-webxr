/**
 * The pure maths of the living print: the walked line, the line guessed for
 * a file that does not hold it, and the hold that keeps the view inside the
 * part of a stretch that looks right. No DOM, no three.js.
 *
 * A view is { s, side, yaw, pitch }: metres along the walk, metres to the
 * right of it, degrees to the right of its heading, degrees up. What the hand
 * asks for (`asked`) may lie anywhere; `heldView` turns it into what is shown.
 */

const EYE_M = 1.5;
/** The point the view turns about lies this far ahead of the person. */
const PIVOT_M = 3;
/** The least that has to lie ahead at the end of a stretch. */
const AHEAD_M = 11;
const RAD = Math.PI / 180;

/** The two strengths to compare. Metres and degrees; each `...Give` is how
 *  far a pull can go past the border before it springs back. */
export const HOLDS = {
  soft: { side: 2.2, sideGive: 1.2, yaw: 100, yawGive: 30, up: 30, down: 35, pitchGive: 12, alongGive: 1.5 },
  firm: { side: 0.6, sideGive: 0.25, yaw: 40, yawGive: 8, up: 14, down: 18, pitchGive: 4, alongGive: 0.4 },
};

const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
const quantile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];

/** `x` inside [min, max] unchanged; outside it follows ever less, never
 *  further than `give`. */
export function rubber(x, min, max, give) {
  if (x > max) return max + give * (1 - Math.exp((max - x) / give));
  if (x < min) return min - give * (1 - Math.exp((x - min) / give));
  return x;
}

/** `points`: [x, y, z, metres] in walking order. */
export function makeLine(points) {
  const first = points[0];
  const last = points[points.length - 1];
  const placeAt = (s) => {
    if (s <= first[3]) return first.slice(0, 3);
    if (s >= last[3]) return last.slice(0, 3);
    let i = 1;
    while (points[i][3] < s) i++;
    const a = points[i - 1];
    const b = points[i];
    const t = (s - a[3]) / (b[3] - a[3] || 1);
    return [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * t);
  };
  return {
    points,
    fromM: first[3],
    toM: last[3],
    /** The place and the level heading [x, z], smoothed over 4 m. */
    at(s) {
      const m = clamp(s, first[3], last[3]);
      const a = placeAt(m - 2);
      const b = placeAt(m + 2);
      const n = Math.hypot(b[0] - a[0], b[2] - a[2]);
      return { p: placeAt(m), dir: n > 0 ? [(b[0] - a[0]) / n, (b[2] - a[2]) / n] : [0, -1] };
    },
    /** The nearest place of the line between two distances. */
    nearest(x, z, min, max) {
      let best = { s: min, d: Infinity };
      const test = (s, px, pz) => {
        const d = Math.hypot(x - px, z - pz);
        if (d < best.d) best = { s, d };
      };
      for (const s of [min, max]) test(s, placeAt(s)[0], placeAt(s)[2]);
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1];
        const b = points[i];
        const dx = b[0] - a[0];
        const dz = b[2] - a[2];
        const t = clamp(((x - a[0]) * dx + (z - a[2]) * dz) / (dx * dx + dz * dz || 1), 0, 1);
        const s = a[3] + t * (b[3] - a[3]);
        if (s >= min && s <= max) test(s, a[0] + dx * t, a[2] + dz * t);
      }
      return best;
    },
  };
}

/** Every k-th splat, so that a guess costs the same for any file. */
function sample(points, most = 6000) {
  const count = points.length / 3;
  const step = Math.max(1, Math.floor(count / most));
  const out = [];
  for (let i = 0; i < count; i += step) out.push([points[i * 3], points[i * 3 + 1], points[i * 3 + 2]]);
  return out;
}

/** One entry per half-metre square of ground, so that a dense thing (a tree
 *  crown) weighs no more than the bare wall opposite. */
function footprint(points) {
  const cells = new Map();
  for (const [x, , z] of points) cells.set(`${Math.round(x * 2)},${Math.round(z * 2)}`, [x, z]);
  return [...cells.values()];
}

const middle = (values) => quantile([...values].sort((a, b) => a - b), 0.5);

/** The level direction in which the points around a centre reach furthest. */
function longAxis(points, [cx, cz]) {
  const far = points.map(([x, , z]) => Math.hypot(x - cx, z - cz)).sort((a, b) => a - b);
  const reach = quantile(far, 0.9);
  let xx = 0;
  let zz = 0;
  let xz = 0;
  for (const [x, , z] of points) {
    const dx = x - cx;
    const dz = z - cz;
    if (Math.hypot(dx, dz) > reach) continue;
    xx += dx * dx;
    zz += dz * dz;
    xz += dx * dz;
  }
  const a = 0.5 * Math.atan2(2 * xz, xx - zz);
  return [Math.cos(a), Math.sin(a)];
}

/**
 * The line of a file that does not hold it: through the middle of each
 * stretch's splats, at eye height above the ground found there.
 * `stretches`: { fromM, toM, points: Float32Array | null } in walking order.
 * It assumes what the trainer's files keep: metres, y up, and a recording
 * that began near the origin (that decides which end of a lone stretch is
 * its start).
 */
export function estimateLine(stretches) {
  const known = stretches
    .filter((s) => s.points !== null && s.points.length > 0)
    .map((s) => {
      const points = sample(s.points);
      const ground = footprint(points);
      const c = [middle(ground.map((p) => p[0])), middle(ground.map((p) => p[1]))];
      const near = points.filter((p) => Math.hypot(p[0] - c[0], p[2] - c[1]) < 4);
      const heights = (near.length > 20 ? near : points).map((p) => p[1]).sort((a, b) => a - b);
      return { s, points, c, m: (s.fromM + s.toM) / 2, eye: quantile(heights, 0.12) + EYE_M };
    });
  if (known.length === 0) return makeLine([[0, 0, 0, 0], [0, 0, -1, 1]]);
  const first = known[0];
  const last = known[known.length - 1];
  const headingOf = (i) => {
    const a = known[Math.max(0, i - 1)].c;
    const b = known[Math.min(known.length - 1, i + 1)].c;
    const n = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (n > 1) return [(b[0] - a[0]) / n, (b[1] - a[1]) / n];
    const { points, c } = known[i];
    const axis = longAxis(points, c);
    const away = axis[0] * c[0] + axis[1] * c[1];
    return away < 0 ? [-axis[0], -axis[1]] : axis;
  };
  const end = (k, heading, m) => [
    k.c[0] + heading[0] * (m - k.m),
    k.eye,
    k.c[1] + heading[1] * (m - k.m),
    m,
  ];
  return makeLine([
    end(first, headingOf(0), first.s.fromM),
    ...known.map((k) => [k.c[0], k.eye, k.c[1], k.m]),
    end(last, headingOf(known.length - 1), last.s.toM),
  ]);
}

/** Between which metres a stretch may be walked: only as far as enough of
 *  it still lies ahead. */
export function stretchLimits(line, { fromM, toM, points }) {
  const end = line.at(line.toM);
  const along = sample(points, 2000)
    .map(([x, , z]) => {
      const beyond = (x - end.p[0]) * end.dir[0] + (z - end.p[2]) * end.dir[1];
      return beyond > 0 ? line.toM + beyond : line.nearest(x, z, line.fromM, line.toM).s;
    })
    .sort((a, b) => a - b);
  const min = clamp(quantile(along, 0.03), fromM, toM);
  return { min, max: clamp(quantile(along, 0.97) - AHEAD_M, Math.min(min + 2, toM), toM) };
}

/** The view every stretch opens with. */
export const firstView = (limits) => ({ s: limits.min, side: 0, yaw: 0, pitch: -4 });

/** Turns the view about the point ahead: degrees to the right and up. Past
 *  the border of `hold` only the head turns, so that a pull that springs back
 *  leaves the person where they were. */
export function orbitStep(v, right, up, hold = null) {
  const yaw = v.yaw + right;
  const inside = (a) => RAD * (hold === null ? a : clamp(a, -hold.yaw, hold.yaw));
  const [a, b] = [inside(v.yaw), inside(yaw)];
  return {
    s: v.s + PIVOT_M * (Math.cos(a) - Math.cos(b)),
    side: v.side + PIVOT_M * (Math.sin(a) - Math.sin(b)),
    yaw,
    pitch: v.pitch + up,
  };
}

/** Walks: metres towards where the view looks, metres to its right. */
export function walkStep(v, forward, right) {
  const [c, n] = [Math.cos(v.yaw * RAD), Math.sin(v.yaw * RAD)];
  return { ...v, s: v.s + forward * c - right * n, side: v.side + forward * n + right * c };
}

/** The nearest view inside the hold: where a view springs back to. */
export function settle(v, hold, limits) {
  return {
    s: clamp(v.s, limits.min, limits.max),
    side: clamp(v.side, -hold.side, hold.side),
    yaw: clamp(v.yaw, -hold.yaw, hold.yaw),
    pitch: clamp(v.pitch, -hold.down, hold.up),
  };
}

/**
 * What is shown for what the hand asks: held softly at every border.
 * `over` is 0 inside and nears 1 at the end of the give; `ahead` is the
 * same for the ends of the stretch alone, negative towards its start.
 */
export function heldView(v, hold, limits) {
  const shown = {
    s: rubber(v.s, limits.min, limits.max, hold.alongGive),
    side: rubber(v.side, -hold.side, hold.side, hold.sideGive),
    yaw: rubber(v.yaw, -hold.yaw, hold.yaw, hold.yawGive),
    pitch: rubber(v.pitch, -hold.down, hold.up, hold.pitchGive),
  };
  const rest = settle(shown, hold, limits);
  const ahead = (shown.s - rest.s) / hold.alongGive;
  const over = Math.max(
    Math.abs(ahead),
    Math.abs(shown.side - rest.side) / hold.sideGive,
    Math.abs(shown.yaw - rest.yaw) / hold.yawGive,
    Math.abs(shown.pitch - rest.pitch) / hold.pitchGive,
  );
  return { ...shown, ahead, over: Math.min(1, over) };
}

/* ----- where the picture is taken from ----- */

/** Vertical lens of the drawn stills, whose shape is 4 : 3. */
export const STILL_FOV = 70;
const STILL_ASPECT = 4 / 3;

/** The vertical lens that shows what the still shows once it is cropped to
 *  fill a window of this shape. */
export function liveFov(aspect) {
  if (aspect <= STILL_ASPECT) return STILL_FOV;
  return (2 * Math.atan((Math.tan((STILL_FOV / 2) * RAD) * STILL_ASPECT) / aspect)) / RAD;
}

/** A level heading and a pitch as the three axes of a camera that is never
 *  tilted: f ahead, r right, u up. */
function axes([hx, hz], pitch) {
  const [c, n] = [Math.cos(pitch * RAD), Math.sin(pitch * RAD)];
  return { f: [hx * c, n, hz * c], r: [-hz, 0, hx], u: [-hx * n, c, -hz * n] };
}

const turned = ([x, z], yaw) => {
  const [c, n] = [Math.cos(yaw * RAD), Math.sin(yaw * RAD)];
  return [x * c - z * n, z * c + x * n];
};

export function poseOf(line, v) {
  const { p, dir } = line.at(v.s);
  const out = v.s - clamp(v.s, line.fromM, line.toM);
  return {
    p: [p[0] - dir[1] * v.side + dir[0] * out, p[1], p[2] + dir[0] * v.side + dir[1] * out],
    ...axes(turned(dir, v.yaw), v.pitch),
  };
}

/** Where a point lies in the picture, -1..1 to the right and up; null when it
 *  is behind. `eye` is the sideways and upward shift of a head that looks
 *  through the paper at `eye.paper` metres. */
export function project(pose, fov, aspect, q, eye = { x: 0, y: 0, paper: 1 }) {
  const d = [q[0] - pose.p[0], q[1] - pose.p[1], q[2] - pose.p[2]];
  const dot = (a) => a[0] * d[0] + a[1] * d[1] + a[2] * d[2];
  const z = dot(pose.f);
  if (z < 0.1) return null;
  const k = 1 / Math.tan((fov / 2) * RAD);
  return {
    x: (k / aspect) * ((dot(pose.r) - eye.x) / z + eye.x / eye.paper),
    y: k * ((dot(pose.u) - eye.y) / z + eye.y / eye.paper),
    z,
  };
}

export const OVERVIEW_HOLD = { yaw: 45, pitch: 18, near: 0.35, yawGive: 12, pitchGive: 6 };
export const OVERVIEW_START = { yaw: 0, pitch: 0, zoom: 1, s: null };

export function heldOverview(v) {
  const h = OVERVIEW_HOLD;
  const yaw = rubber(v.yaw, -h.yaw, h.yaw, h.yawGive);
  const pitch = rubber(v.pitch, -h.pitch, h.pitch, h.pitchGive);
  return { yaw, pitch, zoom: clamp(v.zoom, h.near, 1), s: v.s, over: 0, ahead: 0 };
}

export function settleOverview(v) {
  const h = OVERVIEW_HOLD;
  return {
    yaw: clamp(v.yaw, -h.yaw, h.yaw),
    pitch: clamp(v.pitch, -h.pitch, h.pitch),
    zoom: clamp(v.zoom, h.near, 1),
    s: v.s,
  };
}

/**
 * The whole walk from above: running to the right in a wide window, upwards
 * in a tall one, as close as it fits. Closer in (`zoom` below 1) it looks at
 * the metre `s`.
 */
export function overviewPose(line, aspect, v = OVERVIEW_START) {
  const fov = 40;
  const a = line.at(line.fromM).p;
  const b = line.at(line.toM).p;
  const n = Math.hypot(b[0] - a[0], b[2] - a[2]);
  const walk = n > 1 ? [(b[0] - a[0]) / n, (b[2] - a[2]) / n] : line.at(line.fromM).dir;
  const wide = aspect > 1;
  const base = wide ? [walk[1], -walk[0]] : walk;
  const xs = line.points.map((p) => p[0]);
  const zs = line.points.map((p) => p[2]);
  const mid = [
    (Math.min(...xs) + Math.max(...xs)) / 2,
    line.at((line.fromM + line.toM) / 2).p[1],
    (Math.min(...zs) + Math.max(...zs)) / 2,
  ];
  const corners = line.points.flatMap((p) =>
    [[-6, 0], [6, 0], [0, -6], [0, 6]].map(([x, z]) => [p[0] + x, p[1], p[2] + z]),
  );
  const at = (centre, basis, far) => ({
    p: centre.map((c, k) => c - basis.f[k] * far),
    ...basis,
    fov,
    far,
  });
  const fits = (far) => {
    const pose = at(mid, axes(base, wide ? -42 : -52), far);
    return corners.every((q) => {
      const s = project(pose, fov, aspect, q);
      return s !== null && Math.abs(s.x) < 0.94 && Math.abs(s.y) < 0.9;
    });
  };
  let [near, far] = [5, 4000];
  for (let i = 0; i < 24; i++) {
    const half = (near + far) / 2;
    if (fits(half)) far = half;
    else near = half;
  }
  const t = (1 - v.zoom) / (1 - OVERVIEW_HOLD.near);
  const look = line.at(v.s ?? (line.fromM + line.toM) / 2).p;
  const centre = mid.map((m, k) => m + (look[k] - m) * t);
  return at(centre, axes(turned(base, v.yaw), (wide ? -42 : -52) + v.pitch), far * v.zoom);
}

/** Where to stand to look at a spot: about three metres in front of it, on
 *  the side the person comes from, never outside the hold. */
export function goTo(line, spot, from, hold, limits) {
  const near = line.nearest(spot[0], spot[2], line.fromM, line.toM);
  const { p, dir } = line.at(near.s);
  const right = (spot[0] - p[0]) * -dir[1] + (spot[2] - p[2]) * dir[0];
  const backwards = near.s < from.s - 1 && Math.abs(from.yaw) > 90 ? -1 : 1;
  const side = clamp(right * 0.4, -hold.side, hold.side);
  const beside = Math.abs(right - side);
  const steepest = Math.min(hold.yaw, 75) * 0.9;
  const back = Math.max(Math.sqrt(Math.max(0, 9 - beside * beside)), beside / Math.tan(steepest * RAD));
  const s = clamp(near.s - back * backwards, limits.min, limits.max);
  const here = line.at(s);
  const eye = [here.p[0] - here.dir[1] * side, here.p[1], here.p[2] + here.dir[0] * side];
  const d = [spot[0] - eye[0], spot[1] - eye[1], spot[2] - eye[2]];
  const ahead = d[0] * here.dir[0] + d[2] * here.dir[1];
  const across = d[0] * -here.dir[1] + d[2] * here.dir[0];
  return settle(
    {
      s,
      side,
      yaw: Math.atan2(across, ahead) / RAD,
      pitch: (Math.atan2(d[1], Math.hypot(ahead, across)) / RAD) * 0.6,
    },
    hold,
    limits,
  );
}
