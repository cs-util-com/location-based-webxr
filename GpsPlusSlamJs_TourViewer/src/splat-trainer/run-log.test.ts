import { describe, expect, it } from "vitest";

import {
  createRunLog,
  RUN_LOG_KEY,
  RUN_LOG_LINES,
  type LogStorage,
} from "./run-log.js";

/**
 * Why these tests matter: the log is the only thing that comes back from a
 * trial on somebody's phone. A tab killed for memory takes the page's own
 * copy along, so what the storage holds at that moment, and that the next
 * visit offers it, decides whether the trial has to be repeated.
 */

function fakeStorage(): LogStorage & { items: Map<string, string> } {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (k) => items.get(k) ?? null,
    setItem: (k, v) => void items.set(k, v),
  };
}

function setup(storage: LogStorage | null = fakeStorage()) {
  let t = 0;
  const open = () => createRunLog({ storage, now: () => t });
  return { log: open(), open, storage, at: (ms: number) => (t = ms) };
}

describe("createRunLog", () => {
  it("writes each line with the time since the run began, the facts first", () => {
    const { log, at } = setup();
    log.fact("device: a phone");
    at(5000);
    log.begin();
    at(70_000);
    log.line("zip read");
    expect(log.text()).toBe("0:00 device: a phone\n1:05 zip read");
  });

  it("adds a fact that arrives during the run, and opens the next run with it", () => {
    const { log } = setup();
    log.begin();
    log.line("reading");
    log.fact("graphics card: x");
    expect(log.text()).toBe("0:00 reading\n0:00 graphics card: x");
    log.begin();
    expect(log.text()).toBe("0:00 graphics card: x");
  });

  it("replaces a line in its place, and does nothing once the line is gone", () => {
    const { log, at } = setup();
    log.begin();
    const steps = log.line("steps 10");
    log.line("after it");
    at(9000);
    steps.set("steps 20");
    expect(log.text()).toBe("0:00 steps 20\n0:00 after it");
    log.begin();
    steps.set("steps 30");
    expect(log.text()).toBe("");
  });

  it("keeps the last 200 lines", () => {
    const { log, storage } = setup();
    log.begin();
    for (let i = 0; i < RUN_LOG_LINES + 5; i++) log.line(`line ${String(i)}`);
    const lines = log.text().split("\n");
    expect(lines).toHaveLength(200);
    expect(lines[0]).toBe("0:00 line 5");
    expect(lines.at(-1)).toBe("0:00 line 204");
    const stored = JSON.parse(storage?.getItem(RUN_LOG_KEY) ?? "{}") as {
      lines: string[];
    };
    expect(stored.lines).toEqual(lines);
  });

  it("offers the log of a run that was cut off, with its last change", () => {
    const { log, open } = setup();
    log.begin();
    log.running(true);
    const steps = log.line("steps 10");
    steps.set("steps 1480 of 3000");
    // The tab dies here: nothing else is written.
    expect(open().previous).toBe("0:00 steps 1480 of 3000");
    // It stays on offer until a new run begins.
    expect(open().previous).toBe("0:00 steps 1480 of 3000");
  });

  it("offers nothing after a run that ended, before any run, or once a new one began", () => {
    const { log, open } = setup();
    expect(log.previous).toBeNull();
    log.begin();
    log.running(true);
    log.line("training");
    const next = open();
    expect(next.previous).not.toBeNull();
    next.begin();
    next.line("another run");
    next.running(false);
    expect(open().previous).toBeNull();
  });

  // Why: the facts of a page just opened must not replace the one copy of
  // the log the person came back for.
  it("leaves the stored log alone until a run begins", () => {
    const { log, open } = setup();
    log.begin();
    log.running(true);
    log.line("training");
    open().fact("device: a phone");
    expect(open().previous).toBe("0:00 training");
  });

  it.each([
    "not json",
    "null",
    "[]",
    '{"ended":false}',
    '{"ended":false,"lines":[]}',
    '{"ended":false,"lines":[1,null]}',
    '{"lines":["x"]}',
  ])("ignores a stored value that is no cut-off log: %s", (raw) => {
    const storage = fakeStorage();
    storage.setItem(RUN_LOG_KEY, raw);
    expect(setup(storage).log.previous).toBeNull();
  });

  // Why: a full or forbidden storage must cost the copy, never the run.
  it("goes on in memory where the storage is missing or refuses, and says so once", () => {
    const refusing: LogStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error("quota");
      },
    };
    const forbidden: LogStorage = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
    };
    for (const storage of [refusing, forbidden, null]) {
      const { log } = setup(storage);
      log.begin();
      log.line("one");
      log.line("two");
      expect(log.text().match(/keeps no copy/g)).toHaveLength(1);
      expect(log.text()).toContain("two");
    }
  });
});
