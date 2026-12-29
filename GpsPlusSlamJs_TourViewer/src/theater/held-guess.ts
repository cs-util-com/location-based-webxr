/**
 * What the hands of a figure hold, where its outline gives that away: a long
 * thin part on a line through the hand that is no part of the arm.
 *
 * Sidecar: `held-guess.ts.md`.
 */

import { depthOf, spread, toCell, toLine, toSpot } from "./figure-ground";
import type { Ground } from "./figure-ground";
import {
  LIMB_POINTS,
  SIDES,
  stickOf,
  withHeld,
  type Held,
  type Holding,
  type Side,
  type Skeleton,
  type Spot,
} from "./skeleton";

// Lengths are parts of the picture's height.
/** Half as thick as this at most. An arm is thicker. */
const THIN = 0.018;
/** One piece of it is at least so long, and so many times as long as wide. */
const PIECE = { long: 0.045, slender: 3 };
/** A hand is at most this far from its line, and this far from the piece. */
const HAND = { aside: 0.04, away: 0.12 };
/** Two pieces are one thing that lies over the body when their directions
 *  differ by no more than this, and one is so near to the line of the other. */
const SAME = { cos: Math.cos((9 * Math.PI) / 180), aside: 0.015 };
/** It goes at least so far beyond the hand. */
const BEYOND = 0.09;
/** What is nearer to the arm than this is the arm. */
const ARM = 0.025;
/** A knob or a point at its end is looked for no further than this. */
const KNOB = 0.06;

/** A long thin part of the outline, in cells. */
interface Piece {
  readonly cells: readonly Spot[];
  readonly middle: Spot;
  readonly way: Spot;
  readonly long: number;
  readonly wide: number;
}

const alongOf = ({ middle, way }: Piece, [x, y]: Spot): number =>
  (x - middle[0]) * way[0] + (y - middle[1]) * way[1];
const asideOf = ({ middle, way }: Piece, [x, y]: Spot): number =>
  Math.abs((x - middle[0]) * way[1] - (y - middle[1]) * way[0]);

function pieceOf(cells: readonly Spot[]): Piece {
  const mean = (of: (cell: Spot) => number): number =>
    cells.reduce((sum, cell) => sum + of(cell), 0) / cells.length;
  const middle: Spot = [mean(([x]) => x), mean(([, y]) => y)];
  const [xx, yy, xy] = [
    mean(([x]) => (x - middle[0]) ** 2),
    mean(([, y]) => (y - middle[1]) ** 2),
    mean(([x, y]) => (x - middle[0]) * (y - middle[1])),
  ];
  const angle = Math.atan2(2 * xy, xx - yy) / 2;
  const line = { middle, way: [Math.cos(angle), Math.sin(angle)] as Spot };
  const piece = { ...line, cells, long: 0, wide: 0 };
  const along = cells.map((cell) => alongOf(piece, cell));
  return {
    ...piece,
    long: Math.max(...along) - Math.min(...along) + 1,
    // Of an even bar the spread across is the width over the root of 12.
    wide: Math.sqrt(12 * mean((cell) => asideOf(piece, cell) ** 2)) + 1,
  };
}

/** All that is thin and long. */
function piecesOf(ground: Ground): Piece[] {
  const { w, h, solid } = ground;
  const thin = THIN * h;
  const depth = depthOf(ground);
  const thick: number[] = [];
  depth.forEach((d, i) => d > thin && thick.push(i));
  // As far around what is thick as it is thick: its own rim.
  const { far } = spread(ground, thick, (i) => solid[i] === 1);
  const isOpen = solid.map((on, i) => (on === 1 && far[i]! > thin + 1 ? 1 : 0));
  const pieces: Piece[] = [];
  for (let i = 0; i < w * h; i++) {
    if (isOpen[i] === 0) continue;
    // Only its own cells are looked at: a painted picture has many sparks.
    const cells: Spot[] = [];
    const open = [i];
    isOpen[i] = 0;
    while (open.length > 0) {
      const at = open.pop()!;
      const [x, y] = [at % w, Math.floor(at / w)];
      cells.push([x + 0.5, y + 0.5]);
      for (let ny = Math.max(0, y - 1); ny <= Math.min(h - 1, y + 1); ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(w - 1, x + 1); nx++) {
          const n = ny * w + nx;
          if (isOpen[n] === 0) continue;
          isOpen[n] = 0;
          open.push(n);
        }
      }
    }
    if (cells.length < PIECE.long * h) continue;
    const piece = pieceOf(cells);
    if (piece.long < PIECE.long * h) continue;
    if (piece.long >= PIECE.slender * piece.wide) pieces.push(piece);
  }
  return pieces;
}

