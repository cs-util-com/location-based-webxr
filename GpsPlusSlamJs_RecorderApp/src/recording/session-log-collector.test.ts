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
  SESSION_LOG_FILE_NAME,
  SESSION_LOG_MAX_LINE_CHARS,
  SESSION_LOG_ZIP_SUBDIR,
  createSessionLogCollector,
  createSessionLogZipContributor,
  formatLogLine,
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

  // Why: one runaway line (a dumped object, a data URL) must not fill the
  // zip; the cut says how much went.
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

  // Why: the zip is the one diagnostic log artefact, so it must hold the
  // full log even for a large multi-thousand-line session.
  it('writes the full log for a large session', async () => {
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
    expect(written.length).toBeGreaterThan(200_000);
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
