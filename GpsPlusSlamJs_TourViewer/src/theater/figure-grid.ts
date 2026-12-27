/**
 * The grid a figure's picture is bent on, and how much of the head's
 * movement each of its points takes. Beside a head with a raised arm or a
 * tail next to it the grid is cut open: each side has its own points there.
 *
 * Sidecar: `figure-grid.ts.md`.
 */

import { BufferGeometry, Float32BufferAttribute, MathUtils } from "three";
import type { CutLine, HeadCut } from "./head-cut";

/** The figure's plane, metres: x from its middle, y from the feet. */
export interface GridSize {
  readonly width: number;
  readonly height: number;
  /** The lower edge: below the feet by the rim. */
  readonly bottom: number;
  readonly columns: number;
  readonly rows: number;
}

/** How a cut's pixels lie on the plane. */
export interface PictureScale {
  /** Pixels of the picture the cut was read from. */
  readonly width: number;
  readonly height: number;
  readonly metresPerPx: number;
}

export interface FigureGrid {
  readonly plane: BufferGeometry;
  /** Of each point: 1 goes with the head, 0 stays with the body, as far as
   *  its height lets it move at all. */
  readonly shares: readonly number[];
}

/** A column on the cut keeps at least this many columns to its next one. */
const APART = 2;
/** A stretch of columns is never pressed below this part of its width. */
const NARROWEST = 0.15;
/** Below the neck the head's movement fades out from the neck to the arm; on
 *  a side without one over this part of the figure's height. A shorter way
 *  folds the shoulder under a head that leans, a longer one the other side. */
const FADE = 0.12;
/** The head lies this far before what it moves over, part of the height. */
const BEFORE = 0.001;

const { clamp, lerp, smoothstep } = MathUtils;

interface Side {
  readonly side: -1 | 1;
  readonly column: number;
  /** Metres at a height. */
  readonly at: (y: number) => number;
  readonly tipY: number;
}

/** Across the shoulders the head's movement fades out from `full` to
 *  `none`. */
interface Fade {
  readonly side: -1 | 1;
  readonly full: number;
  readonly none: number;
}

/** The grid of a picture; `cut` in the pixels that `scale` places on it. */
export function createFigureGrid(
  { width, height, bottom, columns, rows }: GridSize,
  cut: HeadCut | null,
  scale: PictureScale,
): FigureGrid {
  const step = width / columns;
  const across = (px: number): number =>
    (px - scale.width / 2) * scale.metresPerPx;
  const down = (y: number): number => scale.height - y / scale.metresPerPx;
  const fade = FADE * scale.height * scale.metresPerPx;

  function sideOf(side: -1 | 1, line: CutLine | null): Side | null {
    if (line === null || cut === null) return null;
    const at = (y: number): number => across(line.at(down(y)));
    const tipY = (scale.height - line.tip) * scale.metresPerPx;
    const middle = columns / 2;
    const near = Math.round((at(tipY) + width / 2) / step);
    return {
      side,
      column:
        side > 0
          ? clamp(near, middle, columns - APART)
          : clamp(near, APART, middle - APART),
      at,
      tipY,
    };
  }
  /** Up to the arm, or as far on the side without one. */
  function fadeOf(side: -1 | 1, { neck, left, right }: HeadCut): Fade {
    const own = side * across(neck[side > 0 ? 1 : 0]);
    const line = side > 0 ? right : left;
    const none = line === null ? own + fade : side * across(line.body);
    return { side, full: side * own, none: side * none };
  }
  const fades = cut === null ? [] : [fadeOf(-1, cut), fadeOf(1, cut)];
  const neckY = cut === null ? 0 : (scale.height - cut.low) * scale.metresPerPx;
  const sides = [
    sideOf(-1, cut?.left ?? null),
    sideOf(1, cut?.right ?? null),
  ].filter((s) => s !== null);

  /** Where the columns of a row stand: evenly between the cuts. */
  function columnsAt(y: number): number[] {
    const fixed: { column: number; x: number }[] = [
      { column: 0, x: -width / 2 },
    ];
    sides.forEach(({ column, at }, i) => {
      const last = fixed.at(-1)!;
      const following = sides[i + 1]?.column ?? columns;
      const least = last.x + (column - last.column) * step * NARROWEST;
      const most =
        (following === columns ? width / 2 : sides[i + 1]!.at(y)) -
        (following - column) * step * NARROWEST;
      fixed.push({ column, x: clamp(at(y), least, Math.max(least, most)) });
    });
    fixed.push({ column: columns, x: width / 2 });
    return Array.from({ length: columns + 1 }, (_, c) => {
      const right = Math.max(
        1,
        fixed.findIndex((f) => f.column >= c),
      );
      const [a, b] = [fixed[right - 1]!, fixed[right]!];
      return lerp(a.x, b.x, (c - a.column) / (b.column - a.column));
    });
  }

  function shareOf(c: number, x: number, y: number): number {
    const isBeside = sides.some(
      ({ side, column, tipY }) => y > tipY && side * (c - column) > 0,
    );
    if (isBeside) return 0;
    if (y > neckY) return 1;
    return fades.reduce(
      (share, { side, full, none }) =>
        share * (1 - smoothstep(side * x, side * full, side * none)),
      1,
    );
  }

  const positions: number[] = [];
  const uvs: number[] = [];
  const shares: number[] = [];
  function add(x: number, y: number, share: number): number {
    positions.push(x, y, share * BEFORE * height * (cut === null ? 0 : 1));
    uvs.push(x / width + 0.5, (y - bottom) / height);
    shares.push(share);
    return shares.length - 1;
  }
  const yOf = (row: number): number => bottom + height * (1 - row / rows);
  const placed = Array.from({ length: rows + 1 }, (_, r) => columnsAt(yOf(r)));
  const points = placed.map((xs, r) =>
    xs.map((x, c) => add(x, yOf(r), shareOf(c, x, yOf(r)))),
  );
  /** The body's own points along each cut, by row. */
  const doubled = sides.map(({ column, tipY }) =>
    placed.map((xs, r) =>
      yOf(r) > tipY ? add(xs[column]!, yOf(r), 0) : points[r]![column]!,
    ),
  );

  /** The point of a square that lies on the body's side of a cut, or not. */
  function pointOf(r: number, c: number, square: number): number {
    const i = sides.findIndex(
      ({ side, column }) =>
        c === column && (side > 0 ? square >= column : square < column),
    );
    return i < 0 ? points[r]![c]! : doubled[i]![r]!;
  }
  // The head comes last, and so is seen over what it moves over.
  const [body, head]: [number[], number[]] = [[], []];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const isBeside = sides.some(({ side, column }) =>
        side > 0 ? c >= column : c < column,
      );
      const a = pointOf(r, c, c);
      const b = pointOf(r + 1, c, c);
      const d = pointOf(r, c + 1, c);
      const e = pointOf(r + 1, c + 1, c);
      (isBeside ? body : head).push(a, b, d, b, e, d);
    }
  }
  const plane = new BufferGeometry();
  plane.setAttribute("position", new Float32BufferAttribute(positions, 3));
  plane.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  plane.setIndex([...body, ...head]);
  return { plane, shares };
}
