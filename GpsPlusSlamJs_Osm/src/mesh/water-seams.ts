/**
 * Lets the triangles of the water meet corner to corner: where a corner lies
 * on the middle of another triangle's edge, that triangle is split there.
 * Without it single pixels stay open, and what is made finer later is made so
 * on one side only.
 *
 * @see water-seams.ts.md
 */

/** A corner this near an edge lies on it, metres. */
const ON_EDGE_M = 1e-3;
const SQUARE_M = 12;

const NONE: readonly number[] = Object.freeze([]);

const keyOf = (col: number, row: number): number => row * 65_536 + col;
const squareOf = (value: number): number => Math.floor(value / SQUARE_M);
/** One number for a pair of corners in either order. */
const edgeKey = (a: number, b: number): number =>
  a < b ? a * 2 ** 26 + b : b * 2 ** 26 + a;

/**
 * The same area in triangles that share whole edges. `positions` are east, up
 * and minus north; no corner is added.
 */
export function closeSeams(
  positions: readonly number[],
  indices: readonly number[],
): number[] {
  /** The edges only one triangle has. */
  const open = new Set<number>();
  const count = indices.length;
  for (let i = 0; i < count; i += 1) {
    const next = i % 3 === 2 ? i - 2 : i + 1;
    const key = edgeKey(indices[i]!, indices[next]!);
    if (!open.delete(key)) open.add(key);
  }
  const corners = new Map<number, number[]>();
  const placed = new Set<number>();
  for (const key of open) {
    for (const corner of [Math.floor(key / 2 ** 26), key % 2 ** 26]) {
      if (placed.has(corner)) continue;
      placed.add(corner);
      const square = keyOf(
        squareOf(positions[corner * 3]!),
        squareOf(positions[corner * 3 + 2]!),
      );
      const known = corners.get(square);
      if (known === undefined) corners.set(square, [corner]);
      else known.push(corner);
    }
  }
  /** The corners that lie on an open edge, from `a` to `b`. */
  const between = (a: number, b: number): readonly number[] => {
    if (!open.has(edgeKey(a, b))) return NONE;
    // Written out: a city has a hundred thousand of these edges.
    const ax = positions[a * 3]!;
    const az = positions[a * 3 + 2]!;
    const ux = positions[b * 3]! - ax;
    const uz = positions[b * 3 + 2]! - az;
    const length = Math.sqrt(ux * ux + uz * uz);
    if (length < 2 * ON_EDGE_M) return NONE;
    const lastRow = squareOf(Math.max(az, az + uz) + ON_EDGE_M);
    const lastCol = squareOf(Math.max(ax, ax + ux) + ON_EDGE_M);
    const firstRow = squareOf(Math.min(az, az + uz) - ON_EDGE_M);
    const firstCol = squareOf(Math.min(ax, ax + ux) - ON_EDGE_M);
    let found: { corner: number; along: number }[] | undefined;
    for (let r = firstRow; r <= lastRow; r += 1) {
      for (let c = firstCol; c <= lastCol; c += 1) {
        const all = corners.get(keyOf(c, r));
        if (all === undefined) continue;
        for (const corner of all) {
          const x = positions[corner * 3]! - ax;
          const z = positions[corner * 3 + 2]! - az;
          if (Math.abs(x * uz - z * ux) >= ON_EDGE_M * length) continue;
          const along = (x * ux + z * uz) / length;
          if (along < ON_EDGE_M || along > length - ON_EDGE_M) continue;
          (found ??= []).push({ corner, along });
        }
      }
    }
    return (
      found?.sort((p, q) => p.along - q.along).map(({ corner }) => corner) ??
      NONE
    );
  };
  const out: number[] = [];
  type Side = readonly number[];
  const add = (
    a: number,
    b: number,
    c: number,
    ab: Side,
    bc: Side,
    ca: Side,
  ) => {
    if (ab.length > 0) {
      const [middle, ...rest] = ab;
      add(a, middle!, c, [], [], ca);
      add(middle!, b, c, rest, bc, []);
    } else if (bc.length > 0) add(b, c, a, bc, ca, ab);
    else if (ca.length > 0) add(c, a, b, ca, ab, bc);
    else out.push(a, b, c);
  };
  for (let i = 0; i < count; i += 3) {
    const [a, b, c] = [indices[i]!, indices[i + 1]!, indices[i + 2]!];
    add(a, b, c, between(a, b), between(b, c), between(c, a));
  }
  return out;
}
