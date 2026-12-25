// Finds the pitch of a voice, and in every voiced stretch the same point of
// each of its periods. Both work on a thinned copy of the sound, which is
// enough for pitch and four times cheaper at 48 kHz.
import { createReader } from "./resample.js";

/** The pitches looked for, Hz: a bass voice up to an adult's squeak. */
const LOWEST = 50;
const HIGHEST = 650;
const HOP_S = 0.005;
/** Length of the piece that is compared with itself. */
const PIECE_S = 0.02;
const THIN_HZ = 11000;
/** Likeness from which a piece counts as voiced. */
const VOICED_FROM = 0.5;
/** Quieter than this against the loud parts, a piece is no voice. */
const QUIET = 0.012;
const SILENT = 1e-4;
/** What a period twice as long loses, so that the shorter one wins a tie. */
const LONG_COST = 0.03;
/** Cost of a leap by an octave from one piece to the next, and of a change
 *  between voiced and not. */
const LEAP_COST = 0.7;
const SWITCH_COST = 0.25;
/** A shorter voiced stretch is a chance likeness. */
const SHORTEST_S = 0.03;
const KEPT = 6;
/** A voice's first and last periods are weak and uneven. Left as they were
 *  they would stay behind at the old pitch, so a stretch grows over them while
 *  they still resemble their neighbour, are not much quieter, and are not hiss:
 *  most of them lies below `LOW_HZ`. */
const GROW = Object.freeze({ mostS: 0.08, like: 0.3, quieter: 0.01, low: 0.35 });
const LOW_HZ = 900;
/** Two stretches this many periods apart are one. */
const JOIN = 1.7;

function thin(x, rate) {
  const by = Math.max(1, Math.floor(rate / THIN_HZ));
  const read = createReader(x, by);
  const y = new Float32Array(Math.ceil(x.length / by));
  // Takes away what lies below any voice: rumble, wind, a constant.
  const keep = Math.exp((-2 * Math.PI * 40 * by) / rate);
  let before = 0;
  let out = 0;
  for (let n = 0; n < y.length; n++) {
    const now = by === 1 ? x[n] : read(n * by);
    out = keep * (out + now - before);
    before = now;
    y[n] = out;
  }
  return { y, by, rate: rate / by };
}

/** The best periods of the piece around `centre`: `{ lag, like }`. */
function candidates(y, energy, centre, piece, shortest, longest, like) {
  for (let lag = shortest - 1; lag <= longest + 1; lag++) {
    const from = centre - ((piece + lag) >> 1);
    if (from < 0 || from + piece + lag > y.length) {
      like[lag] = 0;
      continue;
    }
    let ab = 0;
    for (let n = from; n < from + piece; n++) ab += y[n] * y[n + lag];
    const aa = energy[from + piece] - energy[from];
    const bb = energy[from + lag + piece] - energy[from + lag];
    like[lag] = ab / Math.sqrt(aa * bb + 1e-12);
  }
  const found = [];
  for (let lag = shortest; lag <= longest; lag++) {
    const [l, m, r] = [like[lag - 1], like[lag], like[lag + 1]];
    if (m < 0.35 || m < l || m <= r) continue;
    const bend = l - 2 * m + r;
    found.push({ lag: bend < 0 ? lag + (0.5 * (l - r)) / bend : lag, like: Math.min(1, m) });
  }
  return found.sort((a, b) => b.like - a.like).slice(0, KEPT);
}

/**
 * @param {Float32Array} x finite samples
 * @returns {{ hop: number, f0: Float32Array, thin: { y: Float32Array, by: number, rate: number } }}
 *   `f0[i]` is the pitch at sample `i * hop`, Hz; 0 where there is none
 */
