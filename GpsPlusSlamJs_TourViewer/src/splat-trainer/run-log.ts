/**
 * The run log of the splat pages: plain lines with the time since the run
 * began, copied by hand after a trial on a device nobody can look into. A
 * tab that dies takes its memory along, so every change is also written to
 * the browser's storage, where each open page has a log of its own that its
 * next run overwrites; the logs there are offered at the next visit, however
 * they ended. A diagnostic buffer, not app state: it lives beside the store.
 *
 * @see run-log.ts.md
 */

/** The trainer page's storage key. */
export const RUN_LOG_KEY = "splat-trainer.run-log";
/** The most lines a log keeps; past it the oldest go, but never a fact
 *  nor a line that is to be kept. */
export const RUN_LOG_LINES = 200;
/** The most logs stored: a tab for each stretch of a usual walk. */
const LOGS_KEPT = 5;

/** The parts of `localStorage` the log uses. Either may throw. */
export interface LogStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** A line already in the log. */
export interface LogLine {
  /** Replaces its text, keeping its place and time; nothing when the line
   *  has left the log. */
  set(text: string): void;
}

export interface RunLog {
  /** A line about the page or the device: every run's log holds it, after the
   *  run's header. */
  fact(text: string): void;
  /** Starts this page's log with this run's header and the shared facts.
   *  The stored logs of other pages stay. */
  begin(header?: readonly string[]): void;
  /** Goes on with the log of a run that an earlier visit left: its lines, then
   *  the facts that are not in them yet. Time starts at 0:00 again. */
  resume(earlier: string): void;
  /** `keep`: it stays when the log is cut, as a fact does, but is of this run
   *  only. */
  line(text: string, keep?: boolean): LogLine;
  /** Whether a run has begun since the page opened. */
  hasRun(): boolean;
  text(): string;
  /** What a page's "Copy log" gives: this page's log once a run has begun,
   *  then each of `kept` under a heading of its own. Null when there is
   *  neither, so nothing to offer. `withoutRun`: this page's lines come along
   *  before a run too, for a device on which none can begin. */
  copyText(withoutRun?: boolean): string | null;
  /** All stored logs, as they were then, the last one written first: of
   *  earlier visits and of other tabs. */
  readonly kept: readonly string[];
}

/** `m:ss` of a duration in ms. */
function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 60))}:${String(s % 60).padStart(2, "0")}`;
}

interface StoredLog {
  readonly id: string;
  readonly lines: readonly string[];
}

const linesOf = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((l): l is string => typeof l === "string")
    : [];

/** One stored log; none for anything that is not one. */
function storedLog(value: unknown): StoredLog[] {
  if (typeof value !== "object" || value === null) return [];
  const { id, lines } = value as { id?: unknown; lines?: unknown };
  const kept = linesOf(lines);
  return typeof id !== "string" || kept.length === 0
    ? []
    : [{ id, lines: kept }];
}

/** The stored logs, the last one written first. */
function storedLogs(raw: string | null): StoredLog[] {
  if (raw === null) return [];
  try {
    const { logs } = JSON.parse(raw) as { logs?: unknown };
    return Array.isArray(logs) ? logs.flatMap(storedLog) : [];
  } catch {
    // Not JSON, or JSON's null.
    return [];
  }
}

interface StoredLine {
  text: string;
  /** Stays when the log is cut. */
  readonly keep: boolean;
}

export function createRunLog(deps: {
  /** Null where the page has no storage. */
  readonly storage: LogStorage | null;
  /** Where in it; each page that keeps a log has a key of its own. */
  readonly key?: string;
  /** A clock in ms. */
  readonly now: () => number;
}): RunLog {
  const { key = RUN_LOG_KEY } = deps;
  const facts: string[] = [];
  let lines: StoredLine[] = [];
  let startedAt = deps.now();
  let begun = false;
  let storage = deps.storage;

  /** This page's log among the stored ones. */
  const id = Math.random().toString(36).slice(2);
  let kept: readonly string[] = [];
  try {
    const raw = storage?.getItem(key) ?? null;
    kept = storedLogs(raw).map((l) => l.lines.join("\n"));
  } catch {
    storage = null;
  }

  const push = (text: string, keep = false): StoredLine => {
    const line = { text: `${clock(deps.now() - startedAt)} ${text}`, keep };
    lines.push(line);
    if (lines.length > RUN_LOG_LINES) {
      lines.splice(
        Math.max(
          0,
          lines.findIndex((l) => !l.keep),
        ),
        1,
      );
    }
    return line;
  };
  const pushNoCopy = (): void => {
    push("log: this browser keeps no copy, a crash of the tab loses it", true);
  };

  /** Writes the log; before the first run nothing is, so that the log of
   *  the run before stays until a new one replaces it. */
  const store = (): void => {
    if (!begun || storage === null) return;
    try {
      // Read anew each time: another tab may have written meanwhile.
      const others = storedLogs(storage.getItem(key)).filter(
        (l) => l.id !== id,
      );
      const own: StoredLog = { id, lines: lines.map((l) => l.text) };
      const logs = [own, ...others].slice(0, LOGS_KEPT);
      storage.setItem(key, JSON.stringify({ logs }));
    } catch {
      storage = null;
      pushNoCopy();
    }
  };

  const whole = (): string => lines.map((l) => l.text).join("\n");

  return {
    kept,
    copyText(withoutRun = false) {
      const earlier = kept.map(
        (log, i) =>
          `--- an earlier log, ${String(i + 1)} of ${String(kept.length)} ---\n${log}`,
      );
      const own = begun || (withoutRun && lines.length > 0);
      const logs = own ? [whole(), ...earlier] : earlier;
      return logs.length === 0 ? null : logs.join("\n\n");
    },
    fact(text) {
      facts.push(text);
      push(text, true);
      store();
    },
    begin(header = []) {
      startedAt = deps.now();
      begun = true;
      lines = [];
      for (const line of header) push(line, true);
      for (const f of facts) push(f, true);
      if (storage === null) pushNoCopy();
      store();
    },
    resume(earlier) {
      startedAt = deps.now();
      begun = true;
      const was = earlier.split("\n").slice(-RUN_LOG_LINES);
      lines = was.map((text) => ({ text, keep: false }));
      const said = new Set(was.map((l) => l.slice(l.indexOf(" ") + 1)));
      for (const f of facts) if (!said.has(f)) push(f, true);
      if (storage === null) pushNoCopy();
      store();
    },
    line(text, keep) {
      const line = push(text, keep);
      store();
      return {
        set(next) {
          if (!lines.includes(line)) return;
          line.text = `${line.text.slice(0, line.text.indexOf(" "))} ${next}`;
          store();
        },
      };
    },
    hasRun: () => begun,
    text: whole,
  };
}
