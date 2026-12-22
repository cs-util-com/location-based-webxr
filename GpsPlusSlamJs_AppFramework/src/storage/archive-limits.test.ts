import { describe, expect, it } from 'vitest';
import fc from 'fast-check';

import {
  ArchiveLimitError,
  DEFAULT_ARCHIVE_LIMITS,
  resolveArchiveLimits,
  totalBytesAllowance,
  ZIP_APPEND_DIRECTORY_LIMITS,
} from './archive-limits.js';

/**
 * Why these tests matter: the caps are the only thing between a crafted
 * tour zip (a "zip bomb": a few KB that inflate to gigabytes) and a
 * crashed phone tab, and they must never refuse a real recording. The
 * corpus numbers below were MEASURED on 2026-10-03 over the 219 recording
 * zips of the test corpus plus the example recordings (the measurement and
 * its sweep are in the sidecar). If a later recording exceeds one of them,
 * this suite is where the margin is re-argued - not by quietly raising a
 * cap.
 */
const CORPUS = {
  largestArchiveBytes: 270_274_051,
  mostEntries: 3_465,
  largestEntryBytes: 7_878_987,
  largestJsonEntryBytes: 210_420,
  /** Measured 2026-10-04 over 254 zips (central directories only). */
  largestDirectoryBytes: 382_065,
  /** Total decompressed / archive size: 1.0 as written (stored entries),
   *  3.78 for the largest recording re-zipped with deflate throughout. */
  worstWholeArchiveRatio: 3.78,
  /** The JSON of the largest recording re-zipped with deflate: what a
   *  tour that is nearly all JSON would inflate by. */
  worstJsonRatio: 10.4,
};

describe('ZIP_APPEND_DIRECTORY_LIMITS agrees with the default caps', () => {
  // Why this test matters: the recording caps replace only the directory
  // caps of the defaults, for zips that hold one entry per action and per
  // image. They must never be TIGHTER than the defaults (a recording the
  // tour reader opens would then be refused by the recording readers), and
  // a directory at the full entry cap must fit the directory cap, or the
  // entry cap would be a promise the directory cap breaks first.
  it('is at least as wide as the defaults', () => {
    expect(ZIP_APPEND_DIRECTORY_LIMITS.maxEntries).toBeGreaterThanOrEqual(
      DEFAULT_ARCHIVE_LIMITS.maxEntries
    );
    expect(
      ZIP_APPEND_DIRECTORY_LIMITS.maxDirectoryBytes
    ).toBeGreaterThanOrEqual(DEFAULT_ARCHIVE_LIMITS.maxDirectoryBytes);
  });

  it('fits a directory at the full entry cap', () => {
    // 111 bytes: the most per directory record measured anywhere (sidecar).
    expect(ZIP_APPEND_DIRECTORY_LIMITS.maxEntries * 111).toBeLessThanOrEqual(
      ZIP_APPEND_DIRECTORY_LIMITS.maxDirectoryBytes
    );
  });
});

describe('DEFAULT_ARCHIVE_LIMITS against the measured corpus', () => {
  it('leaves at least a 3x margin over every real recording', () => {
    expect(DEFAULT_ARCHIVE_LIMITS.maxArchiveBytes).toBeGreaterThanOrEqual(
      3 * CORPUS.largestArchiveBytes
    );
    expect(DEFAULT_ARCHIVE_LIMITS.maxEntries).toBeGreaterThanOrEqual(
      3 * CORPUS.mostEntries
    );
    expect(DEFAULT_ARCHIVE_LIMITS.maxDirectoryBytes).toBeGreaterThanOrEqual(
      3 * CORPUS.largestDirectoryBytes
    );
    expect(DEFAULT_ARCHIVE_LIMITS.maxEntryBytes).toBeGreaterThanOrEqual(
      3 * CORPUS.largestEntryBytes
    );
    expect(DEFAULT_ARCHIVE_LIMITS.maxTextEntryBytes).toBeGreaterThanOrEqual(
      3 * CORPUS.largestJsonEntryBytes
    );
    expect(DEFAULT_ARCHIVE_LIMITS.totalRatio).toBeGreaterThanOrEqual(
      2 * CORPUS.worstWholeArchiveRatio
    );
  });

  it('lets a nearly-all-JSON deflated tour decompress in full, with margin (K0 milestone review R9)', () => {
    // A total ratio of 10 sat BELOW the measured 10.4x of re-deflated
    // JSON, so such a tour past the 64 MiB floor would have been refused.
    expect(DEFAULT_ARCHIVE_LIMITS.totalRatio).toBeGreaterThanOrEqual(
      1.5 * CORPUS.worstJsonRatio
    );
  });

  it('lets the largest recording decompress in full, even re-zipped with deflate', () => {
    // The total allowance is per archive; a stored recording decompresses
    // to about its own size, a deflated one to 3.78x its compressed size.
    const deflatedSize = Math.ceil(
      CORPUS.largestArchiveBytes / CORPUS.worstWholeArchiveRatio
    );
    expect(totalBytesAllowance(CORPUS.largestArchiveBytes)).toBeGreaterThan(
      CORPUS.largestArchiveBytes
    );
    expect(totalBytesAllowance(deflatedSize)).toBeGreaterThan(
      CORPUS.largestArchiveBytes
    );
  });
});