export function trackPitch(x, rate) {
  const thinned = thin(x, rate);
  const { y } = thinned;
  const hop = Math.max(1, Math.round(HOP_S * rate));
  const count = Math.floor(x.length / hop) + 1;
  const f0 = new Float32Array(count);
  const shortest = Math.max(2, Math.floor(thinned.rate / HIGHEST));
  const longest = Math.ceil(thinned.rate / LOWEST);
  const piece = Math.round(PIECE_S * thinned.rate);
  const energy = new Float64Array(y.length + 1);
  for (let n = 0; n < y.length; n++) energy[n + 1] = energy[n] + y[n] * y[n];

  const middles = Array.from({ length: count }, (_, i) => Math.round((i * hop) / thinned.by));
  const loud = middles.map((c) => {
    const from = Math.max(0, Math.min(y.length, c - (piece >> 1)));
    const to = Math.min(y.length, from + piece);
    return Math.sqrt((energy[to] - energy[from]) / piece);
  });
  const loudPart = [...loud].sort((a, b) => a - b)[Math.floor(0.95 * (count - 1))];
  const quiet = Math.max(SILENT, QUIET * loudPart);

  // The cheapest way through all pieces; the first choice is "no voice".
  const like = new Float64Array(longest + 2);
  let before = [{ lag: 0, cost: 0, from: null }];
  for (let i = 0; i < count; i++) {
    const now = [{ lag: 0, own: loud[i] < quiet ? 0 : VOICED_FROM }];
    if (loud[i] >= quiet) {
      for (const c of candidates(y, energy, middles[i], piece, shortest, longest, like)) {
        now.push({ lag: c.lag, own: c.like - LONG_COST * Math.log2(c.lag / shortest) + LONG_COST * 2 });
      }
    }
    before = now.map(({ lag, own }) => {
      let best = Infinity;
      let from = null;
      for (const b of before) {
        let cost = b.cost;
        if ((b.lag === 0) !== (lag === 0)) cost += SWITCH_COST;
        else if (lag > 0) cost += LEAP_COST * Math.abs(Math.log2(lag / b.lag));
        if (cost < best) [best, from] = [cost, b];
      }
      return { lag, cost: best - own, from };
    });
  }
  let step = before.reduce((a, b) => (b.cost < a.cost ? b : a));
  for (let i = count - 1; i >= 0; i--) {
    f0[i] = step.lag > 0 ? thinned.rate / step.lag : 0;
    step = step.from;
  }
  for (const [from, to] of runs(f0)) if ((to - from) * HOP_S < SHORTEST_S) f0.fill(0, from, to);
  return { hop, f0, thin: thinned };
}

/** The stretches of `f0` above 0, as [first, one past the last]. */
function runs(f0) {
  const found = [];
  let from = -1;
  for (let i = 0; i <= f0.length; i++) {
    const on = i < f0.length && f0[i] > 0;
    if (on && from < 0) from = i;
    if (!on && from >= 0) {
      found.push([from, i]);
      from = -1;
    }
  }
  return found;
}

/** The pitch of a track at a sample between its pieces, inside `[from, to)`. */
function pitchBetween({ f0, hop }, from, to, n) {
  const at = Math.min(to - 1, Math.max(from, n / hop));
  const i = Math.min(to - 1, Math.floor(at));
  const next = Math.min(to - 1, i + 1);
  return f0[i] + (f0[next] - f0[i]) * (at - i);
}

/** Where, within `spread` of a period around `guess`, the sound is most like
 *  the period around `mark`: `{ at, like }`, or null at the sound's ends. */
