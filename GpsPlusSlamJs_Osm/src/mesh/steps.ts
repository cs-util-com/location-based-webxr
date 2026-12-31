/**
 * Work cut into steps, so that a caller with other things to answer can stop
 * between two of them.
 *
 * A GENERATOR, NOT A PROMISE: the builders stay plain synchronous code that
 * runs to its end where nobody waits ({@link runSteps}), and only the caller
 * decides when a step is the moment for something else.
 *
 * @see steps.ts.md
 */

/** Yields wherever the work may rest, and returns its result. */
export type Steps<T> = Generator<void, T, void>;

/** All the steps at once. */
export function runSteps<T>(steps: Steps<T>): T {
  for (;;) {
    const step = steps.next();
    if (step.done === true) return step.value;
  }
}
