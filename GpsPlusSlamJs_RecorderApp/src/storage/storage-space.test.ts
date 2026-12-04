import { describe, expect, it, vi } from 'vitest';
import {
  PLANNED_RECORDING_MINUTES,
  RECORDING_BYTES_PER_MINUTE,
  ZIP_REWRITE_FACTOR,
  bytesToAppend,
  bytesToRewrite,
  requestPersistentStorage,
  spaceBeforeStart,
  spaceForCompletion,
} from './storage-space';

const MB = 1024 * 1024;
const GB = 1024 * MB;
const free = (bytes: number) => ({ quota: bytes + 100 * MB, usage: 100 * MB });

describe('spaceForCompletion', () => {
  // Why this test matters: the warning before a rewrite must fire exactly
  // when the phone cannot hold the browser copy, the swap file and the
  // overhead; one byte either side of the boundary decides it.
  it('warns exactly below the rewrite factor times the zip', () => {
    const zip = 500 * MB;
    const needed = Math.ceil(zip * ZIP_REWRITE_FACTOR);
    expect(bytesToRewrite(zip)).toBe(needed);
    expect(spaceForCompletion(free(needed), zip)).toBeNull();
    expect(spaceForCompletion(free(needed - 1), zip)).toEqual({
      freeBytes: needed - 1,
      neededBytes: needed,
    });
  });

  // Why this test matters: without an estimate nothing is known; the check
  // must stay silent rather than warn on a guess or throw.
  it('is silent without a usable estimate', () => {
    expect(spaceForCompletion(undefined, GB)).toBeNull();
    expect(spaceForCompletion({ quota: GB }, GB)).toBeNull();
  });

  // Why this test matters: without an old-zip size, the fallback factor must
  // cover the browser copy (S), the swap file (S) and an old zip as large as
  // the new one (S) plus zip/carry-over overhead.
  it('covers an old zip as large as the new one when its size is unknown', () => {
    expect(ZIP_REWRITE_FACTOR).toBeGreaterThanOrEqual(3);
    const zip = 500 * MB;
    expect(bytesToRewrite(zip)).toBeGreaterThanOrEqual(3 * zip);
  });

  // Why this test matters: when the picked file's size is known, the disk
  // peak during a rewrite is browser copy + new zip + old zip size; warning
  // one byte below and staying silent at the boundary keeps the check exact.
  it('uses browser copy + new zip + old zip size when old zip size is known', () => {
    const zip = 500 * MB;
    for (const oldZip of [0, 100 * MB, 450 * MB, 500 * MB, 600 * MB]) {
      const needed = zip + zip + oldZip;
      expect(bytesToRewrite(zip, oldZip)).toBe(needed);
      expect(spaceForCompletion(free(needed), zip, oldZip)).toBeNull();
      expect(spaceForCompletion(free(needed - 1), zip, oldZip)).toEqual({
        freeBytes: needed - 1,
        neededBytes: needed,
      });
    }
  });

  // Why this test matters: the verdict rests on the zip size; across the
  // sizes a walk produces (50 MB to 3 GB) against a phone with 2 GB free,
  // it flips exactly where the rewrite factor times size passes 2 GB (640 MB).
  it('flips at free / factor across zip sizes', () => {
    const freeBytes = 2 * GB;
    const flip = freeBytes / ZIP_REWRITE_FACTOR;
    for (const sizeMb of [50, 200, 500, 639, 640, 641, 1000, 1500, 3000]) {
      const zip = sizeMb * MB;
      expect(spaceForCompletion(free(freeBytes), zip) !== null).toBe(
        zip > flip
      );
    }
  });
});

describe('spaceBeforeStart', () => {
  // Why this test matters: Start warns when the next walk plus the largest
  // pending rewrite does not fit; the next walk alone is 600 MB, and entries
  // with a known old zip size use browser + new + old instead of the fallback
  // factor.
  it('needs the planned walk plus the largest pending rewrite', () => {
    const walk = RECORDING_BYTES_PER_MINUTE * PLANNED_RECORDING_MINUTES;
    expect(walk).toBe(600 * MB);
    expect(spaceBeforeStart(free(walk), [])).toBeNull();
    expect(spaceBeforeStart(free(walk - 1), [])).not.toBeNull();
    const needed = walk + bytesToRewrite(300 * MB);
    expect(spaceBeforeStart(free(needed), [100 * MB, 300 * MB])).toBeNull();
    expect(spaceBeforeStart(free(needed - 1), [300 * MB, 100 * MB])).toEqual({
      freeBytes: needed - 1,
      neededBytes: needed,
    });

    const knownNeed = walk + bytesToRewrite(300 * MB, 250 * MB);
    expect(
      spaceBeforeStart(free(knownNeed), [
        { browserBytes: 300 * MB, oldZipBytes: 250 * MB },
        { browserBytes: 100 * MB },
      ])
    ).toBeNull();
    expect(
      spaceBeforeStart(free(knownNeed - 1), [
        { browserBytes: 300 * MB, oldZipBytes: 250 * MB },
      ])
    ).toEqual({
      freeBytes: knownNeed - 1,
      neededBytes: knownNeed,
    });

    // In-place append uses ~2x the old zip size plus the missing tail.
    const appendNeed = walk + bytesToAppend(300 * MB, 250 * MB);
    expect(bytesToAppend(300 * MB, 250 * MB)).toBe(250 * MB * 2 + 50 * MB);
    expect(
      spaceBeforeStart(free(appendNeed), [
        { browserBytes: 300 * MB, oldZipBytes: 250 * MB, mode: 'append' },
      ])
    ).toBeNull();
    expect(
      spaceBeforeStart(free(appendNeed - 1), [
        { browserBytes: 300 * MB, oldZipBytes: 250 * MB, mode: 'append' },
      ])
    ).toEqual({
      freeBytes: appendNeed - 1,
      neededBytes: appendNeed,
    });
  });

  // Why this test matters: rewrites run one at a time and each frees its
  // copy, so the count of unfinished recordings must not add up; from 1
  // to 50 equal ones the verdict stays that of one.
  it('does not add up several pending rewrites', () => {
    const one = spaceBeforeStart(free(1.5 * GB), [200 * MB]);
    for (const count of [1, 2, 5, 20, 50]) {
      expect(
        spaceBeforeStart(free(1.5 * GB), Array<number>(count).fill(200 * MB))
      ).toEqual(one);
    }
  });
});

describe('requestPersistentStorage', () => {
  // Why this test matters: the request is a courtesy at Start; it must
  // never fail the Start, with or without the API.
  it('returns the answer, or null without the API or on failure', async () => {
    expect(
      await requestPersistentStorage({ persist: () => Promise.resolve(true) })
    ).toBe(true);
    expect(
      await requestPersistentStorage({ persist: () => Promise.resolve(false) })
    ).toBe(false);
    expect(await requestPersistentStorage(undefined)).toBeNull();
    const persist = vi.fn(() => Promise.reject(new Error('no')));
    expect(await requestPersistentStorage({ persist })).toBeNull();
  });
});
