/**
 * Where the head of a cut-out picture ends, read from its outline alone: a
 * saved character does not say it, and the figure bends there.
 *
 * Sidecar: `head-finder.ts.md`.
 */

import type { Pixels } from "./figure-picture";
import type { FigureLayout } from "./figure-warp";

type Sureness = "neck" | "shoulders" | "guess";

export interface FoundHead {
  readonly layout: FigureLayout;
  /** `neck`: a narrow place was seen. `shoulders`: none, but the figure
   *  widens there. `guess`: neither, so it is a third of the figure, or a
   *  narrow place that can as well be the waist. */
  readonly sure: Sureness;
}

const SOLID = 127;
/** Pieces this close above each other hang together, part of the height. */
const GAP = 0.004;
/** A head has at least this part of the figure's area: a hand has less. */
const HEAD_AREA = 0.008;
/** Above this part of the head's and the shoulders' width it is no neck. */
const PINCH = 0.85;
/** How far below a neck the shoulders are looked for, and how far down a neck
 *  is, parts of the figure's height. */
const SHOULDERS = 0.22;
const LOWEST = 0.6;
/** How much a place still counts below which the figure had come apart, as
 *  arms do from a body: that is a waist. */
const APART = 0.4;
/** The uppermost place that is this good beside the best is the neck: below
 *  it come the waist and the gaps between arms and body. */
const GOOD_ENOUGH = 0.6;
/** What stands at the very end of the shoulders counts this many times less
 *  than in their middle: a raised arm with what it holds can be larger than a
 *  small head. */
const AT_THE_END = 6;
/** Rows as narrow as the neck, but for this, are the neck too. */
const AS_NARROW = 1.04;
/** The bend is high on the neck: what the head keeps of it would swing out
 *  beside the body. */
const UP_THE_NECK = 0.35;

/** Shoulders right at the chin: the figure gets this many times wider than the
 *  head, within so short a way, and stays it for so long. A head is at least so
 *  tall and wide. `waist`: this many times wider than the head, the narrow
 *  place below is surely no neck; if it is less, what is smaller than `crown`
 *  is a crown or an ear. All but `wider` and `waist` are parts of the figure's
 *  height. */
const CHIN = {
  ...{ wider: 1.5, within: 0.035, stays: 0.12 },
  ...{ head: 0.06, waist: 1.3, crown: 0.09 },
};

/** One stretch of opaque pixels of a row, with what hangs above it. */
interface Run {
  readonly y: number;
  readonly from: number;
  readonly to: number;
  readonly wide: number;
  readonly over: readonly Run[];
  readonly under: Run[];
  /** Of everything that hangs together above it. */
  readonly area: number;
  readonly widest: number;
  readonly top: number;
  /** The figure has split on its way down to here, as at the arms. */
  isApart: boolean;
}

/** The runs of row `y`, without what hangs together. */
function stretches(
  { data, width }: Pixels,
  y: number,
): readonly (readonly [from: number, to: number])[] {
  const found: [number, number][] = [];
  let from = -1;
  for (let x = 0; x <= width; x++) {
    const isSolid = x < width && data[(y * width + x) * 4 + 3]! > SOLID;
    if (isSolid && from < 0) from = x;
    if (isSolid || from < 0) continue;
    found.push([from, x]);
    from = -1;
  }
  return found;
}

/** What of the rows above touches this stretch, over at most `gap` rows of
 *  nothing. */
function above(
  rows: readonly (readonly Run[])[],
  y: number,
  [from, to]: readonly [number, number],
  gap: number,
): readonly Run[] {
  for (let up = 1; up <= gap; up++) {
    const touching = (rows[y - up] ?? []).filter(
      (r) => r.from < to && from < r.to,
    );
    if (touching.length > 0) return touching;
  }
  return [];
}

