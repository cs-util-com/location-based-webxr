// The whole room as cubes of any size, without a camera: for the scenes that
// compare cubes and do not collect them.

import { roomGrid, type Grid } from "./physics";
import { AXES, colorAt, isWall, SOLIDS, type Solid, type Vec3 } from "./room";

export interface SolidRoom {
  readonly grid: Grid;
  /** how many cubes it has */
  readonly total: number;
}

const isFlat = (s: Solid): boolean => s.name === "floor" || isWall(s.name);
const next = { 0: 1, 1: 2, 2: 0 } as const;

/** The side of a solid that can be seen: right walls face left. */
function facing({ name, min, max }: Solid, axis: 0 | 1 | 2): number {
  if (axis !== 0) {
    return 1;
  }
  return name === "right wall" ? -1 : Math.sign(-(min[0] + max[0])) || 1;
}

/** Height of an ellipsoid over (u, v), or null beside it. */
function dome(
  round: NonNullable<Solid["round"]>,
  axis: 0 | 1 | 2,
  q: Vec3,
  sign: number,
): number | null {
  const u = next[axis];
  const v = next[u];
  const { c, r } = round;
  const h = 1 - ((q[u] - c[u]) / r[u]) ** 2 - ((q[v] - c[v]) / r[v]) ** 2;
  return h <= 0 ? null : c[axis] + sign * (r[axis] * Math.sqrt(h) - 0.004);
}

/** Calls `at` for evenly spread points of one side of a solid. */
function sampleSide(
  s: Solid,
  axis: 0 | 1 | 2,
  spacing: number,
  at: (q: Vec3, sign: number, area: number) => void,
): void {
  const { min, max, round } = s;
  const u = next[axis];
  const v = next[u];
  const sign = facing(s, axis);
  const nu = Math.max(1, Math.round((max[u] - min[u]) / spacing));
  const nv = Math.max(1, Math.round((max[v] - min[v]) / spacing));
  const area = ((max[u] - min[u]) * (max[v] - min[v])) / (nu * nv);
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      const q: Vec3 = [0, 0, 0];
      q[u] = min[u] + ((i + 0.5) / nu) * (max[u] - min[u]);
      q[v] = min[v] + ((j + 0.5) / nv) * (max[v] - min[v]);
      const top = round
        ? dome(round, axis, q, sign)
        : sign > 0
          ? max[axis]
          : min[axis];
      if (top !== null) {
        q[axis] = top;
        at(q, sign, area);
      }
    }
  }
}

/**
 * The room, seen from the front, above and the sides. A cube is kept when
 * surface covers more than `share` of one of its faces, which is why something
 * thin disappears once the cubes are big.
 */
export function solidRoom(
  cell: number,
  share: number,
  offsetX = 0,
  offsetZ = 0,
): SolidRoom {
  const grid = roomGrid(cell, offsetX, offsetZ);
  const size = grid.solid.length;
  const faces = AXES.map(() => new Float32Array(size)) as [
    Float32Array,
    Float32Array,
    Float32Array,
  ];
  const covered = (i: number): number[] => faces.map((face) => face[i]!);
  for (const s of SOLIDS) {
    // Floor and walls are large and plain: a few samples per cube are enough.
    const spacing = isFlat(s) ? cell / 3 : 0.0125;
    for (const axis of AXES) {
      sampleSide(s, axis, spacing, (q, sign, area) => {
        const [x, y, z] = q;
        if (Math.abs(x) > 2.3 || z < -1.8 || z > 1.6 || y > 2.4) {
          return;
        }
        const behind: Vec3 = [...q];
        behind[axis] -= sign * 0.004;
        const i = grid.indexAt(behind);
        if (i < 0) {
          return;
        }
        // Later solids stand in front of floor and walls: they win the colour.
        if (!isFlat(s) || covered(i).every((share_) => share_ === 0)) {
          grid.color[i] = colorAt(s, x, y, z);
        }
        faces[axis][i]! += area;
      });
    }
  }
  let total = 0;
  for (let i = 0; i < size; i++) {
    if (Math.max(...covered(i)) > share * cell * cell) {
      grid.solid[i] = 1;
      total++;
    }
  }
  return { grid, total };
}
