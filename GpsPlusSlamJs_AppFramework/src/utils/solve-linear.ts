/**
 * A small dense linear solver, for the few unknowns of a pose or a meeting
 * point.
 *
 * @see solve-linear.ts.md
 */

/** A pivot smaller than this counts as zero: the matrix is singular. */
const EPS = 1e-12;

/**
 * Solve the dense square linear system `A·x = b` by Gaussian elimination with
 * partial pivoting. `A` is `n×n` ROW-MAJOR (length n²), `b` is length n. Returns
 * the solution, or `null` when the matrix is singular (no unique solution).
 */
export function solveLinear(
  A: readonly number[],
  b: readonly number[]
): number[] | null {
  const n = b.length;
  if (A.length !== n * n || n === 0) {
    return null;
  }
  // Work on mutable copies so the inputs stay untouched.
  const m = A.slice();
  const y = b.slice();

  for (let col = 0; col < n; col++) {
    // Partial pivot: largest |value| in this column at or below the diagonal.
    let pivot = col;
    let best = Math.abs(m[col * n + col]!);
    for (let row = col + 1; row < n; row++) {
      const v = Math.abs(m[row * n + col]!);
      if (v > best) {
        best = v;
        pivot = row;
      }
    }
    if (best < EPS) {
      return null; // singular
    }
    if (pivot !== col) {
      for (let k = 0; k < n; k++) {
        const tmp = m[col * n + k]!;
        m[col * n + k] = m[pivot * n + k]!;
        m[pivot * n + k] = tmp;
      }
      const tmp = y[col]!;
      y[col] = y[pivot]!;
      y[pivot] = tmp;
    }
    // Eliminate below.
    const diag = m[col * n + col]!;
    for (let row = col + 1; row < n; row++) {
      const factor = m[row * n + col]! / diag;
      if (factor === 0) continue;
      for (let k = col; k < n; k++) {
        m[row * n + k] = m[row * n + k]! - factor * m[col * n + k]!;
      }
      y[row] = y[row]! - factor * y[col]!;
    }
  }

  // Back-substitution.
  const x = new Array<number>(n).fill(0);
  for (let row = n - 1; row >= 0; row--) {
    let sum = y[row]!;
    for (let k = row + 1; k < n; k++) {
      sum -= m[row * n + k]! * x[k]!;
    }
    x[row] = sum / m[row * n + row]!;
  }
  return x.every(Number.isFinite) ? x : null;
}
