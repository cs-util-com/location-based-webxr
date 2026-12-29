import { describe, expect, it } from 'vitest';

import { sameBytes, sameStart } from './same-bytes';

/**
 * Why these tests matter: the browser copy of a recording is deleted on the
 * word of this comparison. A part it leaves out is a wrong byte nobody sees.
 */

const PART = 4 * 1024 * 1024;

/** `size` bytes, with another one at each place of `changed`. */
function bytes(size: number, ...changed: number[]): Blob {
  const out = new Uint8Array(size).fill(7);
  for (const at of changed) out[at] = 8;
  return new Blob([out]);
}

describe('sameBytes', () => {
  // Why: the places where one part ends and the next one begins.
  it.each([0, PART - 1, PART, 2 * PART, 2 * PART + 4])(
    'finds another byte at %i',
    async (at) => {
      const size = 2 * PART + 5;
      expect(await sameBytes(bytes(size), bytes(size, at))).toBe(false);
    }
  );

  it('answers for equal files, for empty ones, and for another length', async () => {
    const size = 2 * PART + 5;
    expect(await sameBytes(bytes(size), bytes(size))).toBe(true);
    expect(await sameBytes(bytes(0), bytes(0))).toBe(true);
    expect(await sameBytes(bytes(5), bytes(6))).toBe(false);
    expect(await sameBytes(bytes(6), bytes(5))).toBe(false);
  });

  // Why: "the same" after a stop would release a copy nothing was proven for.
  it('rejects once it is stopped', async () => {
    const stop = new AbortController();
    const running = sameBytes(bytes(9), bytes(9), stop.signal);
    stop.abort(new Error('ended'));
    await expect(running).rejects.toThrow('ended');
  });
});

describe('sameStart', () => {
  it('looks at the start alone, and needs both to be that long', async () => {
    expect(await sameStart(bytes(9, 5), bytes(7), 5)).toBe(true);
    expect(await sameStart(bytes(9, 4), bytes(7), 5)).toBe(false);
    expect(await sameStart(bytes(9), bytes(7), 8)).toBe(false);
    expect(await sameStart(bytes(7), bytes(9), 8)).toBe(false);
  });
});
