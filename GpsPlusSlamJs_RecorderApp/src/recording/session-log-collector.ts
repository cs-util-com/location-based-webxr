/**
 * The recording's own log: every framework log line from Start to Stop,
 * kept for `diagnostics/logs.txt` in the zip and for the summary's Copy log.
 *
 * WHY NOT THE LOGGER'S RING. It holds the last 100 lines only, so the start
 * of a session, where most setup problems show, is gone after a minute.
 *
 * WHY A CAP. A long session can log for an hour; 5000 lines (some hundreds
 * of KB) keep the zip and the clipboard reasonable. The oldest lines go, and
 * the file header says how many.
 *
 * @see session-log-collector.ts.md
 */

import {
  LogLevel,
  getLogBuffer,
  subscribeToLogs,
  type LogEntry,
} from 'gps-plus-slam-app-framework/utils/logger';
import type { ZipExportContributor } from 'gps-plus-slam-app-framework/storage/zip-export';

/** At most this many lines are kept; older ones are dropped and counted. */
const SESSION_LOG_MAX_LINES = 5000;
/** The contributor's zip folder; the file is `diagnostics/logs.txt`. */
export const SESSION_LOG_ZIP_SUBDIR = 'diagnostics';
export const SESSION_LOG_FILE_NAME = 'logs.txt';

export interface SessionLogCollector {
  /** The header and the kept lines, one per line. */
  text(): string;
  /** Stops collecting; the text stays readable. Idempotent. */
  close(): void;
}

export interface SessionLogCollectorOptions {
  /** The log feed (the framework logger's, by default). */
  readonly subscribe?: (onEntry: (entry: LogEntry) => void) => () => void;
  readonly maxLines?: number;
}

/** One log entry as one line: ISO time, level, tag, message. */
export function formatLogLine(entry: LogEntry): string {
  const time = Number.isFinite(entry.timestamp)
    ? new Date(entry.timestamp).toISOString()
    : '?';
  const level = LogLevel[entry.level] ?? String(entry.level);
  return `${time} ${level} [${entry.tag}] ${entry.message}`;
}

/** The text of a log: a header, then one line per entry. */
function formatLogText(lines: readonly string[], droppedLines: number): string {
  const dropped =
    droppedLines > 0 ? `, ${droppedLines} older lines dropped` : '';
  return `# ${lines.length} log lines${dropped}\n${lines.join('\n')}\n`;
}

/**
 * The logger's ring (its last 100 lines) as log text: what Copy log copies
 * outside a recording.
 */
export function loggerRingText(
  entries: readonly LogEntry[] = getLogBuffer()
): string {
  return formatLogText(entries.map(formatLogLine), 0);
}

/** Starts collecting now; call `close()` at Stop. */
export function createSessionLogCollector(
  options: SessionLogCollectorOptions = {}
): SessionLogCollector {
  const subscribe = options.subscribe ?? subscribeToLogs;
  const maxLines = Math.max(
    1,
    Math.floor(options.maxLines ?? SESSION_LOG_MAX_LINES)
  );
  const lines: string[] = [];
  let dropped = 0;
  let unsubscribe: (() => void) | null = subscribe((entry) => {
    lines.push(formatLogLine(entry));
    if (lines.length > maxLines) {
      lines.shift();
      dropped++;
    }
  });
  return {
    text: () => formatLogText(lines, dropped),
    close() {
      unsubscribe?.();
      unsubscribe = null;
    },
  };
}

/**
 * Writes `diagnostics/logs.txt` from the current recording's collector, or
 * nothing when there is none (a recording packaged after a reload).
 */
export function createSessionLogZipContributor(
  getCollector: () => SessionLogCollector | null
): ZipExportContributor {
  return {
    subdir: SESSION_LOG_ZIP_SUBDIR,
    async contribute(addFile) {
      const collector = getCollector();
      if (collector === null) return 0;
      await addFile(
        SESSION_LOG_FILE_NAME,
        new Blob([collector.text()], { type: 'text/plain' })
      );
      return 1;
    },
  };
}
