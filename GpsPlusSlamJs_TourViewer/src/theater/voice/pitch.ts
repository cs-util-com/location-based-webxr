/**
 * Finds the pitch of a recorded voice, and in every voiced stretch the same
 * point of each of its periods. Both work on a thinned copy of the sound,
 * which is enough for pitch and four times cheaper at 48 kHz.
 *
 * Sidecar: `pitch.ts.md`.
 */

import { lowerMedian } from "gps-plus-slam-app-framework/utils/median";
import { readBetween } from "./read-between";

/** What is found once for each recording. */
export interface VoicePitch {
  /** The voice's usual pitch, Hz; 0: nobody speaks. */
  readonly hz: number;
  /** One mark a period in each voiced stretch, always at the same point of
   *  it, in samples of the recording. At least three marks each. */
  readonly stretches: readonly Float64Array[];
}

/** The pitches looked for, Hz: a bass voice up to an adult's squeak. */
const LOWEST = 50;
const HIGHEST = 650;
const HOP_S = 0.005;
/** Length of the piece that is compared with itself. */
const PIECE_S = 0.02;
const THIN_HZ = 11000;
/** Below any voice: rumble, wind, a constant. */
const RUMBLE_HZ = 40;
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
/** Periods weighed for each piece, and the least likeness of one. */
const KEPT = 6;
const LEAST_LIKE = 0.35;
/** A voice's first and last periods are weak and uneven, and would be missed:
 *  a stretch grows over them while they still resemble their neighbour, are
 *  not much quieter, and are not hiss: most of them lies below `LOW_HZ`. */
const GROW = { mostS: 0.08, like: 0.3, quieter: 0.01, low: 0.35 } as const;
const LOW_HZ = 900;
/** Two stretches this many periods apart are one. */
const JOIN = 1.7;

interface Thinned {
  readonly y: Float32Array;
  /** Samples of the recording for each of `y`. */
  readonly by: number;
  readonly rate: number;
}

interface PitchTrack {
  /** `f0[i]` is the pitch at sample `i * hop`, Hz; 0 where there is none. */
  readonly f0: Float32Array;
  readonly hop: number;
  readonly thin: Thinned;
}

function thin(x: Float32Array, rate: number): Thinned {
  const by = Math.max(1, Math.floor(rate / THIN_HZ));
  const read = readBetween(x, by);
  const y = new Float32Array(Math.ceil(x.length / by));
  const keep = Math.exp((-2 * Math.PI * RUMBLE_HZ * by) / rate);
  let before = 0;
  let out = 0;
  for (let n = 0; n < y.length; n++) {
    const now = by === 1 ? x[n]! : read(n * by);
    out = keep * (out + now - before);
    before = now;
    y[n] = out;
  }
  return { y, by, rate: rate / by };
}

/** Where between three neighbours a peak at the middle one really is. */
function peakBetween(l: number, m: number, r: number): number {
  const bend = l - 2 * m + r;
  return bend < 0 ? (0.5 * (l - r)) / bend : 0;
}

interface Period {
  readonly lag: number;
  readonly like: number;
}

/** Gives the best periods of the piece around a place in the thinned sound. */
function periodFinder({ y, rate }: Thinned, energy: Float64Array) {
  const shortest = Math.max(2, Math.floor(rate / HIGHEST));
  const longest = Math.ceil(rate / LOWEST);
  const piece = Math.round(PIECE_S * rate);
  const like = new Float64Array(longest + 2);

  function likenessAt(centre: number, lag: number): number {
    const from = centre - ((piece + lag) >> 1);
    if (from < 0 || from + piece + lag > y.length) return 0;
    let ab = 0;
    for (let n = from; n < from + piece; n++) ab += y[n]! * y[n + lag]!;
    const aa = energy[from + piece]! - energy[from]!;
    const bb = energy[from + lag + piece]! - energy[from + lag]!;
    return ab / Math.sqrt(aa * bb + 1e-12);
  }

  return {
    shortest,
    piece,
    at(centre: number): Period[] {
      for (let lag = shortest - 1; lag <= longest + 1; lag++) {
        like[lag] = likenessAt(centre, lag);
      }
      const found: Period[] = [];
      for (let lag = shortest; lag <= longest; lag++) {
        const [l, m, r] = [like[lag - 1]!, like[lag]!, like[lag + 1]!];
        if (m < LEAST_LIKE || m < l || m <= r) continue;
        found.push({ lag: lag + peakBetween(l, m, r), like: Math.min(1, m) });
      }
      return found.sort((a, b) => b.like - a.like).slice(0, KEPT);
    },
  };
}

/** One choice for one piece, with the cheapest way to it; a `lag` of 0 is
 *  "no voice". */
