/**
 * The time limit.
 *
 * WHY THIS TEST MATTERS. A page that starts blocks its thread for seconds.
 * An answer that arrived meanwhile then stands in line behind the limit's
 * timer; taking it for missing asks a weather service again on every reload.
 */

import { expect, it } from 'vitest';

import { within } from './within.js';

it('does not count a blocked thread against work that is done', async () => {
  // Due after the limit, but both are overdue once the thread is free.
  const work = new Promise<string>((resolve) => {
    setTimeout(() => resolve('answer'), 60);
  });
  const result = within(work, 40, () => 'late');
  const until = performance.now() + 150;
  while (performance.now() < until);
  await expect(result).resolves.toBe('answer');
});

it('ends a wait for work that never settles', async () => {
  const never = new Promise<string>(() => {});
  await expect(within(never, 40, () => 'late')).resolves.toBe('late');
});
