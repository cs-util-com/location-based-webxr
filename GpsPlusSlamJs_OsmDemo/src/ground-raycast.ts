/**
 * Where a ray meets the ground, by walking the squares of its grid.
 *
 * three's own raycast tests every triangle of a mesh, and the ground out to
 * 5568 m has 566,000: 88 ms for one click on a desktop. The ray passes over at
 * most about a thousand of its squares, and only those are tested here.
 *
 * @see ground-raycast.ts.md
 */

import * as THREE from "three";

/** Where the ray is above a range of the grid, in multiples of its direction. */
interface Span {
  readonly from: number;
  readonly to: number;
}

/** When `at + t * step` is between `low` and `high`; `undefined` when never. */
function spanWithin(
  { from, to }: Span,
  at: number,
  step: number,
  low: number,
  high: number,
): Span | undefined {
  if (step === 0) return at < low || at > high ? undefined : { from, to };
  const a = (low - at) / step;
  const b = (high - at) / step;
  const span = {
    from: Math.max(from, Math.min(a, b)),
    to: Math.min(to, Math.max(a, b)),
  };
  return span.from > span.to ? undefined : span;
}

/**
 * Adds the first hit of `raycaster` on `ground` to `hits`, as three's
 * `Mesh.raycast` would.
 *
 * `ground` must have a mesh of `groundGeometryFor`, seen from above only.
 */
export function raycastGround(
  ground: THREE.Mesh,
  raycaster: THREE.Raycaster,
  hits: THREE.Intersection[],
): void {
  const position = ground.geometry.getAttribute("position");
  const side = Math.round(Math.sqrt(position.count));
  const last = side - 1;
  // Columns run to the east, rows from the north to the south.
  const east = (col: number): number => position.getX(col);
  const north = (row: number): number => position.getY(row * side);

  const ray = raycaster.ray
    .clone()
    .applyMatrix4(ground.matrixWorld.clone().invert());
  const { origin, direction } = ray;
  const overColumns = spanWithin(
    { from: 0, to: Infinity },
    origin.x,
    direction.x,
    east(0),
    east(last),
  );
  const span =
    overColumns &&
    spanWithin(overColumns, origin.y, direction.y, north(last), north(0));
  if (span === undefined) return;

  const startX = origin.x + span.from * direction.x;
  const startY = origin.y + span.from * direction.y;
  let col = 0;
  while (col < last - 1 && east(col + 1) <= startX) col += 1;
  let row = 0;
  while (row < last - 1 && north(row + 1) >= startY) row += 1;

  const [a, b, c] = [
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
  ];
  const point = new THREE.Vector3();
  /** The nearer hit on the two triangles of the square, if the ray has one. */
  const testSquare = (): THREE.Intersection | undefined => {
    let nearest: THREE.Intersection | undefined;
    const square = (row * last + col) * 2;
    for (const face of [square, square + 1]) {
      const index = ground.geometry.index!;
      a.fromBufferAttribute(position, index.getX(face * 3));
      b.fromBufferAttribute(position, index.getX(face * 3 + 1));
      c.fromBufferAttribute(position, index.getX(face * 3 + 2));
      if (ray.intersectTriangle(a, b, c, true, point) === null) continue;
      point.applyMatrix4(ground.matrixWorld);
      const distance = raycaster.ray.origin.distanceTo(point);
      if (distance < raycaster.near || distance > raycaster.far) continue;
      if (nearest !== undefined && nearest.distance <= distance) continue;
      nearest = {
        distance,
        point: point.clone(),
        object: ground,
        faceIndex: face,
      };
    }
    return nearest;
  };

  // The squares in the order the ray passes over them, so the first hit is the
  // nearest one.
  const eastward = direction.x > 0;
  const southward = direction.y < 0;
  for (;;) {
    const hit = testSquare();
    if (hit !== undefined) {
      hits.push(hit);
      return;
    }
    const nextColumn =
      direction.x === 0
        ? Infinity
        : (east(eastward ? col + 1 : col) - origin.x) / direction.x;
    const nextRow =
      direction.y === 0
        ? Infinity
        : (north(southward ? row + 1 : row) - origin.y) / direction.y;
    if (nextColumn <= nextRow) col += eastward ? 1 : -1;
    else row += southward ? 1 : -1;
    const left = col < 0 || row < 0 || col >= last || row >= last;
    if (left || Math.min(nextColumn, nextRow) > span.to) return;
  }
}