function nextMark(y, mark, guess, period, spread = 1 / 8) {
  const half = Math.max(3, Math.round(period * 0.6));
  const most = Math.max(1, Math.round(period * spread));
  const a = Math.round(mark);
  const b = Math.round(guess);
  if (a - half < 0 || b - most - half - 1 < 0 || a + half >= y.length || b + most + half + 1 >= y.length) return null;
  let aa = 0;
  for (let n = -half; n <= half; n++) aa += y[a + n] ** 2;
  const likeAt = (d) => {
    let ab = 0;
    let bb = 0;
    for (let n = -half; n <= half; n++) {
      const v = y[b + d + n];
      ab += y[a + n] * v;
      bb += v * v;
    }
    return ab / Math.sqrt(aa * bb + 1e-12);
  };
  let best = -Infinity;
  let at = 0;
  for (let d = -most; d <= most; d++) {
    const like = likeAt(d);
    if (like > best) [best, at] = [like, d];
  }
  if (best <= 0) return null;
  const l = likeAt(at - 1);
  const r = likeAt(at + 1);
  const bend = l - 2 * best + r;
  const part = bend < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (l - r)) / bend)) : 0;
  // The rounding of the old mark is carried over, or the marks would creep.
  return { at: b + at + part + (mark - a), like: best };
}

/** The marks from `first` on in one direction (1 or -1): through the voiced
 *  stretch up to `edge`, then on over its weak end. */
function follow(y, low, rate, first, direction, edge, periodAt) {
  const marks = [];
  const powerAt = (x, middle, period) => {
    let sum = 0;
    const half = Math.round(period / 2);
    for (let n = Math.round(middle) - half; n <= middle + half; n++) sum += (x[n] ?? 0) ** 2;
    return sum;
  };
  const beyond = (n) => (n - edge) * direction > 0;
  let last = first;
  let period = periodAt(first);
  let strong = 0;
  for (;;) {
    if (!beyond(last)) period = periodAt(last);
    strong = Math.max(strong * 0.9, powerAt(y, last, period));
    const guess = last + direction * period;
    let next = nextMark(y, last, guess, period);
    if (beyond(next?.at ?? guess)) {
      if (Math.abs((next?.at ?? guess) - edge) > GROW.mostS * rate) break;
      next = nextMark(y, last, guess, period, 1 / 4);
      if (!next || next.like < GROW.like) break;
      const power = powerAt(y, next.at, period);
      if (power < GROW.quieter * strong || powerAt(low, next.at, period) < GROW.low * power) break;
      period = Math.abs(next.at - last);
    }
    last = next?.at ?? guess;
    marks.push(last);
  }
  return marks;
}

/**
 * One mark a period in each voiced stretch, always at the same point of it:
 * near the strongest peak, where the throat has just closed.
 * @returns {{ marks: Float64Array }[]} in samples of the sound, in order
 */
export function markPeriods(track) {
  const { y, by, rate } = track.thin;
  const narrow = rate / (2 * LOW_HZ);
  const read = createReader(y, narrow);
  const low = narrow > 1 ? Float32Array.from(y, (_, n) => read(n)) : y;
  const found = [];
  for (const [from, to] of runs(track.f0)) {
    const start = Math.max(0, ((from - 0.5) * track.hop) / by);
    const end = Math.min(y.length - 1, ((to - 0.5) * track.hop) / by);
    const periodAt = (n) => rate / pitchBetween(track, from, to, n * by);
    const middle = (start + end) / 2;
    let first = Math.round(middle);
    const reach = periodAt(middle) / 2;
    for (let n = Math.ceil(middle - reach); n <= middle + reach; n++) {
      if (Math.abs(y[n] ?? 0) > Math.abs(y[first])) first = n;
    }
    const earlier = follow(y, low, rate, first, -1, start, periodAt).reverse();
    const later = follow(y, low, rate, first, 1, end, periodAt);
    const before = found.at(-1);
    // Not back into the stretch before, which may have grown up to here.
    const free = (before?.at(-1) ?? -Infinity) + 0.6 * periodAt(start);
    const marks = [...earlier, first, ...later].filter((n) => n > free);
    if (before && marks.length > 0 && marks[0] - before.at(-1) < JOIN * periodAt(start)) before.push(...marks);
    else if (marks.length >= 3) found.push(marks);
  }
  return found.map((marks) => ({ marks: Float64Array.from(marks, (n) => n * by) }));
}
