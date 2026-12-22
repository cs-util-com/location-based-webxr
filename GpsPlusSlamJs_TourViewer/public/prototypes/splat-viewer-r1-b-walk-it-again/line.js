/**
 * The walked line: smoothing one that is known, guessing one that is not,
 * and answering "where am I at metre m, and which way does the walk go".
 * No library and no DOM, so line-check.mjs can measure the guess in Node.
 *
 * A line is a list of pieces, each an unbroken run of points
 * [x, y, z, metre] at eye height. Between two pieces the view cuts.
 */

export const EYE_M = 1.5;
/** Ends of two guessed stretches nearer than this are drawn together. */
const JOIN_M = 10;
const STEP_M = 0.25;

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

/** Even spacing, and the hand's wobble averaged away (a Gaussian over about
 *  a step and a half): a camera that repeats every sway is what makes
 *  people dizzy. */
export function smoothPiece(points, sigmaM = 0.6) {
  const from = points[0][3];
  const to = points.at(-1)[3];
  const raw = (m) => {
    let i = 1;
    while (i < points.length - 1 && points[i][3] < m) i++;
    const [a, b] = [points[i - 1], points[i]];
    const t = clamp((m - a[3]) / (b[3] - a[3] || 1), 0, 1);
    return [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * t);
  };
  const n = Math.max(1, Math.round((to - from) / STEP_M));
  const even = Array.from({ length: n + 1 }, (_, i) => raw(from + ((to - from) * i) / n));
  const reach = Math.ceil((3 * sigmaM) / STEP_M);
  return even.map((_, i) => {
    // The window shrinks evenly towards both ends, so the ends stay put.
    const r = Math.min(reach, i, n - i);
    let sum = 0;
    const p = [0, 0, 0];
    for (let j = -r; j <= r; j++) {
      const w = Math.exp(-((j * STEP_M) ** 2) / (2 * sigmaM ** 2));
      sum += w;
      for (let k = 0; k < 3; k++) p[k] += even[i + j][k] * w;
    }
    return [...p.map((v) => v / sum), from + ((to - from) * i) / n];
  });
}

/** Position on a line at metre m, and the walk's direction there as a yaw
 *  (0 looks along -z). The direction is that of the next few metres, so the
 *  head turns into a bend before the feet do. */
export function placeAt(pieces, m, aheadM = 3) {
  const piece =
    pieces.find((p) => m <= p.at(-1)[3]) ?? pieces.at(-1);
  const at = (metre) => {
    const from = piece[0][3];
    const to = piece.at(-1)[3];
    const x = (clamp((metre - from) / (to - from || 1), 0, 1)) * (piece.length - 1);
    const i = Math.min(piece.length - 2, Math.floor(x));
    const t = x - i;
    return [0, 1, 2].map((k) => piece[i][k] + (piece[i + 1][k] - piece[i][k]) * t);
  };
  const p = at(m);
  const end = piece.at(-1)[3];
  const b = at(Math.min(end, m + aheadM));
  const a = at(Math.min(m, end - aheadM) - 0.5);
  return { p, yaw: Math.atan2(-(b[0] - a[0]), -(b[2] - a[2])) };
}

/** Positions and opacities of a splat PLY, thinned to about `most` points. */
export function readPoints(ply, most = 60_000) {
  const bytes = new Uint8Array(ply);
  const text = new TextDecoder('latin1').decode(bytes.subarray(0, 8192));
  const endTag = text.indexOf('end_header\n');
  if (endTag < 0) throw new Error('not a PLY file');
  const count = Number(/element vertex (\d+)/.exec(text)?.[1]);
  const fields = [...text.slice(0, endTag).matchAll(/property float (\S+)/g)].map((f) => f[1]);
  const [x, y, z, o] = ['x', 'y', 'z', 'opacity'].map((f) => fields.indexOf(f));
  const stride = fields.length * 4;
  const start = endTag + 'end_header\n'.length;
  if (!(count > 0) || x < 0 || o < 0 || bytes.length < start + count * stride) {
    throw new Error('the PLY file is damaged');
  }
  const view = new DataView(ply, start);
  const every = Math.max(1, Math.floor(count / most));
  const points = [];
  for (let i = 0; i < count; i += every) {
    const at = i * stride;
    const alpha = 1 / (1 + Math.exp(-view.getFloat32(at + o * 4, true)));
    if (alpha < 0.3) continue;
    points.push([x, y, z].map((f) => view.getFloat32(at + f * 4, true)));
  }
  return { count, points };
}