function runsOf(picture: Pixels, solidArea: number): Run[][] {
  const gap = Math.ceil(picture.height * GAP);
  const rows: Run[][] = [];
  for (let y = 0; y < picture.height; y++) {
    rows.push(
      stretches(picture, y).map((stretch) => {
        const [from, to] = stretch;
        const wide = to - from;
        const over = above(rows, y, stretch, gap);
        const run: Run = {
          ...{ y, from, to, wide, over, under: [] },
          area: over.reduce((sum, r) => sum + r.area, wide),
          widest: Math.max(wide, ...over.map((r) => r.widest)),
          top: Math.min(y, ...over.map((r) => r.top)),
          isApart: false,
        };
        for (const r of over) r.under.push(run);
        return run;
      }),
    );
    // Known only once the whole row hangs below them.
    for (const run of rows[y]!) {
      run.isApart = run.over.some(
        (r) => r.isApart || (r.under.length > 1 && r.area > 0.08 * solidArea),
      );
    }
  }
  return rows;
}

/** How wide the figure gets within `reach` rows below a run. */
function widestBelow(run: Run, reach: number): number {
  let widest = run.wide;
  let at = run;
  for (let i = 0; i < reach && at.under.length > 0; i++) {
    at = at.under.reduce((a, b) => (b.wide > a.wide ? b : a));
    widest = Math.max(widest, at.wide);
  }
  return widest;
}

/** The way from the legs up to the head: past an arm that is raised beside
 *  it, whose wrist, and the stick in its hand, are narrow too. */
function trunkOf(rows: readonly Run[][]): ReadonlySet<Run> {
  const trunk = new Set<Run>();
  let at: Run | undefined = rows
    .flat()
    .reduce((a, b) => (b.area > a.area ? b : a));
  while (at !== undefined) {
    trunk.add(at);
    const { from, wide, over }: Run = at;
    const weight = (r: Run): number => {
      const off = Math.abs((r.from + r.to) / 2 - from - wide / 2) / (wide / 2);
      return r.area / (1 + (AT_THE_END - 1) * Math.min(1, off));
    };
    at =
      over.length === 0
        ? undefined
        : over.reduce((a, b) => (weight(b) > weight(a) ? b : a));
  }
  return trunk;
}

interface Box {
  readonly top: number;
  readonly tall: number;
  readonly area: number;
}

/** The narrowest place under a head: narrow against what hangs above it and
 *  against what comes below it. */
function pinched(
  rows: readonly Run[][],
  trunk: ReadonlySet<Run>,
  { top, tall, area }: Box,
): Run | null {
  const reach = Math.round(SHOULDERS * tall);
  const places = rows
    .slice(top, Math.round(top + LOWEST * tall))
    .flat()
    .filter(
      (run) =>
        trunk.has(run) &&
        run.area >= HEAD_AREA * area &&
        run.wide <= PINCH * run.widest,
    )
    .map((run) => {
      const pinch = run.wide / Math.min(run.widest, widestBelow(run, reach));
      const down = (run.y - top) / tall;
      const score =
        (1 - pinch) ** 2 *
        // A wrist is narrow too, but only a hand hangs above it.
        Math.sqrt(run.area / area) *
        (1 - 0.6 * down) *
        (run.isApart ? APART : 1);
      return { run, pinch, score };
    })
    .filter(({ pinch }) => pinch <= PINCH);
  if (places.length === 0) return null;
  const enough = GOOD_ENOUGH * Math.max(...places.map((p) => p.score));
  const first = places.find((p) => p.score >= enough)!.run.y;
  return places
    .filter((p) => p.run.y < first + 0.1 * tall)
    .reduce((a, b) => (b.score > a.score ? b : a)).run;
}

interface Chin {
  /** The last row of the head, and the first of the shoulders' full width. */
  readonly head: Run;
  readonly shoulders: Run;
  /** The narrow place below is wider than a neck of this head can be. */
  readonly isWaistBelow: boolean;
}

/** What looks like shoulders right under a chin, above the place `narrow`. A
 *  tall narrow hat on a wide head looks like that too. */
