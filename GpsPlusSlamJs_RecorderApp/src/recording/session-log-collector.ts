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
 * WHY A SHORTER COPY. Android hands clipboard text to the system in one
 * transaction of about 1 MB, and its strings are two bytes a character, so
 * a full log can be refused by the system while `writeText` still
 * resolves: "Copied" with nothing on the clipboard. Copy log therefore
 * takes `text(SESSION_LOG_COPY_MAX_CHARS)`: the header, about the first
 * 20000 characters, then the newest lines up to 200000 characters in all,
 * with one line saying how many lines were left out and that the full log
 * is in the zip. The zip keeps the whole text. Outside a recording Copy log
 * copies the logger's ring, 100 lines of up to 4096 characters (about
 * 410000 at worst), under the same bound; its marker names no zip, since
 * there is none.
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
/** The most characters a Copy log copy holds (see WHY A SHORTER COPY). */
export const SESSION_LOG_COPY_MAX_CHARS = 200_000;
/** Of those, about this many go to the session's first lines. */
const SESSION_LOG_COPY_HEAD_CHARS = 20_000;

export interface SessionLogCollector {
  /**
   * The header and the kept lines, one per line. With `maxChars`, a text
   * over it keeps the header, the first lines and the newest ones, with a
   * marker counting the lines left out (`omittedMarkerLine`); `maxChars`
   * must leave room for the header, the marker and a line or two.
   */
  text(maxChars?: number): string;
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
 * The marker line where a Copy log copy left lines out; it names the zip's
 * file only when there is one (a session log, not the logger's ring).
 */
export function omittedMarkerLine(
  omitted: number,
  fullLogInZip = true
): string {
  return fullLogInZip
    ? `# ... ${omitted} lines left out of this copy; the full log is in the zip as ${SESSION_LOG_ZIP_SUBDIR}/${SESSION_LOG_FILE_NAME} ...`
    : `# ... ${omitted} lines left out of this copy ...`;
}

/**
 * How many of `lines`, taken in order, fit in `room` characters with
 * their newlines, and those characters.
 */
function linesThatFit(
  lines: readonly string[],
  room: number
): { count: number; chars: number } {
  let count = 0;
  let chars = 0;
  while (count < lines.length && chars + lines[count]!.length + 1 <= room) {
    chars += lines[count]!.length + 1;
    count++;
  }
  return { count, chars };
}

/**
 * A log text cut to `maxChars`: the header, the head lines that fit in
 * about the first 20000 characters, one marker for every line left out (the
 * dropped ones included) and the newest lines that fit the rest. With
 * dropped lines the start stops at the head and the end at the newest
 * lines, so the dropped ones stay inside the one gap.
 */
function cutLogText(
  header: string,
  head: readonly string[],
  dropped: number,
  newest: readonly string[],
  maxChars: number,
  fullLogInZip: boolean
): string {
  const lines = [...head, ...newest];
  const total = lines.length + dropped;
  const marker = (omitted: number): string =>
    omittedMarkerLine(omitted, fullLogInZip);
  // Room left once the header and the widest marker are in.
  const room = maxChars - (header.length + 1) - (marker(total).length + 1);
  const start = linesThatFit(
    dropped > 0 ? head : lines,
    Math.min(SESSION_LOG_COPY_HEAD_CHARS, room)
  );
  const endCandidates = dropped > 0 ? newest : lines.slice(start.count);
  const end = linesThatFit(
    [...endCandidates].reverse(),
    room - start.chars
  ).count;
  return `${[
    header,
    ...lines.slice(0, start.count),
    marker(total - start.count - end),
    ...lines.slice(lines.length - end),
  ].join('\n')}\n`;
}

/**
 * The text of a log: a header, then the head lines, the marker where lines
 * were dropped, and the newest lines; cut by `cutLogText` when longer than
 * `maxChars`, its marker naming the zip when `fullLogInZip`.
 */
function formatLogText(
  head: readonly string[],
  dropped: number,
  newest: readonly string[],
  maxChars = Infinity,
  fullLogInZip = true
): string {
  const kept = head.length + newest.length;
  const header =
    dropped === 0
      ? `# ${kept} log lines`
      : `# ${kept} log lines, ${dropped} lines dropped after the first ${head.length}`;
  const gap = dropped === 0 ? [] : [droppedMarkerLine(dropped)];
  const full = `${[header, ...head, ...gap, ...newest].join('\n')}\n`;
  return full.length <= maxChars
    ? full
    : cutLogText(header, head, dropped, newest, maxChars, fullLogInZip);
}

/**
 * The logger's ring (its last 100 lines) as log text: what Copy log copies
 * outside a recording. With `maxChars` it is cut like a session copy, its
 * marker naming no zip.
 */
export function loggerRingText(
  entries: readonly LogEntry[] = getLogBuffer(),
  maxChars?: number
): string {
  return formatLogText(
    entries.map((e) => capLogLine(formatLogLine(e))),
    0,
    [],
    maxChars,
    false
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
    text: (maxChars) =>
      formatLogText(
        head,
        dropped,
        [...ring.slice(ringStart), ...ring.slice(0, ringStart)],
        maxChars
      ),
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
