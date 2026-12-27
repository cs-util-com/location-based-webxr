// What the outline of one flat picture says about a figure: where its head
// ends, where its mouth would be, whether the picture has a background, and
// how the figure looks from behind. Works on plain RGBA pixels.

const SOLID = 127;
/** Pieces this close above each other hang together, part of the height. */
const GAP = 0.004;

/** The opaque runs of every row, joined from the top down: each run knows
 *  what of the figure hangs together above it. */
function runsOf({ width, height, data }) {
  const rows = [];
  // A cut-out picture may have a hair's breadth of nothing between two parts.
  const gap = Math.ceil(height * GAP);
  for (let y = 0; y < height; y++) {
    const row = [];
    let from = -1;
    for (let x = 0; x <= width; x++) {
      const isSolid = x < width && data[(y * width + x) * 4 + 3] > SOLID;
      if (isSolid && from < 0) from = x;
      if (isSolid || from < 0) continue;
      let over = [];
      for (let up = 1; up <= gap && !over.length; up++) over = (rows[y - up] ?? []).filter((r) => r.from < x && from < r.to);
      const wide = x - from;
      const run = { y, from, to: x, wide, over, under: [], area: wide, widest: wide, top: y };
      for (const r of over) {
        r.under.push(run);
        run.area += r.area;
        run.widest = Math.max(run.widest, r.widest);
        run.top = Math.min(run.top, r.top);
      }
      row.push(run);
      from = -1;
    }
    rows.push(row);
  }
  return rows;
}

/** How wide the figure gets below a run within `reach` rows, following it
 *  down where it is widest. */
function widestBelow(run, reach) {
  let widest = run.wide;
  let at = run;
  for (let i = 0; i < reach && at.under.length; i++) {
    at = at.under.reduce((a, b) => (b.wide > a.wide ? b : a));
    widest = Math.max(widest, at.wide);
  }
  return widest;
}

/** A head has at least this part of the figure's area: a hand has less. */
const HEAD_AREA = 0.008;
/** Above this part of the head's and the shoulders' width it is no neck. */
const PINCH = 0.85;
/** How much larger than another a piece must be to be the head instead. */
const AREA_WEIGHT = 0.5;
/** How much a place still counts below which the figure had come apart, as
 *  arms do from a body: that is a waist, or a neck between two plaits. */
const APART = 0.4;
/** How much more a very narrow place counts than a slightly narrow one, as
 *  under a cap that is wider than the face. */
const SHARP = 2;
/** The uppermost place that is at least this good beside the best is the
 *  neck: below it come the waist and the gaps between arms and body. */
const GOOD_ENOUGH = 0.6;

/** The narrowest place under a head: a run that is narrow against what hangs
 *  above it and against what comes below it. */
function pinched(rows, top, tall, total) {
  const reach = Math.round(0.22 * tall);
  const all = [];
  for (let y = top; y < top + 0.6 * tall; y++) {
    for (const run of rows[y] ?? []) {
      run.isApart = run.over.some((o) => o.isApart || (o.under.length > 1 && o.area > 0.08 * total));
      if (run.area < HEAD_AREA * total || run.wide > PINCH * run.widest) continue;
      const pinch = run.wide / Math.min(run.widest, widestBelow(run, reach));
      if (pinch > PINCH) continue;
      // A wrist is narrow too, but only a hand hangs above it.
      const score = (1 - pinch) ** SHARP * (run.area / total) ** AREA_WEIGHT * (1 - 0.6 * ((y - top) / tall)) * (run.isApart ? APART : 1);
      all.push({ run, score });
    }
  }
  if (!all.length) return null;
  const enough = GOOD_ENOUGH * Math.max(...all.map((p) => p.score));
  const first = all.find((p) => p.score >= enough).run.y;
  // The best of the places that belong to this one.
  const near = all.filter((p) => p.run.y < first + 0.1 * tall);
  return near.reduce((a, b) => (b.score > a.score ? b : a)).run;
}

/** Without a neck: where the figure widens most at once, as it does from hair
 *  that hangs over the neck to the shoulders. */
