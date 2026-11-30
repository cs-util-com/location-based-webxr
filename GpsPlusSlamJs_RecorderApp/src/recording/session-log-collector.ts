/**
 * The recording's own log: every framework log line from Start until the
 * summary is left,
 * kept for `diagnostics/logs.txt` in the zip and for the summary's Copy log.
 *
 * WHY NOT THE LOGGER'S RING. It holds the last 100 lines only, so the start
 * of a session, where most setup problems show, is gone after a minute.
 *
 * WHY A CAP. A long session can log for an hour, and a phone in AR logs
 * several lines a second. The bound is 20000 lines of at most 4096
 * characters: a worst case of about 80 MB of text, which only a log of
 * nothing but maximal lines would reach. Real lines are about 100
 * characters, so a full log is about 2 MB. The first 1000 lines (the start,
 * where setup problems show) and the newest 19000 (what led to Stop) are
 * kept; the lines in between go, and the header and a marker
 * line at the gap say how many.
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

/** At most this many lines are kept; the ones between head and ring go. */
const SESSION_LOG_MAX_LINES = 20_000;
/** A longer line is cut here, with a note of how much was cut. */
export const SESSION_LOG_MAX_LINE_CHARS = 4096;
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
  /** All kept lines, head and ring together (20000 by default). */
  readonly maxLines?: number;
  /**
   * How many of the first lines are always kept (a twentieth of
   * `maxLines` by default, so 1000); at least one line is left for the newest.
   */
  readonly headLines?: number;
}

/** One log entry as one line: ISO time, level, tag, message. */
export function formatLogLine(entry: LogEntry): string {
  const time = Number.isFinite(entry.timestamp)
    ? new Date(entry.timestamp).toISOString()
    : '?';
  const level = LogLevel[entry.level] ?? String(entry.level);
  return `${time} ${level} [${entry.tag}] ${entry.message}`;
}

/** Cuts a line over the cap and says how many characters went. */
function capLogLine(line: string): string {
  if (line.length <= SESSION_LOG_MAX_LINE_CHARS) return line;
  const cut = line.length - SESSION_LOG_MAX_LINE_CHARS;
  return `${line.slice(0, SESSION_LOG_MAX_LINE_CHARS)} [cut: ${cut} more characters]`;
}

/** The marker line where dropped lines were. */
export function droppedMarkerLine(dropped: number): string {
  return `# ... ${dropped} lines dropped here ...`;
}

/**
 * The text of a log: a header, then the head lines, the marker where lines
 * were dropped, and the newest lines.
 */
function formatLogText(
  head: readonly string[],
  dropped: number,
  newest: readonly string[] = []
): string {
  const kept = head.length + newest.length;
  const header =
    dropped === 0
      ? `# ${kept} log lines`
      : `# ${kept} log lines, ${dropped} lines dropped after the first ${head.length}`;
  const gap = dropped === 0 ? [] : [droppedMarkerLine(dropped)];
  return `${[header, ...head, ...gap, ...newest].join('\n')}\n`;
}

/**
 * The logger's ring (its last 100 lines) as log text: what Copy log copies
 * outside a recording.
 */
export function loggerRingText(
  entries: readonly LogEntry[] = getLogBuffer()
): string {
  return formatLogText(
    entries.map((e) => capLogLine(formatLogLine(e))),
    0
  );
}

/** Starts collecting now; call `close()` when the summary is left. */
export function createSessionLogCollector(
  options: SessionLogCollectorOptions = {}
): SessionLogCollector {
  const subscribe = options.subscribe ?? subscribeToLogs;
  const maxLines = Math.max(
    1,
    Math.floor(options.maxLines ?? SESSION_LOG_MAX_LINES)
  );
  const headCap = Math.min(
    maxLines - 1,
    Math.max(0, Math.floor(options.headLines ?? maxLines / 20))
  );
  const ringCap = maxLines - headCap;
  const head: string[] = [];
  // A circular buffer, so a long session never shifts thousands of lines.
  const ring: string[] = [];
  let ringStart = 0;
  let dropped = 0;

  const add = (line: string): void => {
    if (head.length < headCap) {
      head.push(line);
    } else if (ring.length < ringCap) {
      ring.push(line);
    } else {
      ring[ringStart] = line;
      ringStart = (ringStart + 1) % ringCap;
      dropped++;
    }
  };

  let unsubscribe: (() => void) | null = subscribe((entry) => {
    add(capLogLine(formatLogLine(entry)));
  });
  return {
    text: () =>
      formatLogText(head, dropped, [
        ...ring.slice(ringStart),
        ...ring.slice(0, ringStart),
      ]),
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
