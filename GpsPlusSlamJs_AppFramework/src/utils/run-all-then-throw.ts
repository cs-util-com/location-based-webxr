/**
 * Run every teardown step, even when one throws, then rethrow the first
 * error. A dispose chain that stops at its first failing step leaves the
 * later releases (scene sources, rAF loops, module-wide scenes) behind.
 *
 * @see run-all-then-throw.ts.md
 */
export function runAllThenThrow(steps: ReadonlyArray<() => void>): void {
  // Boxed so a thrown `undefined` still counts as a failure.
  let failure: { readonly error: unknown } | null = null;
  for (const step of steps) {
    try {
      step();
    } catch (error) {
      failure ??= { error };
    }
  }
  if (failure) throw failure.error;
}