function widening(rows, top, tall) {
  const step = Math.max(2, Math.round(0.02 * tall));
  const wide = (y) => Math.max(0, ...(rows[y] ?? []).map((r) => r.wide));
  let best = { y: -1, by: 1.25 };
  for (let y = top + Math.round(0.12 * tall); y < top + 0.45 * tall; y++) {
    const by = wide(y + step) / Math.max(1, wide(y));
    if (by > best.by) best = { y, by };
  }
  return best.y;
}

const middleRun = (row, x) => row.reduce((a, b) => (away(b, x) < away(a, x) ? b : a));
const away = (r, x) => Math.max(0, r.from - x, x - r.to + 1);

/** All runs that hang together above `run`, itself included. */
function piece(run) {
  const seen = new Set([run]);
  for (const r of seen) r.over.forEach((o) => seen.add(o));
  return [...seen];
}

/** The head above `run`, as the page uses it. */
function headFrom(run, sure) {
  const runs = piece(run);
  // Around the mouth the head is as wide as the face, a hat or hair is not:
  // so its widths near the neck count, not the widest of all.
  const high = run.y - run.top;
  const low = runs.filter((r) => r.y > run.y - 0.45 * high).map((r) => r.wide).sort((a, b) => a - b);
  const face = Math.min(low[low.length >> 1] ?? run.wide, 1.1 * high);
  return {
    sure,
    crown: run.top,
    neck: run.y,
    left: run.from,
    right: run.to,
    mouth: Math.round(run.y - Math.min(0.34 * face, 0.4 * high)),
    /** Which pixels belong to the head: `[row, from, to)`. */
    runs: runs.map((r) => [r.y, r.from, r.to]),
  };
}

/**
 * Finds the head of a figure.
 * @param {{ width: number, height: number, data: ArrayLike<number> }} image
 * @returns {{ sure: "neck" | "shoulders" | "guess" | "none", crown: number,
 *   neck: number, left: number, right: number, mouth: number,
 *   runs: [number, number, number][] }} rows and columns in px. "neck": a
 *   narrow place was seen. "shoulders": none, but the figure widens there.
 *   "guess": neither, so it is a third of the figure. "none": nothing opaque.
 */
export function findHead(image) {
  const rows = runsOf(image);
  const top = rows.findIndex((r) => r.length > 0);
  if (top < 0) return { sure: "none", crown: 0, neck: 0, left: 0, right: 0, mouth: 0, runs: [] };
  const tall = rows.findLastIndex((r) => r.length > 0) + 1 - top;
  const total = rows.flat().reduce((sum, r) => sum + r.wide, 0);
  const best = pinched(rows, top, tall, total);
  if (best) {
    // High on the neck: what the head keeps of it swings out beside the body.
    let run = best;
    while (run.over.length === 1 && run.over[0].wide <= best.wide * 1.04) run = run.over[0];
    let end = best;
    while (end.under.length === 1 && end.under[0].wide <= best.wide * 1.04) end = end.under[0];
    for (let n = Math.round((end.y - run.y) * 0.35); n > 0; n--) run = run.under[0];
    return headFrom(run, "neck");
  }
  const shoulders = widening(rows, top, tall);
  const y = shoulders < 0 ? top + Math.round(tall / 3) : shoulders;
  const row = rows[y].length ? rows[y] : rows.slice(y).find((r) => r.length);
  return headFrom(
    row.reduce((a, b) => (b.wide > a.wide ? b : a)),
    shoulders < 0 ? "guess" : "shoulders",
  );
}

/** The head when a person has put the neck into row `y` themselves. */
export function headAt(image, y, column) {
  const rows = runsOf(image);
  const row = rows[Math.max(0, Math.min(image.height - 1, Math.round(y)))];
  if (!row?.length) return findHead(image);
  return headFrom(middleRun(row, column), "neck");
}

/** The smallest box around all that is opaque, or null. */
export function boxOf({ width, height, data }) {
  let [x0, y0, x1, y1] = [width, height, 0, 0];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] <= SOLID) continue;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x + 1);
      y0 = Math.min(y0, y);
      y1 = y + 1;
    }
  }
  return x1 > x0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

