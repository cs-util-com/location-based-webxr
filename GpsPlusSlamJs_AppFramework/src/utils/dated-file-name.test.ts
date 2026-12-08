import { describe, expect, it } from 'vitest';

import { datedFileName, undatedFileName } from './dated-file-name.js';

describe('datedFileName', () => {
  // Why: a tour opened from a link or the sample asks where to save it,
  // and the dialog suggests this name. Were it the same at every open,
  // reopening the same link and pressing Enter, then Replace, would write
  // the original tour over the file holding the edited one.
  it('dates the name a tour opened from a link or the sample suggests, in local time', () => {
    const now = new Date(2026, 9, 7, 9, 5, 59);
    expect(datedFileName('tour-1AbCdEfGhIjK.zip', now)).toBe(
      'tour-1AbCdEfGhIjK-2026-10-07-090559.zip'
    );
    expect(datedFileName('Old Town.ZIP', now)).toBe(
      'Old Town-2026-10-07-090559.ZIP'
    );
    expect(datedFileName('a.zip.bak', now)).toBe('a.zip.bak-2026-10-07-090559');
    expect(datedFileName('sample.zip', new Date(2026, 11, 31, 23, 59, 7))).toBe(
      'sample-2026-12-31-235907.zip'
    );
  });

  // Why: app output files such as perf logs sort chronologically when the
  // local date-and-minute stamp leads the file name (`YYYY-MM-DD-HHMM-<name>`).
  it('prefixes the local date and minute when placement is prefix', () => {
    const now = new Date(2026, 11, 8, 7, 31, 45);
    expect(datedFileName('osmdemo-perf-log-abc123.json', now, 'prefix')).toBe(
      '2026-12-08-0731-osmdemo-perf-log-abc123.json'
    );
    expect(
      datedFileName('report.txt', new Date(2026, 0, 5, 0, 9, 59), 'prefix')
    ).toBe('2026-01-05-0009-report.txt');
  });

  it('takes the date off a dated name, and leaves any other name as it is', () => {
    expect(undatedFileName('castle-2026-10-07-090500.zip')).toBe('castle.zip');
    expect(undatedFileName('Old Town-2026-10-07-090559.ZIP')).toBe(
      'Old Town.ZIP'
    );
    expect(undatedFileName('a.zip.bak-2026-10-07-090559')).toBe('a.zip.bak');
    expect(undatedFileName('castle.zip')).toBe('castle.zip');
    // A browser that found the name taken saved it as "... (1).zip".
    expect(undatedFileName('castle-2026-10-07-090500 (1).zip')).toBe(
      'castle.zip'
    );
    expect(undatedFileName('castle-2026-10-07-090500 (12)')).toBe('castle');
    expect(undatedFileName('castle (1).zip')).toBe('castle (1).zip');
    // Not the stamp: a date without its time, or one not before the end.
    expect(undatedFileName('castle-2026-10-07.zip')).toBe(
      'castle-2026-10-07.zip'
    );
    expect(undatedFileName('castle-2026-10-07-090500 copy.zip')).toBe(
      'castle-2026-10-07-090500 copy.zip'
    );
  });
});
