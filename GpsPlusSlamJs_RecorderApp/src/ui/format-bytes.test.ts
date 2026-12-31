import { describe, expect, it } from 'vitest';
import { formatBytes } from './format-bytes';

const MB = 1024 * 1024;

describe('formatBytes', () => {
  // Why this test matters: free space and the size of a browser copy are what
  // a person decides on; the unit must follow the size, without a figure that
  // pretends to be exact.
  it.each([
    [0, '0.0 MB'],
    [3 * MB, '3.0 MB'],
    [99.9 * MB, '99.9 MB'],
    [100.4 * MB, '100 MB'],
    [1023 * MB, '1023 MB'],
    [1536 * MB, '1.5 GB'],
  ])('writes %d bytes as %s', (bytes, text) => {
    expect(formatBytes(bytes)).toBe(text);
  });
});
