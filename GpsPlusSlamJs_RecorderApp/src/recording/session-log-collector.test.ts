/**
 * Why these tests matter: `logs.txt` exists because the logger's ring keeps
 * only the last 100 lines, so a session's start, where setup problems show,
 * was lost. The collector must keep the early lines, stay bounded with an
 * honest dropped count, stop at close, and write nothing for a recording
 * packaged after a reload (no collector).
 */
import { describe, expect, it, vi } from 'vitest';

import {
  LogLevel,
  createLogger,
  type LogEntry,
} from 'gps-plus-slam-app-framework/utils/logger';
import {
  SESSION_LOG_FILE_NAME,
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

  it('drops the oldest lines over the cap and counts them in the header', () => {
    const f = feed();
    const collector = createSessionLogCollector({
      subscribe: f.subscribe,
      maxLines: 5000,
    });
    for (let i = 0; i < 5003; i++) f.emit(`m${i}`);

    const lines = collector.text().trimEnd().split('\n');
    expect(lines[0]).toBe('# 5000 log lines, 3 older lines dropped');
    expect(lines).toHaveLength(5001);
    expect(lines[1]).toContain('m3');
    expect(lines.at(-1)).toContain('m5002');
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

  it('writes nothing without a collector (a recording packaged after a reload)', async () => {
    const addFile = vi.fn();
    const count = await createSessionLogZipContributor(() => null).contribute(
      addFile
    );
    expect(count).toBe(0);
    expect(addFile).not.toHaveBeenCalled();
  });
});
