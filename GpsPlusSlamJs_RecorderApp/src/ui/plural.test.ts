import { describe, expect, it } from 'vitest';
import { plural } from './plural';

describe('plural', () => {
  // Why this test matters: every count of the start screen goes through it,
  // and only one of anything has no "s".
  it('names one without an s, and none or several with it', () => {
    expect([0, 1, 2].map((count) => plural(count, 'recording'))).toEqual([
      '0 recordings',
      '1 recording',
      '2 recordings',
    ]);
  });
});
