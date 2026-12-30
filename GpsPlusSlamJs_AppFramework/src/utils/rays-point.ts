/**
 * The point where rays meet, by least squares: the place with the smallest
 * (weighted) squared distances to all their lines.
 *
 * @see rays-point.ts.md
 */
import type { Vector3 } from 'gps-plus-slam-js';
import { solveLinear } from './solve-linear.js';

/**
 * The least-squares point of the lines `origins[i] + t * directions[i]`
 * (unit directions), or null when they are parallel. `weights` count each
 * line's squared distance; without them all count the same.
 */
export function raysPoint(
  origins: readonly Vector3[],
  directions: readonly Vector3[],
  weights?: readonly number[]
): Vector3 | null {
  const A = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  const b = [0, 0, 0];
  for (let i = 0; i < origins.length; i++) {
    const d = directions[i]!;
    const c = origins[i]!;
    const w = weights?.[i] ?? 1;
    for (let r = 0; r < 3; r++) {
      for (let k = 0; k < 3; k++) {
        const m = ((r === k ? 1 : 0) - d[r]! * d[k]!) * w;
        A[r * 3 + k]! += m;
        b[r]! += m * c[k]!;
      }
    }
  }
  const p = solveLinear(A, b);
  return p ? [p[0]!, p[1]!, p[2]!] : null;
}
