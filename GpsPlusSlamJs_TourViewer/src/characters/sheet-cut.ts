/**
 * Find poses after the framework removes the background, never by quarters,
 * by the empty columns between them, or as separate shapes where their
 * columns overlap. Plain typed-array code: it runs in a Worker and in Node
 * tests alike.
 *
 * @see sheet-cut.ts.md
 */

import {
  CutError as FrameworkCutError,
  type BackgroundErrorCode,
} from "gps-plus-slam-app-framework/utils/cut-background";

import type { CutSettings } from "./cut-settings.js";
import {
  figureShapes,
  findPieces,
  ownPixels,
  SOLID,
  type FigureRun,
  type FigureShape,
  type Pieces,
} from "./sheet-pieces.js";
import { sheetRows, type SheetRows } from "./sheet-rows.js";

/** The step of the cut a refusal belongs to (the page names the step). */
export type CutPhase = "read" | "background" | "poses" | "align" | "check";

export type CutErrorCode =
  | "not-image"
  | "decode"
  | "too-big"
  | "too-small"
  | BackgroundErrorCode
  | "joined"
  | "extra"
  | "missing"
  | "rows"
  | "rows-joined"
  | "cell-crossed"
  | "cell-empty";

/** One constructor keeps background refusals recognisable by the Worker. */
export const CutError: new (
  ...args: ConstructorParameters<
    typeof FrameworkCutError<CutPhase, CutErrorCode>
  >
) => FrameworkCutError<CutPhase, CutErrorCode> = FrameworkCutError;
export type CutError = FrameworkCutError<CutPhase, CutErrorCode>;

export interface Figures {
  readonly runs: FigureRun[];
  /** Empty columns between neighbouring poses; negative where they share
   *  that many columns. */
  readonly gaps: number[];
  /** The narrowest empty run that still splits two poses. */
  readonly minGap: number;
  /** Which pose each pixel belongs to (1-based, 0 for none), when the poses
   *  were found as shapes. Absent when empty columns lie between them: then
   *  a pose is everything in its columns. */
  readonly owner?: Uint8Array;
  /** How many drawings each of two rows has, when there are two: `runs` has
   *  those of the upper one first. */
  readonly rows?: readonly [top: number, bottom: number];
  /** A drawing reaches from one row into the other. */
  readonly rowsTouch?: boolean;
}

/** Figure pixels (alpha at least half) per column. */
function columnCounts(alpha: Uint8Array, w: number, h: number): Uint32Array {
  const col = new Uint32Array(w);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (alpha[row + x]! >= SOLID) {
        col[x] = col[x]! + 1;
      }
    }
  }
  return col;
}

/** Runs of columns holding at least `minCol` figure pixels, merged across
 *  empty runs narrower than `minGap`. */
function columnRuns(
  col: Uint32Array,
  minCol: number,
  minGap: number,
): FigureRun[] {
  const merged: FigureRun[] = [];
  let start = -1;
  for (let x = 0; x <= col.length; x++) {
    const on = x < col.length && col[x]! >= minCol;
    if (on && start < 0) {
      start = x;
    }
    if (!on && start >= 0) {
      const last = merged[merged.length - 1];
      if (last !== undefined && start - last.x1 - 1 < minGap) {
        last.x1 = x - 1;
      } else {
        merged.push({ x0: start, x1: x - 1, y0: -1, y1: -1, mass: 0 });
      }
      start = -1;
    }
  }
  for (const r of merged) {
    for (let x = r.x0; x <= r.x1; x++) {
      r.mass += col[x]!;
    }
  }
  return merged;
}

/** The first and last row with at least two figure pixels in the run's
 *  columns (a single speck does not move a pose's bottom). */
function rowExtent(alpha: Uint8Array, w: number, h: number, r: FigureRun) {
  r.y0 = -1;
  r.y1 = -1;
  for (let y = 0; y < h; y++) {
    let c = 0;
    const row = y * w;
    for (let x = r.x0; x <= r.x1 && c < 2; x++) {
      if (alpha[row + x]! >= SOLID) {
        c++;
      }
    }
    if (c >= 2) {
      if (r.y0 < 0) {
        r.y0 = y;
      }
      r.y1 = y;
    }
  }
}

/** The poses as groups of figure columns. A group with less than `specFrac`
 *  of the biggest one's pixels is dropped as a speck. */
function columnFigures(
  alpha: Uint8Array,
  w: number,
  h: number,
  s: CutSettings,
  minGap: number,
): FigureRun[] {
  const merged = columnRuns(columnCounts(alpha, w, h), minColumn(h), minGap);
  const maxMass = Math.max(0, ...merged.map((r) => r.mass));
  const runs = merged.filter((r) => r.mass >= s.specFrac * maxMass);
  for (const r of runs) {
    rowExtent(alpha, w, h, r);
  }
  return runs;
}