function heldBy(
  ground: Ground,
  pieces: readonly Piece[],
  arm: readonly Spot[],
): { readonly held: Held; readonly aside: number } | null {
  const { w, h, solid } = ground;
  const [shoulder, elbow, hand] = arm as readonly [Spot, Spot, Spot];
  const awayOf = ({ cells }: Piece): number =>
    Math.min(...cells.map(([x, y]) => Math.hypot(x - hand[0], y - hand[1])));
  const isArm = ({ middle }: Piece): boolean =>
    Math.min(toLine(middle, shoulder, elbow), toLine(middle, elbow, hand)) <
    ARM * h;
  const [first] = pieces
    .filter(
      (piece) =>
        !isArm(piece) &&
        asideOf(piece, hand) <= HAND.aside * h &&
        awayOf(piece) <= HAND.away * h,
    )
    .sort((a, b) => b.long - a.long);
  if (first === undefined) return null;
  const all = pieces.filter(
    (piece) =>
      piece === first ||
      (Math.abs(piece.way[0] * first.way[0] + piece.way[1] * first.way[1]) >=
        SAME.cos &&
        asideOf(first, piece.middle) <= SAME.aside * h),
  );
  const line = pieceOf(all.flatMap(({ cells }) => cells));
  const along = line.cells.map((cell) => alongOf(line, cell));
  const own = alongOf(line, hand);
  /** From the last cell on as far as the thing itself goes. */
  const reach = (from: number, step: 1 | -1): number => {
    let at = from;
    while (Math.abs(at - from) < KNOB * h) {
      const next = at + step;
      const x = Math.floor(line.middle[0] + next * line.way[0]);
      const y = Math.floor(line.middle[1] + next * line.way[1]);
      const isOn = x >= 0 && y >= 0 && x < w && y < h && solid[y * w + x] === 1;
      if (!isOn) break;
      at = next;
    }
    return at;
  };
  const [low, high] = [Math.min(...along), Math.max(...along)];
  // Seen on one side of the hand only, it ends in the hand.
  const from = low < own ? reach(low, -1) : own;
  const to = high > own ? reach(high, 1) : own;
  if (Math.max(own - from, to - own) < BEYOND * h) return null;
  const spotAt = (k: number): Spot => {
    const [x, y] = toSpot(
      ground,
      line.middle[0] + k * line.way[0],
      line.middle[1] + k * line.way[1],
    );
    return [Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4];
  };
  const [near, far] = own - from > to - own ? [to, from] : [from, to];
  return {
    held: stickOf(spotAt(near), spotAt(far)),
    aside: asideOf(line, hand),
  };
}

/** A skeleton from before things could be held, with what the picture shows. */
export function withGuessedHeld(ground: Ground, skeleton: Skeleton): Skeleton {
  if (skeleton.held !== undefined) return skeleton;
  const holding = guessHeld(ground, skeleton);
  return SIDES.reduce(
    (all, side) => (holding[side] ? withHeld(all, side, holding[side]) : all),
    skeleton,
  );
}

/** Nothing where it is not certain: no thing is better than a stiff robe. */
export function guessHeld(
  ground: Ground,
  { points }: Pick<Skeleton, "points">,
): Holding {
  const pieces = piecesOf(ground);
  const found = SIDES.flatMap((side) => {
    const arm = LIMB_POINTS[`arm${side}`].map((p) => toCell(ground, points[p]));
    const one = heldBy(ground, pieces, arm);
    return one === null ? [] : [{ side, ...one }];
  });
  const [a, b] = found.sort((p, q) => p.aside - q.aside);
  const holding: Partial<Record<Side, Held>> = {};
  if (a) holding[a.side] = a.held;
  // One thing that both hands are near to belongs to the nearer one.
  const isOther =
    a && b && toLine(b.held.tip, a.held.end, a.held.tip) > HAND.aside;
  if (isOther) holding[b.side] = b.held;
  return holding;
}
