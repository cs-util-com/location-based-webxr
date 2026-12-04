import { describe, expect, it } from 'vitest';
import { freeStorageBytes } from './free-storage';

describe('freeStorageBytes', () => {
  // Why this test matters: every low-storage warning rests on this number;
  // a missing or non-finite estimate must read as "unknown" (no warning),
  // never as 0 bytes free (a false alarm) or NaN (a broken message).
  it('is quota minus usage, never below zero, and null without a usable estimate', () => {
    expect(freeStorageBytes({ quota: 1000, usage: 400 })).toBe(600);
    expect(freeStorageBytes({ quota: 400, usage: 1000 })).toBe(0);
    expect(freeStorageBytes(undefined)).toBeNull();
    expect(freeStorageBytes({ quota: 1000 })).toBeNull();
    expect(freeStorageBytes({ usage: 1 })).toBeNull();
    expect(freeStorageBytes({ quota: Infinity, usage: 1 })).toBeNull();
    expect(freeStorageBytes({ quota: 1000, usage: NaN })).toBeNull();
  });
});
