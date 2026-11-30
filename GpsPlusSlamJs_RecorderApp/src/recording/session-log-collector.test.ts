/**
 * Why these tests matter: `logs.txt` exists because the logger's ring keeps
 * only the last 100 lines, so a session's start, where setup problems show,
 * was lost. The collector must keep the early lines, stay bounded with an
 * honest dropped count, stop at close, and write nothing for a recording
 * packaged after a reload (no collector).
 * Over the cap it keeps both ends: the start (setup problems) and the
 * newest lines (what led to Stop), with the gap marked.
 */
import { describe, expect, it, vi } from 'vitest';

import {
  LogLevel,
  createLogger,
  type LogEntry,
} from 'gps-plus-slam-app-framework/utils/logger';
import {
  SESSION_LOG_COPY_MAX_CHARS,
  SESSION_LOG_FILE_NAME,
  SESSION_LOG_MAX_LINE_CHARS,
  SESSION_LOG_ZIP_SUBDIR,
  createSessionLogCollector,
  createSessionLogZipContributor,
  formatLogLine,
  loggerRingText,
} from './session-log-collector';

function feed() {
  let listener: ((entry: LogEntry) => void) | null = null;
  const unsubscribe = vi.fn(() => {
    listener = null;
  });
  return {
    subscribe: (fn: (entry: LogEntry) => void) => {
      listener = fn;
      return unsubscribe;
    },
    emit: (message: string) =>
      listener?.({ timestamp: 0, level: LogLevel.INFO, tag: 'T', message }),
    unsubscribe,
  };
}

describe('createSessionLogCollector', () => {
  it('keeps the first lines of a session past the logger ring of 100', () => {
    const collector = createSessionLogCollector();
    const log = createLogger('CollectorTest');
    log.info('first line of the session');
    for (let i = 0; i < 150; i++) log.info(`line ${i}`);
    collector.close();

    const text = collector.text();
    expect(text).toContain('first line of the session');
    expect(text).toContain('line 149');
    expect(text.startsWith('# 151 log lines\n')).toBe(true);
  });

  // Why: a phone in AR logs several lines a second; the default cap must
  // hold a long session's start and roughly its last 40 minutes.
  it('keeps the first 1000 and the newest 19000 lines over the default cap and marks the gap', () => {
    const f = feed();
    const collector = createSessionLogCollector({ subscribe: f.subscribe });
    for (let i = 0; i < 20_003; i++) f.emit(`m${i}`);

    const lines = collector.text().trimEnd().split('\n');
    expect(lines[0]).toBe(
      '# 20000 log lines, 3 lines dropped after the first 1000'
    );
    expect(lines).toHaveLength(20_002);
    expect(lines[1]).toMatch(/ m0$/);
    expect(lines[1000]).toMatch(/ m999$/);
    expect(lines[1001]).toBe('# ... 3 lines dropped here ...');
    expect(lines[1002]).toMatch(/ m1003$/);
    expect(lines.at(-1)).toMatch(/ m20002$/);
  });

  // Why: Android hands clipboard text over a transaction of about 1 MB, and
  // a full session log is about 2 MB; a copy that large can report success
  // without landing. The copy keeps the start and the newest lines, says how
  // many it left out and where the full log is, and the zip keeps it all.
  it('bounds the copy to 200000 characters, keeping the header, the start and the newest lines', () => {
    const f = feed();
    const collector = createSessionLogCollector({ subscribe: f.subscribe });
    const filler = 'x'.repeat(60);
    for (let i = 0; i < 3000; i++) f.emit(`m${i} ${filler}`);
    const full = collector.text();
    const copy = collector.text(SESSION_LOG_COPY_MAX_CHARS);

    expect(SESSION_LOG_COPY_MAX_CHARS).toBe(200_000);
    expect(full.length).toBeGreaterThan(SESSION_LOG_COPY_MAX_CHARS);
    expect(copy.length).toBeLessThanOrEqual(SESSION_LOG_COPY_MAX_CHARS);
    expect(collector.text()).toBe(full);
    const lines = copy.trimEnd().split('\n');
    expect(lines[0]).toBe('# 3000 log lines');
    expect(lines[1]).toMatch(/ m0 x+$/);
    expect(lines.at(-1)).toMatch(/ m2999 x+$/);
    const markerAt = lines.findIndex((l) => l.includes('left out'));
    const shown = lines.length - 2;
    expect(lines[markerAt]).toBe(
      `# ... ${3000 - shown} lines left out of this copy; the full log is in the zip as diagnostics/logs.txt ...`
    );
    // The start: about 20000 characters of it.
    const startChars = lines
      .slice(1, markerAt)
      .reduce((sum, l) => sum + l.length + 1, 0);
    expect(startChars).toBeLessThanOrEqual(20_000);
    expect(startChars).toBeGreaterThan(19_000);
    expect(lines[markerAt - 1]).toMatch(new RegExp(` m${markerAt - 2} x+$`));
    expect(lines[markerAt + 1]).toMatch(
      new RegExp(` m${3000 - (lines.length - markerAt - 1)} x+$`)
    );
  });

  // Why: a log under the bound is copied whole, with no marker.
  it('copies a log under the bound unchanged', () => {
    const f = feed();
    const collector = createSessionLogCollector({ subscribe: f.subscribe });
    for (let i = 0; i < 50; i++) f.emit(`m${i}`);
    expect(collector.text(SESSION_LOG_COPY_MAX_CHARS)).toBe(collector.text());
  });

  // Why: one runaway line (a dumped object, a data URL) must not fill the
  // zip or the clipboard; the cut says how much went.
  it('cuts a line over the character cap and says how much was cut', () => {
    const f = feed();
    const collector = createSessionLogCollector({ subscribe: f.subscribe });
    f.emit('x'.repeat(SESSION_LOG_MAX_LINE_CHARS + 100));

    const line = collector.text().trimEnd().split('\n')[1]!;
    expect(line.length).toBeLessThan(SESSION_LOG_MAX_LINE_CHARS + 40);
    expect(line).toMatch(/ \[cut: \d+ more characters\]$/);
  });

  it('stops collecting at close and keeps its text', () => {
    const f = feed();
    const collector = createSessionLogCollector({ subscribe: f.subscribe });
    f.emit('before');
    collector.close();
    collector.close();
    f.emit('after');

    expect(f.unsubscribe).toHaveBeenCalledTimes(1);
    expect(collector.text()).toContain('before');
    expect(collector.text()).not.toContain('after');
  });
});

