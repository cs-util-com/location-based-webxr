/**
 * How high a bridge must lie to leave the street or track under it free.
 *
 * A bridge takes its height from its two ends, and in a flat city those lie at
 * street level, for the height data has neither the embankment that leads to
 * the bridge nor the dip of the street under it. The map does say which of the
 * two is on top.
 *
 * @see bridge-clearance.ts.md
 */

import type { LatLng, OsmFeature } from "../model/osm-feature.js";
import type { Clearance } from "./bridge-ramps.js";
import type { EnuFrame, EnuPoint } from "./enu.js";
import type { HeightAt } from "./ground-for.js";

type Way = Extract<OsmFeature, { type: "way" }>;

/** The air over a street or track, metres (`bridge-clearance.ts.md`). */
const CLEARANCE_M = 4.5;

/** The side of the squares in which decks and streets are compared, metres. */
const SQUARE_M = 60;

/** A straight piece of a way, and where its ends lie. */
export interface Piece {
  readonly ends: readonly [LatLng, LatLng];
  readonly a: EnuPoint;
  readonly b: EnuPoint;
}

export function* piecesOf(
  { geometry }: Way,
  frame: EnuFrame,
): Generator<Piece> {
  let last: { position: LatLng; p: EnuPoint } | undefined;
  for (const position of geometry) {
    const p = frame.toEnu(position);
    if (last) yield { ends: [last.position, position], a: last.p, b: p };
    last = { position, p };
  }
}

/** The squares the box around a piece touches. */
export function* squaresOf({
  a,
  b,
}: Pick<Piece, "a" | "b">): Generator<string> {
  const from = (u: number, v: number) => Math.floor(Math.min(u, v) / SQUARE_M);
  const to = (u: number, v: number) => Math.floor(Math.max(u, v) / SQUARE_M);
  for (let x = from(a.x, b.x); x <= to(a.x, b.x); x += 1) {
    for (let y = from(a.y, b.y); y <= to(a.y, b.y); y += 1) yield `${x},${y}`;
  }
}

/** Where two pieces cross; undefined where they do not, or share an end. */
function crossingOf(over: Piece, under: Piece): EnuPoint | undefined {
  const isJoined = over.ends.some((p) =>
    under.ends.some((q) => p.lat === q.lat && p.lng === q.lng),
  );
  if (isJoined) return undefined;
  const { a, b } = over;
  const { a: c, b: d } = under;
  const [x, y] = [b.x - a.x, b.y - a.y];
  const [u, v] = [d.x - c.x, d.y - c.y];
  const across = x * v - y * u;
  const t = ((c.x - a.x) * v - (c.y - a.y) * u) / across;
  const s = ((c.x - a.x) * y - (c.y - a.y) * x) / across;
  // PARALLEL ONES divide by zero, and neither infinity nor NaN is in reach.
  const isOnBoth = t >= 0 && t <= 1 && s >= 0 && s <= 1;
  return isOnBoth ? { x: a.x + x * t, y: a.y + y * t } : undefined;
}

/** The pieces of the decks by the squares they touch. */
function bySquare(
  decks: Iterable<Way>,
  frame: EnuFrame,
): ReadonlyMap<string, readonly Piece[]> {
  const found = new Map<string, Piece[]>();
  for (const deck of decks) {
    for (const piece of piecesOf(deck, frame)) {
      for (const square of squaresOf(piece)) {
        const there = found.get(square);
        if (there === undefined) found.set(square, [piece]);
        else there.push(piece);
      }
    }
  }
  return found;
}

/**
 * What the decks need over the `streets`: at BOTH ends of each piece that
 * crosses one, or the straight piece between them would sag onto it. The street
 * itself stays on its ground.
 */
export function clearancesOf(
  decks: Iterable<Way>,
  streets: Iterable<Way>,
  { frame, groundHeightM }: { frame: EnuFrame; groundHeightM: HeightAt },
): Clearance[] {
  const over = bySquare(decks, frame);
  if (over.size === 0) return [];
  const needsOver = (piece: Piece): Clearance[] =>
    [...squaresOf(piece)]
      .flatMap((square) => over.get(square) ?? [])
      .flatMap((deck) => {
        const p = crossingOf(deck, piece);
        const height = p && groundHeightM(frame.toLatLng(p)) + CLEARANCE_M;
        return height === undefined || !Number.isFinite(height)
          ? []
          : deck.ends.map((at) => ({ at, height }));
      });
  return [...streets].flatMap((street) =>
    [...piecesOf(street, frame)].flatMap(needsOver),
  );
}