const quantile = (values, q) => {
  const s = values.toSorted((a, b) => a - b);
  return s[Math.floor(clamp(q, 0, 1) * (s.length - 1))];
};

/**
 * Where somebody probably walked through one stretch, from its splats alone:
 * along the cloud's long axis, over ground, through the gap that nothing
 * stands in at body height, as near to the middle as that allows, and as
 * straight as that allows. Its length comes from the manifest. Which end is
 * the start is not known here.
 * @returns points [x, y, z] about every half metre, or null without ground.
 */
export function guessStretch(points, lengthM) {
  if (points.length < 200) return null;
  const mid = [quantile(points.map((p) => p[0]), 0.5), quantile(points.map((p) => p[2]), 0.5)];
  // The long axis: the direction the points spread along the most.
  let [xx, xz, zz] = [0, 0, 0];
  for (const p of points) {
    const [a, b] = [p[0] - mid[0], p[2] - mid[1]];
    xx += a * a;
    xz += a * b;
    zz += b * b;
  }
  const angle = 0.5 * Math.atan2(2 * xz, xx - zz);
  const u = [Math.cos(angle), Math.sin(angle)];
  const along = (p) => (p[0] - mid[0]) * u[0] + (p[2] - mid[1]) * u[1];
  const side = (p) => -(p[0] - mid[0]) * u[1] + (p[2] - mid[1]) * u[0];

  const [ds, dv] = [0.5, 0.25];
  const half = lengthM / 2;
  const width = 10;
  const rows = Math.max(2, Math.round(lengthM / ds) + 1);
  const cols = Math.round((2 * width) / dv) + 1;
  // Ground height per 2 m along the axis: a low quantile, so a few splats
  // under the ground do not count.
  const bands = Math.ceil(lengthM / 2) + 1;
  const heights = Array.from({ length: bands }, () => []);
  const near = [];
  for (const p of points) {
    const s = along(p) + half;
    const v = side(p);
    if (s < 0 || s > lengthM || Math.abs(v) > width) continue;
    near.push([s, v, p[1]]);
    heights[Math.min(bands - 1, Math.floor(s / 2))].push(p[1]);
  }
  if (near.length < 200) return null;
  const all = quantile(near.map((p) => p[2]), 0.1);
  const ground = heights.map((h) => (h.length < 20 ? all : quantile(h, 0.1)));
  const floor = (s) => {
    const x = clamp(s / 2 - 0.5, 0, bands - 1);
    const i = Math.min(bands - 2, Math.floor(x));
    return ground[i] + (ground[i + 1] - ground[i]) * (x - i);
  };

  const solid = new Float32Array(rows * cols);
  const sides = Array.from({ length: rows }, () => []);
  for (const [s, v, y] of near) {
    const h = y - floor(s);
    const r = Math.min(rows - 1, Math.round(s / ds));
    if (Math.abs(h) < 0.3) sides[r].push(v);
    if (h < 0.5 || h > 1.9) continue;
    const c = Math.round((v + width) / dv);
    for (let j = -2; j <= 2; j++) if (c + j >= 0 && c + j < cols) solid[r * cols + c + j] += 1;
  }
  const typical = quantile([...solid].filter((n) => n > 0), 0.95) || 1;
  // The middle of the ground within 3 m along the axis.
  const middle = sides.map((_, r) => {
    const here = sides.slice(Math.max(0, r - 6), r + 7).flat();
    return here.length < 20 ? 0 : (quantile(here, 0.05) + quantile(here, 0.95)) / 2;
  });

  // The cheapest way from one end to the other, row by row.
  let best = new Float64Array(cols);
  const from = [];
  for (let r = 0; r < rows; r++) {
    const next = new Float64Array(cols);
    const back = new Int16Array(cols);
    for (let c = 0; c < cols; c++) {
      let [low, at] = [r === 0 ? 0 : Infinity, c];
      if (r > 0) {
        for (let j = -2; j <= 2; j++) {
          const cost = (best[c + j] ?? Infinity) + 0.6 * j * j;
          if (cost < low) [low, at] = [cost, c + j];
        }
      }
      const off = c * dv - width - middle[r];
      next[c] = low + 2 * Math.min(3, solid[r * cols + c] / typical) + 0.15 * off * off;
      back[c] = at;
    }
    from.push(back);
    best = next;
  }
  let c = best.indexOf(Math.min(...best));
  const line = [];
  for (let r = rows - 1; r >= 0; r--) {
    const s = Math.min(lengthM, r * ds) - half;
    const v = c * dv - width;
    line.push([mid[0] + s * u[0] - v * u[1], floor(s + half) + EYE_M, mid[1] + s * u[1] + v * u[0]]);
    c = from[r][c];
  }
  return line.reverse();
}

