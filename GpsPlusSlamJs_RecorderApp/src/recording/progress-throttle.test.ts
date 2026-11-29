import { describe, expect, it } from 'vitest';
import type { ZipExportProgress } from 'gps-plus-slam-app-framework/storage/zip-export';
import { PROGRESS_INTERVAL_MS, throttleProgress } from './progress-throttle';

const p = (filesDone: number, filesTotal = 10): ZipExportProgress => ({
  filesDone,
  filesTotal,
  bytesDone: filesDone,
});

describe('throttleProgress', () => {
  // Why: a zip of thousands of files reports once per file; each report is a
  // store dispatch and a re-render (on the setup screen, a rebuilt row that
  // loses the focused button), so only one per interval may pass.
  it('passes the first report, then at most one per interval', () => {
    let t = 0;
    const seen: number[] = [];
    const on = throttleProgress((r) => seen.push(r.filesDone), {
      now: () => t,
      intervalMs: 100,
    });
    on(p(1));
    t = 50;
    on(p(2));
    t = 100;
    on(p(3));
    t = 150;
    on(p(4));
    expect(seen).toEqual([1, 3]);
  });

  // Why: the final count must always show, or the label would stop short
  // of the total until the job ends.
  it('always passes the last file, even inside the interval', () => {
    let t = 0;
    const seen: number[] = [];
    const on = throttleProgress((r) => seen.push(r.filesDone), {
      now: () => t,
      intervalMs: 100,
    });
    on(p(1));
    t = 1;
    on(p(10));
    expect(seen).toEqual([1, 10]);
  });

  // Why: both callers share one default, so the summary and the setup screen
  // update at the same pace.
  it('defaults to a 200 ms interval', () => {
    expect(PROGRESS_INTERVAL_MS).toBe(200);
    let t = 0;
    const seen: number[] = [];
    const on = throttleProgress((r) => seen.push(r.filesDone), {
      now: () => t,
    });
    on(p(1));
    t = 199;
    on(p(2));
    t = 200;
    on(p(3));
    expect(seen).toEqual([1, 3]);
  });
});
