/**
 * What the specs of a flat mesh ask of it: its area, and whether
 * its triangles meet corner to corner.
 */

type Three = readonly [number, number, number];

/** The triangles as triples of corners. */
export const triplesOf = (indices: readonly number[]): Three[] =>
  Array.from({ length: indices.length / 3 }, (_, i) => [
    indices[i * 3]!,
    indices[i * 3 + 1]!,
    indices[i * 3 + 2]!,
  ]);

/** East and minus north of a corner; `positions` are east, up, minus north. */
export const placeOf = (
  positions: readonly number[],
  corner: number,
): readonly [number, number] => [
  positions[corner * 3]!,
  positions[corner * 3 + 2]!,
];

/** The area of a triangle; under 0 for one that faces down. */
export function areaOf(positions: readonly number[], [a, b, c]: Three): number {
  const [ax, az] = placeOf(positions, a);
  const [bx, bz] = placeOf(positions, b);
  const [cx, cz] = placeOf(positions, c);
  return ((bx - ax) * (cz - az) - (bz - az) * (cx - ax)) / 2;
}

export const totalAreaOf = (
  positions: readonly number[],
  indices: readonly number[],
): number =>
  triplesOf(indices).reduce((sum, t) => sum + areaOf(positions, t), 0);

/** Every corner that lies inside an edge of a triangle, as `corner:from-to`. */
export function cornersOnEdges(
  positions: readonly number[],
  indices: readonly number[],
): string[] {
  const used = [...new Set(indices)];
  return triplesOf(indices).flatMap(([a, b, c]) =>
    (
      [
        [a, b],
        [b, c],
        [c, a],
      ] as const
    ).flatMap(([from, to]) => {
      const [ax, az] = placeOf(positions, from);
      const [ux, uz] = placeOf(positions, to).map((v, i) => v - [ax, az][i]!);
      const length = Math.hypot(ux!, uz!);
      return used
        .filter((corner) => {
          const [x, z] = placeOf(positions, corner);
          const along = ((x - ax) * ux! + (z - az) * uz!) / length;
          const aside = ((x - ax) * uz! - (z - az) * ux!) / length;
          return (
            Math.abs(aside) < 1e-3 && along > 1e-3 && along < length - 1e-3
          );
        })
        .map((corner) => `${corner}:${from}-${to}`);
    }),
  );
}