/** Figure pixels a column needs to count as part of a pose. */
function minColumn(h: number): number {
  return Math.max(1, Math.round(h * 0.002));
}

/** The pixels from which one of `runs` is a pose, and not a drawing beside
 *  the poses: `poseFrac` of what one figure has. That is the second lightest
 *  of them, as the lightest may be a drawing and a heavy one two figures or
 *  one with a large part; and at least half of the heaviest. */
function poseMass(runs: readonly FigureRun[], s: CutSettings): number {
  const masses = runs.map((r) => r.mass).sort((a, b) => a - b);
  return s.poseFrac * Math.max(masses[1] ?? 0, (masses.at(-1) ?? 0) / 2);
}

/** Four column groups are four poses unless one is too light for a pose, or
 *  holds two shapes that are each heavy enough for one. */
function columnsHold(
  runs: readonly FigureRun[],
  shapes: readonly FigureShape[],
  s: CutSettings,
): boolean {
  if (runs.length !== 4) {
    return false;
  }
  const least = poseMass(runs, s);
  const heavy = shapes.filter((p) => p.mass >= least);
  return runs.every(
    (r) =>
      r.mass >= least &&
      heavy.filter((p) => p.cx >= r.x0 && p.cx <= r.x1).length <= 1,
  );
}

/** Four shapes of very unequal size are not four poses: three figures and a
 *  shield make four too. Leaves out what is too light for a pose. */
function poseSized(shapes: FigureShape[], s: CutSettings): FigureShape[] {
  if (shapes.length !== 4) {
    return shapes;
  }
  const least = poseMass(shapes, s);
  return shapes.filter((p) => p.mass >= least);
}

function lastAtLeast(counts: Uint32Array, min: number): number {
  let i = counts.length - 1;
  while (i >= 0 && counts[i]! < min) {
    i--;
  }
  return i;
}

/** Sets each pose's box and mass from the pixels it owns, by the same
 *  counts per column and row that the column groups use. */
function boxesOf(
  alpha: Uint8Array,
  owner: Uint8Array,
  w: number,
  h: number,
  count: number,
): FigureRun[] {
  const cols = Array.from({ length: count }, () => new Uint32Array(w));
  const rows = Array.from({ length: count }, () => new Uint32Array(h));
  for (let i = 0; i < owner.length; i++) {
    const k = owner[i]!;
    if (k > 0 && alpha[i]! >= SOLID) {
      const x = i % w;
      const y = (i - x) / w;
      cols[k - 1]![x] = cols[k - 1]![x]! + 1;
      rows[k - 1]![y] = rows[k - 1]![y]! + 1;
    }
  }
  const minCol = minColumn(h);
  return cols.map((col, k) => ({
    x0: col.findIndex((c) => c >= minCol),
    x1: lastAtLeast(col, minCol),
    y0: rows[k]!.findIndex((c) => c >= 2),
    y1: lastAtLeast(rows[k]!, 2),
    mass: col.reduce((m, c) => m + c, 0),
  }));
}

/** The gaps between the neighbours of one row. */
const gapsOf = (runs: readonly FigureRun[]): number[] =>
  runs.slice(1).map((r, i) => r.x0 - runs[i]!.x1 - 1);

/** The figures of a sheet of two rows. What is too light for a pose belongs
 *  to the pose beside it, as a loose piece does; too far from all of them it
 *  counts as a drawing of its own. */
function figuresInRows(
  alpha: Uint8Array,
  w: number,
  h: number,
  s: CutSettings,
  found: Pieces,
  { top, bottom, touch }: SheetRows,
  minGap: number,
): Figures {
  // Each row by its own: one is often drawn a little smaller.
  const posesOf = (row: typeof top): typeof top => {
    const least = poseMass(
      row.map((g) => g.shape),
      s,
    );
    return row.filter((g) => g.shape.mass >= least);
  };
  const [upper, lower] = [posesOf(top), posesOf(bottom)];
  const poses = [...upper, ...lower];
  const shapes = poses.map((g) => g.shape);
  const counted = (
    runs: FigureRun[],
    rows: readonly [number, number],
    owner?: Uint8Array,
  ): Figures => ({
    runs,
    gaps: [...gapsOf(runs.slice(0, rows[0])), ...gapsOf(runs.slice(rows[0]))],
    minGap,
    rows,
    rowsTouch: touch,
    ...(owner === undefined ? {} : { owner }),
  });
  if (upper.length !== 4 || lower.length !== 4) {
    return counted(shapes, [upper.length, lower.length]);
  }
  poses.forEach(({ group }, i) => {
    for (const p of group) {
      p.shape = i + 1;
    }
  });
  const tallest = Math.max(...shapes.map((p) => p.y1 - p.y0 + 1));
  const owner = ownPixels(alpha, w, found, s.looseReach * tallest);
  const largest = Math.max(...shapes.map((p) => p.mass));
  const strays = found.pieces.filter(
    (p) => p.shape === 0 && p.mass >= s.specFrac * largest,
  );
  if (strays.length === 0) {
    return counted(boxesOf(alpha, owner, w, h, 8), [4, 4], owner);
  }
  const middle = (shapes[0]!.y1 + shapes[4]!.y0) / 2;
  const above = strays.filter((p) => (p.y0 + p.y1) / 2 < middle);
  const below = strays.filter((p) => !above.includes(p));
  const inOrder = (row: FigureRun[]) => row.sort((a, b) => a.x0 - b.x0);
  return counted(
    [
      ...inOrder([...shapes.slice(0, 4), ...above]),
      ...inOrder([...shapes.slice(4), ...below]),
    ],
    [4 + above.length, 4 + below.length],
  );
}