const gap = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);

/** Guessed stretches put in order: each turned so that its start is near the
 *  end of the one before, near ends drawn together, and metres added.
 *  @param guesses [{ fromM, toM, points | null }] in walk order */
export function joinGuesses(guesses) {
  const found = guesses.filter((g) => g.points !== null);
  if (found.length === 0) return [];
  // Each stretch forwards or backwards: the cheapest chain of gaps. A
  // recording starts near its own origin, which decides the first one when
  // nothing else does.
  const ends = found.map((g) => [
    [g.points[0], g.points.at(-1)],
    [g.points.at(-1), g.points[0]],
  ]);
  let costs = ends[0].map(([start]) => 0.2 * Math.hypot(start[0], start[2]));
  const backs = [];
  for (let i = 1; i < ends.length; i++) {
    const back = [0, 0];
    costs = ends[i].map(([start], way) => {
      const options = [0, 1].map((w) => costs[w] + gap(ends[i - 1][w][1], start));
      back[way] = options[0] <= options[1] ? 0 : 1;
      return options[back[way]];
    });
    backs.push(back);
  }
  let way = costs[0] <= costs[1] ? 0 : 1;
  for (let i = found.length - 1; i >= 0; i--) {
    if (way === 1) found[i] = { ...found[i], points: found[i].points.toReversed() };
    if (i > 0) way = backs[i - 1][way];
  }

  const measured = found.map(({ fromM, toM, points }) => {
    const n = points.length - 1;
    return points.map((p, i) => [...p, fromM + ((toM - fromM) * i) / n]);
  });
  const pieces = [measured[0]];
  for (let i = 1; i < measured.length; i++) {
    const a = pieces.at(-1);
    const b = measured[i];
    const neighbours = Math.abs(found[i].fromM - found[i - 1].toM) < 1;
    if (!neighbours || gap(a.at(-1), b[0]) > JOIN_M) {
      pieces.push(b);
      continue;
    }
    const seam = b[0][3];
    const meet = [0, 1, 2].map((k) => (a.at(-1)[k] + b[0][k]) / 2);
    const pull = (points, end) =>
      points.map((p) => {
        const t = clamp(1 - Math.abs(p[3] - seam) / 8, 0, 1) ** 2;
        return [...[0, 1, 2].map((k) => p[k] + (meet[k] - end[k]) * t), p[3]];
      });
    pieces[pieces.length - 1] = pull(a, a.at(-1)).concat(pull(b, b[0]).slice(1));
  }
  return pieces;
}