function chinAbove(
  trunk: ReadonlySet<Run>,
  narrow: Run,
  box: Box,
): Chin | null {
  const down = [...trunk].reverse().filter((r) => r.y <= narrow.y);
  // From the head's own top: a raised torch makes no larger shoulders.
  const tall = box.top + box.tall - down[0]!.y;
  const wide = down.map((r) => r.wide);
  const [within, stays, head] = [CHIN.within, CHIN.stays, CHIN.head].map(
    (part) => Math.max(1, Math.round(part * tall)),
  ) as [number, number, number];
  let best: number | null = null;
  let most = CHIN.wider;
  let isWaistBelow = false;
  for (let i = head; i + within + stays <= wide.length; i++) {
    // Of its last rows, not of one: a chin is pointed.
    const own = Math.max(...wide.slice(i - head, i + 1));
    if (own < head) continue;
    const below = wide.slice(i + within, i + within + stays);
    const by = Math.min(...below) / own;
    if (by <= most) continue;
    const isWaist = narrow.wide > CHIN.waist * own;
    if (!isWaist && Math.min(i, own) < CHIN.crown * tall) continue;
    // Further down, the slope of the shoulders counts to the head's width.
    isWaistBelow ||= isWaist;
    [best, most] = [i, by];
  }
  if (best === null) return null;
  return { head: down[best]!, shoulders: down[best + within]!, isWaistBelow };
}

/** From the narrowest row to where the figure bends. */
function bendOf(narrowest: Run): number {
  const isNeck = (r: Run | undefined): r is Run =>
    r !== undefined && r.wide <= narrowest.wide * AS_NARROW;
  let high = narrowest;
  while (high.over.length === 1 && isNeck(high.over[0])) high = high.over[0];
  let low = narrowest;
  while (low.under.length === 1 && isNeck(low.under[0])) low = low.under[0];
  return Math.round(high.y + (low.y - high.y) * UP_THE_NECK);
}

/** Without a neck: where the figure widens most at once, as from hair that
 *  hangs over the neck to the shoulders; `null` where it does not. */
function widening(rows: readonly Run[][], { top, tall }: Box): number | null {
  const step = Math.max(2, Math.round(0.02 * tall));
  const wide = (y: number): number =>
    Math.max(0, ...(rows[y] ?? []).map((r) => r.wide));
  let best: number | null = null;
  let most = 1.25;
  for (let y = top + Math.round(0.12 * tall); y < top + 0.45 * tall; y++) {
    const by = wide(y + step) / Math.max(1, wide(y));
    if (by > most) [best, most] = [y, by];
  }
  return best;
}

/** The head of the figure in `picture`; `null` when nothing is in it. */
export function findHead(picture: Pixels): FoundHead | null {
  const { data, height } = picture;
  let area = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i]! > SOLID) area += 1;
  if (area === 0) return null;
  const rows = runsOf(picture, area);
  const top = rows.findIndex((r) => r.length > 0);
  const tall = rows.filter((r) => r.length > 0).at(-1)![0]!.y + 1 - top;
  const box = { top, tall, area };

  const trunk = trunkOf(rows);
  const narrowest = pinched(rows, trunk, box);
  if (narrowest !== null) {
    const chin = chinAbove(trunk, narrowest, box);
    // A hand that is raised higher than the head is not its crown.
    const at = ({ top: crown, from, to }: Run, neck: number): FigureLayout => ({
      crownTop: crown / height,
      neck: neck / height,
      neckX: (from + to - picture.width) / 2 / height,
    });
    return chin?.isWaistBelow
      ? { sure: "shoulders", layout: at(chin.head, chin.shoulders.y) }
      : {
          sure: chin === null ? "neck" : "guess",
          layout: at(narrowest, bendOf(narrowest)),
        };
  }
  const shoulders = widening(rows, box);
  return {
    sure: shoulders === null ? "guess" : "shoulders",
    layout: {
      crownTop: top / height,
      neck: (shoulders ?? top + Math.max(1, Math.round(tall / 3))) / height,
    },
  };
}