interface Choice {
  readonly lag: number;
  readonly cost: number;
  readonly from: Choice | null;
}

function changeCost(from: number, to: number): number {
  if ((from === 0) !== (to === 0)) return SWITCH_COST;
  return to === 0 ? 0 : LEAP_COST * Math.abs(Math.log2(to / from));
}

function cheapest(lag: number, gain: number, before: readonly Choice[]) {
  let cost = Infinity;
  let from: Choice | null = null;
  for (const b of before) {
    const sum = b.cost + changeCost(b.lag, lag);
    if (sum < cost) [cost, from] = [sum, b];
  }
  return { lag, cost: cost - gain, from };
}

/** The pitch over time, by the cheapest way through the choices of all
 *  pieces. `x` holds finite samples. */
export function trackPitch(x: Float32Array, rate: number): PitchTrack {
  const thinned = thin(x, rate);
  const { y } = thinned;
  const hop = Math.max(1, Math.round(HOP_S * rate));
  const count = Math.floor(x.length / hop) + 1;
  const f0 = new Float32Array(count);
  const energy = new Float64Array(y.length + 1);
  for (let n = 0; n < y.length; n++) energy[n + 1] = energy[n]! + y[n]! ** 2;
  const periods = periodFinder(thinned, energy);

  const middle = (i: number): number => Math.round((i * hop) / thinned.by);
  const loud = Float64Array.from({ length: count }, (_, i) => {
    const half = periods.piece >> 1;
    const from = Math.max(0, Math.min(y.length, middle(i) - half));
    const to = Math.min(y.length, from + periods.piece);
    return Math.sqrt((energy[to]! - energy[from]!) / periods.piece);
  });
  const loudPart = loud.slice().sort()[Math.floor(0.95 * (count - 1))]!;
  const quiet = Math.max(SILENT, QUIET * loudPart);

  let choices: Choice[] = [{ lag: 0, cost: 0, from: null }];
  for (let i = 0; i < count; i++) {
    const before = choices;
    if (loud[i]! < quiet) {
      choices = [cheapest(0, 0, before)];
      continue;
    }
    choices = [cheapest(0, VOICED_FROM, before)];
    for (const { lag, like } of periods.at(middle(i))) {
      const long = Math.log2(lag / periods.shortest) - 2;
      choices.push(cheapest(lag, like - LONG_COST * long, before));
    }
  }
  let step: Choice | null = choices.reduce((a, b) => (b.cost < a.cost ? b : a));
  for (let i = count - 1; i >= 0 && step !== null; i--) {
    f0[i] = step.lag > 0 ? thinned.rate / step.lag : 0;
    step = step.from;
  }
  for (const [from, to] of voicedRuns(f0)) {
    if ((to - from) * HOP_S < SHORTEST_S) f0.fill(0, from, to);
  }
  return { hop, f0, thin: thinned };
}

type Run = readonly [first: number, beyond: number];

function voicedRuns(f0: Float32Array): Run[] {
  const found: Run[] = [];
  let from = -1;
  for (let i = 0; i <= f0.length; i++) {
    const on = i < f0.length && f0[i]! > 0;
    if (on && from < 0) from = i;
    if (!on && from >= 0) {
      found.push([from, i]);
      from = -1;
    }
  }
  return found;
}

/** The pitch at a sample between the pieces of one run. */
function pitchBetween({ f0, hop }: PitchTrack, [from, to]: Run, n: number) {
  const at = Math.min(to - 1, Math.max(from, n / hop));
  const i = Math.min(to - 1, Math.floor(at));
  const next = Math.min(to - 1, i + 1);
  return f0[i]! + (f0[next]! - f0[i]!) * (at - i);
}

/** Where, within `spread` of a period around `guess`, the sound is most like
 *  the period around `mark`; `null` at the sound's ends. */
function nextMark(
  y: Float32Array,
  mark: number,
  guess: number,
  period: number,
  spread: number,
): { readonly at: number; readonly like: number } | null {
  const half = Math.max(3, Math.round(period * 0.6));
  const most = Math.max(1, Math.round(period * spread));
  const a = Math.round(mark);
  const b = Math.round(guess);
  const first = Math.min(a, b - most - 1) - half;
  const last = Math.max(a, b + most + 1) + half;
  if (first < 0 || last >= y.length) return null;
  let aa = 0;
  for (let n = -half; n <= half; n++) aa += y[a + n]! ** 2;
  const likeAt = (d: number): number => {
    let ab = 0;
    let bb = 0;
    for (let n = -half; n <= half; n++) {
      const v = y[b + d + n]!;
      ab += y[a + n]! * v;
      bb += v * v;
    }
    return ab / Math.sqrt(aa * bb + 1e-12);
  };
  let like = -Infinity;
  let at = 0;
  for (let d = -most; d <= most; d++) {
    const now = likeAt(d);
    if (now > like) [like, at] = [now, d];
  }
  if (like <= 0) return null;
  const part = peakBetween(likeAt(at - 1), like, likeAt(at + 1));
  // The rounding of the old mark is carried over, or the marks would creep.
  return {
    at: b + at + Math.max(-0.5, Math.min(0.5, part)) + (mark - a),
    like,
  };
}