/** The poses, left to right, those of an upper row first. Poses with empty columns between them are
 *  taken by their columns; where the columns overlap (a torch above the
 *  neighbour's axe) they are taken as separate shapes, with a map of
 *  which pose each pixel is part of. When neither way gives four, the count
 *  nearer to four is returned, for the refusal to name. */
export function findFigures(
  alpha: Uint8Array,
  w: number,
  h: number,
  s: CutSettings,
): Figures {
  const minGap = Math.max(2, Math.round(w * s.minGapFrac));
  const figures = (runs: FigureRun[], owner?: Uint8Array): Figures => ({
    runs,
    gaps: gapsOf(runs),
    minGap,
    ...(owner === undefined ? {} : { owner }),
  });
  const found = findPieces(alpha, w, h);
  // First: two rows whose columns are apart are four groups of columns, too.
  const rows = sheetRows(found, w, s);
  if (rows !== null) {
    return figuresInRows(alpha, w, h, s, found, rows, minGap);
  }
  const columns = columnFigures(alpha, w, h, s, minGap);
  const all = figureShapes(found.pieces, s);
  if (columnsHold(columns, all, s)) {
    return figures(columns);
  }
  const shapes = poseSized(all, s);
  if (shapes.length === 4) {
    const tallest = Math.max(...shapes.map((p) => p.y1 - p.y0 + 1));
    const owner = ownPixels(alpha, w, found, s.looseReach * tallest);
    const largest = Math.max(...shapes.map((p) => p.mass));
    const strays = found.pieces.filter(
      (p) => p.shape === 0 && p.mass >= s.specFrac * largest,
    );
    return strays.length === 0
      ? figures(boxesOf(alpha, owner, w, h, 4), owner)
      : figures([...shapes, ...strays].sort((a, b) => a.x0 - b.x0));
  }
  const nearer =
    columns.length !== 4 &&
    Math.abs(columns.length - 4) <= Math.abs(shapes.length - 4);
  return figures(nearer ? columns : shapes);
}

/** Why the count is not four: none, too many, two poses touching (a run
 *  far wider than the narrowest; `joined` lists them), or poses missing. */
export function diagnoseCount(runs: readonly FigureRun[]): {
  code: "empty" | "extra" | "joined" | "missing";
  joined: number[];
} {
  if (runs.length === 0) {
    return { code: "empty", joined: [] };
  }
  if (runs.length > 4) {
    return { code: "extra", joined: [] };
  }
  const widths = runs.map((r) => r.x1 - r.x0 + 1);
  const narrow = Math.min(...widths);
  const joined: number[] = [];
  widths.forEach((wd, i) => {
    if (wd > 1.6 * narrow) {
      joined.push(i);
    }
  });
  return { code: joined.length > 0 ? "joined" : "missing", joined };
}

/** The refusal for two rows that are not four and four drawings. */
function rowsError(
  { runs, rowsTouch }: Figures,
  [top, bottom]: readonly [number, number],
  w: number,
  h: number,
): CutError {
  const found = `Found ${top} above and ${bottom} below instead of 4 and 4`;
  return new CutError(
    "poses",
    rowsTouch === true ? "rows-joined" : "rows",
    rowsTouch === true ? `${found}: the two rows touch` : found,
    { runs: runs.map((r) => ({ ...r })), joined: [], w, h },
  );
}

/** The refusal for a count other than four in one row or four in each of
 *  two, in the author's words. */
export function countError(figures: Figures, w: number, h: number): CutError {
  const n = figures.runs.length;
  if (figures.rows !== undefined) {
    return rowsError(figures, figures.rows, w, h);
  }
  const dg = diagnoseCount(figures.runs);
  const message =
    dg.code === "joined"
      ? `Found ${n} instead of 4: two poses touch`
      : dg.code === "extra"
        ? `Found ${n} shapes instead of 4`
        : dg.code === "empty"
          ? "Found no pose"
          : `Found only ${n} ${n === 1 ? "pose" : "poses"} instead of 4`;
  return new CutError("poses", dg.code, message, {
    runs: figures.runs.map((r) => ({ ...r })),
    joined: dg.joined,
    w,
    h,
  });
}