describe('loggerRingText', () => {
  it('formats the given entries under a header without a dropped count', () => {
    expect(
      loggerRingText([
        { timestamp: 0, level: LogLevel.INFO, tag: 'A', message: 'one' },
      ])
    ).toBe('# 1 log lines\n1970-01-01T00:00:00.000Z INFO [A] one\n');
  });

  // Why: outside a recording Copy log copies the logger's ring, 100 lines
  // of up to 4096 characters each: about 410000 characters at worst, twice
  // what the Android clipboard bound allows. The copy takes the same cut,
  // and its marker must not send the reader to a zip that does not exist.
  it('bounds the ring like a session copy, with a marker that names no zip', () => {
    const entries: LogEntry[] = Array.from({ length: 100 }, (_, i) => ({
      timestamp: 0,
      level: LogLevel.INFO,
      tag: 'R',
      message: `r${i} ${'y'.repeat(SESSION_LOG_MAX_LINE_CHARS)}`,
    }));
    const full = loggerRingText(entries);
    const copy = loggerRingText(entries, SESSION_LOG_COPY_MAX_CHARS);

    expect(full.length).toBeGreaterThan(2 * SESSION_LOG_COPY_MAX_CHARS);
    expect(copy.length).toBeLessThanOrEqual(SESSION_LOG_COPY_MAX_CHARS);
    const lines = copy.trimEnd().split('\n');
    expect(lines[0]).toBe('# 100 log lines');
    expect(lines[1]).toMatch(/ r0 y+/);
    expect(lines.at(-1)).toMatch(/ r99 y+/);
    const markers = lines.filter((l) => l.startsWith('# ...'));
    expect(markers).toEqual([
      `# ... ${100 - (lines.length - 2)} lines left out of this copy ...`,
    ]);
  });
});

describe('formatLogLine', () => {
  it('writes the ISO time, level, tag and message', () => {
    expect(
      formatLogLine({
        timestamp: Date.UTC(2026, 0, 2, 3, 4, 5),
        level: LogLevel.WARN,
        tag: 'Storage',
        message: 'write failed',
      })
    ).toBe('2026-01-02T03:04:05.000Z WARN [Storage] write failed');
  });

  it('survives a broken timestamp', () => {
    expect(
      formatLogLine({
        timestamp: Number.NaN,
        level: LogLevel.ERROR,
        tag: 'X',
        message: 'm',
      })
    ).toBe('? ERROR [X] m');
  });
});

describe('createSessionLogZipContributor', () => {
  it('writes diagnostics/logs.txt from the current collector', async () => {
    const f = feed();
    const collector = createSessionLogCollector({ subscribe: f.subscribe });
    f.emit('hello');
    const files: Array<[string, Blob]> = [];
    const contributor = createSessionLogZipContributor(() => collector);

    const count = await contributor.contribute((path, blob) => {
      files.push([path, blob]);
      return Promise.resolve();
    });

    expect(contributor.subdir).toBe(SESSION_LOG_ZIP_SUBDIR);
    expect(count).toBe(1);
    expect(files[0]![0]).toBe(SESSION_LOG_FILE_NAME);
    expect(await files[0]![1].text()).toContain('hello');
  });

  // Why: only the clipboard copy is bounded; the zip is where the reader of
  // a cut copy is sent, so it must hold the whole log, past the copy bound.
  it('writes the whole log, past the copy bound', async () => {
    const f = feed();
    const collector = createSessionLogCollector({ subscribe: f.subscribe });
    for (let i = 0; i < 3000; i++) f.emit(`m${i} ${'x'.repeat(80)}`);
    const files: Blob[] = [];
    await createSessionLogZipContributor(() => collector).contribute(
      (_path, blob) => {
        files.push(blob);
        return Promise.resolve();
      }
    );

    const written = await files[0]!.text();
    expect(written.length).toBeGreaterThan(SESSION_LOG_COPY_MAX_CHARS);
    expect(written).toBe(collector.text());
  });

  it('writes nothing without a collector (a recording packaged after a reload)', async () => {
    const addFile = vi.fn();
    const count = await createSessionLogZipContributor(() => null).contribute(
      addFile
    );
    expect(count).toBe(0);
    expect(addFile).not.toHaveBeenCalled();
  });
});
