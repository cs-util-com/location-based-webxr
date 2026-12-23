/**
 * The run log of the splat pages: plain lines with the time since the run
 * began, copied by hand after a trial on a device nobody can look into. A
 * tab that dies takes its memory along, so every change is also written to
 * the browser's storage, under one key that the next run overwrites; the
 * log of the last run is offered at the next visit, however it ended. A
 * diagnostic buffer, not app state: it lives beside the store.
 *
 * @see run-log.ts.md
 */

/** The trainer page's storage key. */
export const RUN_LOG_KEY = "splat-trainer.run-log";
/** The most lines a log keeps; past it the oldest go, but never a fact. */
export const RUN_LOG_LINES = 200;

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
  /** A line about the page or the device: every run's log opens with it. */
  fact(text: string): void;
  /** Starts a run: the log is emptied but for the facts, and the stored
   *  log of the run before is overwritten. */
  begin(): void;
  line(text: string): LogLine;
  /** Whether a run has begun since the page opened. */
  hasRun(): boolean;
  text(): string;
  /** The stored log of the last run, as it was when the page opened, or
   *  null. */
  readonly previous: string | null;
}

/** `m:ss` of a duration in ms. */
function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 60))}:${String(s % 60).padStart(2, "0")}`;
}

/** The lines of a stored log; null for none or anything that is not one. */
function storedLog(raw: string | null): string | null {
  if (raw === null) return null;
  let stored: unknown;
  try {
    stored = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof stored !== "object" || stored === null) return null;
  const { lines } = stored as { lines?: unknown };
  if (!Array.isArray(lines)) return null;
  const kept = lines.filter((l): l is string => typeof l === "string");
  return kept.length === 0 ? null : kept.join("\n");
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

  let previous: string | null = null;
  try {
    previous = storedLog(storage?.getItem(key) ?? null);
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
      storage.setItem(key, JSON.stringify({ lines: lines.map((l) => l.text) }));
    } catch {
      storage = null;
      pushNoCopy();
    }
  };

  return {
    previous,
    fact(text) {
      facts.push(text);
      push(text, true);
      store();
    },
    begin() {
      startedAt = deps.now();
      begun = true;
      lines = [];
      for (const f of facts) push(f, true);
      if (storage === null) pushNoCopy();
      store();
    },
    line(text) {
      const line = push(text);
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
    text: () => lines.map((l) => l.text).join("\n"),
  };
}
