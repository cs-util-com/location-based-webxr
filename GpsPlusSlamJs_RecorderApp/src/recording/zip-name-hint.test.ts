import { describe, expect, it } from 'vitest';
import { generateSessionFilename } from '../storage/external-file-storage';
import {
  ZIP_NAME_HINT_REASON,
  ZIP_NAME_HINT_WINDOW_MS,
  zipNameHintForSession,
} from './zip-name-hint';

describe('zipNameHintForSession', () => {
  // Why this test matters: when the 15-minute window before Start stays inside
  // one UTC hour, the hint must show that single UTC date and hour and match
  // every filename generateSessionFilename produces in that window.
  it('shows one UTC date and hour when the 15-minute window stays inside one hour', () => {
    const startMs = Date.UTC(2026, 10, 23, 16, 30, 0);
    const hint = zipNameHintForSession('recording-2026-11-23_16-30-00utc');
    expect(hint).toBe('probably named 2026-11-23_16-…utc.zip');

    // Exact boundary at :15:00 stays inside the same hour (:00:00 to :15:00).
    expect(zipNameHintForSession('recording-2026-11-23_16-15-00utc')).toBe(
      'probably named 2026-11-23_16-…utc.zip'
    );

    // Every minute in the window starts with the hinted prefix.
    for (let offsetMin = 0; offsetMin <= 15; offsetMin += 1) {
      const generated = generateSessionFilename(
        new Date(startMs - offsetMin * 60_000)
      );
      expect(generated.startsWith('2026-11-23_16-')).toBe(true);
    }
  });

  // Why this test matters: when the save dialog opened before the top of the
  // hour, the zip's hour is one earlier than Start; the hint must name both
  // hours so the user does not miss the file.
  it('shows both hours when the 15-minute window crosses an hour boundary', () => {
    const startMs = Date.UTC(2026, 10, 23, 16, 10, 0);
    const hint = zipNameHintForSession('recording-2026-11-23_16-10-00utc');
    expect(hint).toBe(
      'probably named 2026-11-23_15-… or 2026-11-23_16-…utc.zip'
    );

    // Boundary one second below :15:00 crosses into the previous hour.
    expect(zipNameHintForSession('recording-2026-11-23_16-14-59utc')).toBe(
      'probably named 2026-11-23_15-… or 2026-11-23_16-…utc.zip'
    );

    for (let offsetMin = 0; offsetMin <= 15; offsetMin += 1) {
      const generated = generateSessionFilename(
        new Date(startMs - offsetMin * 60_000)
      );
      const matchesEither =
        generated.startsWith('2026-11-23_15-') ||
        generated.startsWith('2026-11-23_16-');
      expect(matchesEither).toBe(true);
    }
  });

  // Why this test matters: a recording started just after midnight UTC may
  // have a zip dated the previous UTC day (or month/year); the hint must name
  // both dates and hours.
  it('shows both dates and hours when the window crosses midnight UTC', () => {
    expect(zipNameHintForSession('recording-2026-11-24_00-05-00utc')).toBe(
      'probably named 2026-11-23_23-… or 2026-11-24_00-…utc.zip'
    );
    expect(zipNameHintForSession('recording-2026-11-24_00-00-00utc')).toBe(
      'probably named 2026-11-23_23-… or 2026-11-24_00-…utc.zip'
    );
    // Month and year rollover.
    expect(zipNameHintForSession('recording-2027-01-01_00-10-00utc')).toBe(
      'probably named 2026-12-31_23-… or 2027-01-01_00-…utc.zip'
    );
  });

  // Why this test matters: a folder name without a valid UTC timestamp cannot
  // produce a truthful hint; returning null lets the UI fall back cleanly.
  it('returns null for a folder name without a valid UTC start time', () => {
    expect(zipNameHintForSession('recording-older')).toBeNull();
    expect(
      zipNameHintForSession('recording-2026-02-30_10-00-00utc')
    ).toBeNull();
  });

  // Why this test matters: the reason line must tell the user all three
  // reasons the hint is not exact: UTC, save-dialog timing before Start, and
  // renaming in the dialog.
  it('explains why the hinted name is not exact', () => {
    expect(ZIP_NAME_HINT_WINDOW_MS).toBe(15 * 60_000);
    expect(ZIP_NAME_HINT_REASON).toContain('UTC');
    expect(ZIP_NAME_HINT_REASON).toContain('save dialog');
    expect(ZIP_NAME_HINT_REASON).toContain('Start');
    expect(ZIP_NAME_HINT_REASON).toContain('rename');
  });
});