function powerAround(x: Float32Array, middle: number, period: number): number {
  const half = Math.round(period / 2);
  let sum = 0;
  for (let n = Math.round(middle) - half; n <= middle + half; n++) {
    sum += (x[n] ?? 0) ** 2;
  }
  return sum;
}

interface Way {
  readonly y: Float32Array;
  /** What of `y` lies below `LOW_HZ`. */
  readonly low: Float32Array;
  readonly rate: number;
  readonly periodAt: (n: number) => number;
}

/** The marks from `first` on in one direction: through the voiced stretch up
 *  to `edge`, then on over its weak end. */
function follow(
  { y, low, rate, periodAt }: Way,
  first: number,
  direction: 1 | -1,
  edge: number,
): number[] {
  const marks: number[] = [];
  const pastEdge = (n: number): number => (n - edge) * direction;
  let last = first;
  let period = periodAt(first);
  let strong = 0;

  /** The mark after `last` on the weak end, or `null`: the voice is over. */
  function weakMark(guess: number): number | null {
    const next = nextMark(y, last, guess, period, 1 / 4);
    if (next === null || next.like < GROW.like) return null;
    const power = powerAround(y, next.at, period);
    const isVoice =
      power >= GROW.quieter * strong &&
      powerAround(low, next.at, period) >= GROW.low * power;
    return isVoice ? next.at : null;
  }

  for (;;) {
    if (pastEdge(last) <= 0) period = periodAt(last);
    strong = Math.max(strong * 0.9, powerAround(y, last, period));
    const guess = last + direction * period;
    const at = nextMark(y, last, guess, period, 1 / 8)?.at ?? guess;
    if (pastEdge(at) <= 0) {
      last = at;
    } else {
      if (pastEdge(at) > GROW.mostS * rate) return marks;
      const weak = weakMark(guess);
      if (weak === null) return marks;
      period = Math.abs(weak - last);
      last = weak;
    }
    marks.push(last);
  }
}

/** The strongest sample within half a period of `middle`, where the throat
 *  has just closed. */
function strongestNear(y: Float32Array, middle: number, period: number) {
  let first = Math.round(middle);
  const reach = period / 2;
  for (let n = Math.ceil(middle - reach); n <= middle + reach; n++) {
    if (Math.abs(y[n] ?? 0) > Math.abs(y[first] ?? 0)) first = n;
  }
  return first;
}

function markPeriods(track: PitchTrack): Float64Array[] {
  const { y, by, rate } = track.thin;
  const narrow = rate / (2 * LOW_HZ);
  const read = readBetween(y, narrow);
  const low = narrow > 1 ? Float32Array.from(y, (_, n) => read(n)) : y;
  const found: number[][] = [];
  for (const run of voicedRuns(track.f0)) {
    const start = Math.max(0, ((run[0] - 0.5) * track.hop) / by);
    const end = Math.min(y.length - 1, ((run[1] - 0.5) * track.hop) / by);
    const periodAt = (n: number): number =>
      rate / pitchBetween(track, run, n * by);
    const middle = (start + end) / 2;
    const first = strongestNear(y, middle, periodAt(middle));
    const way: Way = { y, low, rate, periodAt };
    const before = found.at(-1);
    const beforeEnd = before?.at(-1) ?? -Infinity;
    // Not back into the stretch before, which may have grown up to here.
    const free = beforeEnd + 0.6 * periodAt(start);
    const marks = [
      ...follow(way, first, -1, start).reverse(),
      first,
      ...follow(way, first, 1, end),
    ].filter((n) => n > free);
    const next = marks[0];
    if (next === undefined) continue;
    if (before && next - beforeEnd < JOIN * periodAt(start)) {
      before.push(...marks);
    } else if (marks.length >= 3) {
      found.push(marks);
    }
  }
  return found.map((marks) => Float64Array.from(marks, (n) => n * by));
}

/** Never throws; `x` holds finite samples. */
export function findPitch(x: Float32Array, rate: number): VoicePitch {
  const track = trackPitch(x, rate);
  const voiced = [...track.f0].filter((f) => f > 0);
  return {
    hz: voiced.length === 0 ? 0 : lowerMedian(voiced),
    stretches: markPeriods(track),
  };
}