describe('the default floor of the total allowance', () => {
  // Why this test matters: a small hand-made tour is mostly JSON, which can
  // deflate 20x or more, so the ratio alone would refuse it. The floor is
  // what opens it, and also what a tiny zip bomb may inflate to, so neither
  // a lower nor a higher value may slip in unnoticed.
  it('is 64 MiB, and gives way to the ratio just above a twentieth of it', () => {
    const floor = 64 * 1024 * 1024;
    const lastBelow = Math.floor(floor / 20);
    expect(totalBytesAllowance(0)).toBe(floor);
    expect(totalBytesAllowance(lastBelow)).toBe(floor);
    expect(totalBytesAllowance(lastBelow + 1)).toBe(20 * (lastBelow + 1));
  });
});

describe('totalBytesAllowance', () => {
  const limits = resolveArchiveLimits({
    totalFloorBytes: 100,
    totalRatio: 10,
    maxTotalBytes: 5_000,
  });

  it('gives a small archive the floor, so a tiny deflated tour.json still opens', () => {
    expect(totalBytesAllowance(3, limits)).toBe(100);
  });

  it('scales with the archive between floor and ceiling', () => {
    expect(totalBytesAllowance(200, limits)).toBe(2_000);
  });

  it('never exceeds the absolute ceiling, whatever the archive claims', () => {
    expect(totalBytesAllowance(1_000_000, limits)).toBe(5_000);
  });

  it('treats an unusable size as the floor (defensive: never NaN or Infinity)', () => {
    for (const bad of [Number.NaN, -1, Number.POSITIVE_INFINITY, 1.5]) {
      expect(totalBytesAllowance(bad, limits)).toBe(100);
    }
  });

  it('is monotone and bounded for any size (property)', () => {
    fc.assert(
      fc.property(
        fc.nat({ max: 10_000_000 }),
        fc.nat({ max: 10_000_000 }),
        (a, b) => {
          const [lo, hi] = a <= b ? [a, b] : [b, a];
          const allowLo = totalBytesAllowance(lo, limits);
          const allowHi = totalBytesAllowance(hi, limits);
          expect(allowLo).toBeLessThanOrEqual(allowHi);
          expect(allowLo).toBeGreaterThanOrEqual(limits.totalFloorBytes);
          expect(allowHi).toBeLessThanOrEqual(limits.maxTotalBytes);
        }
      )
    );
  });
});

describe('resolveArchiveLimits', () => {
  it('fills omitted fields from the defaults', () => {
    const resolved = resolveArchiveLimits({ maxEntries: 7 });
    expect(resolved.maxEntries).toBe(7);
    expect(resolved.maxArchiveBytes).toBe(
      DEFAULT_ARCHIVE_LIMITS.maxArchiveBytes
    );
  });

  it('refuses a non-positive or non-integer override instead of disabling a cap', () => {
    // A cap of 0, NaN or Infinity would either refuse everything or nothing;
    // both are configuration mistakes worth a loud failure.
    for (const bad of [0, -5, Number.NaN, Number.POSITIVE_INFINITY, 2.5]) {
      expect(() => resolveArchiveLimits({ maxEntries: bad })).toThrow(
        RangeError
      );
    }
  });
});

describe('ArchiveLimitError', () => {
  it('names the cap, its value and what was seen, in plain words', () => {
    const err = new ArchiveLimitError('archive-bytes', 1_073_741_824, 2e9);
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe('ArchiveLimitError');
    expect(err.kind).toBe('archive-bytes');
    expect(err.limit).toBe(1_073_741_824);
    expect(err.observed).toBe(2e9);
    expect(err.message).toMatch(/too large/i);
    expect(err.message).toContain('1.0 GB');
  });

  it('words every kind without jargon', () => {
    const kinds = [
      'archive-bytes',
      'entry-count',
      'directory-bytes',
      'entry-bytes',
      'total-bytes',
    ] as const;
    for (const kind of kinds) {
      const message = new ArchiveLimitError(kind, 10).message;
      expect(message).not.toMatch(/undefined|NaN/);
      expect(message.length).toBeGreaterThan(20);
    }
  });
});