const apart = (data, o, [r, g, b]) => Math.max(Math.abs(data[o] - r), Math.abs(data[o + 1] - g), Math.abs(data[o + 2] - b));

/** Every pixel on the picture's edge, except the lower one: many figures
 *  stand on it or are cut off by it. */
function* edge({ width, height }) {
  for (let x = 0; x < width; x++) yield x;
  for (let y = 1; y < height; y++) {
    yield y * width;
    yield y * width + width - 1;
  }
}

/**
 * Whether the picture has something behind the figure.
 * @returns {{ kind: "none" } | { kind: "plain", colour: number[] } | { kind: "busy" }}
 *   "plain" is one even colour, which `withoutPlain` can take away.
 */
export function backgroundOf(image, tolerance = 28) {
  const { data } = image;
  const solid = [];
  let count = 0;
  for (const i of edge(image)) {
    count++;
    if (data[i * 4 + 3] > SOLID) solid.push(i * 4);
  }
  // A cut-out figure may touch the edge with a hand or a hat.
  if (solid.length < 0.6 * count) return { kind: "none" };
  const colour = [0, 1, 2].map((c) => solid.map((o) => data[o + c]).sort((a, b) => a - b)[solid.length >> 1]);
  const alike = solid.filter((o) => apart(data, o, colour) <= tolerance).length;
  return alike > 0.9 * solid.length ? { kind: "plain", colour } : { kind: "busy" };
}

/** A copy without the even colour that reaches in from the edge. The same
 *  colour inside the figure stays, as the white of an eye. */
export function withoutPlain(image, colour, tolerance = 40) {
  const { width, height } = image;
  const data = new Uint8ClampedArray(image.data);
  const seen = new Uint8Array(width * height);
  const todo = [];
  const visit = (i) => {
    if (seen[i]) return;
    seen[i] = 1;
    if (data[i * 4 + 3] > SOLID && apart(data, i * 4, colour) > tolerance) return;
    data[i * 4 + 3] = 0;
    todo.push(i);
  };
  for (const i of edge(image)) visit(i);
  for (let x = 0; x < width; x++) visit((height - 1) * width + x);
  while (todo.length) {
    const i = todo.pop();
    const x = i % width;
    if (x > 0) visit(i - 1);
    if (x < width - 1) visit(i + 1);
    if (i >= width) visit(i - width);
    if (i < width * (height - 1)) visit(i + width);
  }
  return { width, height, data };
}

/**
 * The figure from behind, made of its front and not yet mirrored: what wraps
 * round the outline (hair, a coat) is carried on across the inside, which
 * takes the face away.
 */
export function backOf(image) {
  const { width, height } = image;
  const data = new Uint8ClampedArray(image.data);
  const ink = Math.round(height * 0.009);
  const deep = Math.round(height * 0.018);
  const reach = Math.round(height * 0.055);
  const light = (o) => image.data[o] * 0.3 + image.data[o + 1] * 0.6 + image.data[o + 2] * 0.1;
  const isWide = (r) => r.wide > 2 * deep;
  const widest = (list) => list.filter(isWide).reduce((a, b) => (a && a.wide >= b.wide ? a : b), null);
  // The middle one of the rows around, since a cuff would become a stripe;
  // of the same piece only, so that an arm gives nothing to the head.
  const middle = (run, place) => {
    const near = [run];
    for (const way of ["over", "under"]) {
      for (let r = widest(run[way]), n = 0; r && n < reach; r = widest(r[way]), n++) near.push(r);
    }
    const all = near.map(place).sort((a, b) => light(a) - light(b));
    return all[all.length >> 1];
  };
  const left = (r) => (r.y * width + r.from + deep) * 4;
  const right = (r) => (r.y * width + r.to - 1 - deep) * 4;
  for (const r of runsOf(image).flat().filter(isWide)) {
    const [l, m] = [middle(r, left), middle(r, right)];
    for (let x = r.from + ink; x < r.to - ink; x++) {
      const part = (x - r.from) / r.wide;
      for (let c = 0; c < 3; c++) {
        data[(r.y * width + x) * 4 + c] = image.data[l + c] * (1 - part) + image.data[m + c] * part;
      }
    }
  }
  return { width, height, data };
}
