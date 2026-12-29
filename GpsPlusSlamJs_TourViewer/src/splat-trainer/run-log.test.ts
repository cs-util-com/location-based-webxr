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
  // Long runs need their own start details even after the oldest lines go.
  it("keeps the run header before facts until the next run", () => {
    const { log, open } = setup();
    log.fact("device");
    log.begin(["start", "switches"]);
    for (let i = 0; i < RUN_LOG_LINES; i++) log.line("step");
    expect(open().kept[0]?.split("\n").slice(0, 3)).toEqual([
      "0:00 start",
      "0:00 switches",
      "0:00 device",
    ]);
    log.begin();
    expect(log.text()).toBe("0:00 device");
  });

  it("writes each line with the time since the run began, the facts first", () => {
    const { log, at } = setup();
    log.fact("device: a phone");
    at(5000);
    log.begin();
    at(70_000);
    log.line("zip read");
    expect(log.text()).toBe("0:00 device: a phone\n1:05 zip read");
  });

  // Why this test matters: a run that went on after a crash is one run. Its log
  // must tell all of it, and what the page is that went on with it.
  it("goes on with the log of an earlier visit, in the storage too", () => {
    const { log, open, at } = setup();
    log.fact("device: a phone");
    log.fact("browser 2");
    at(9000);
    log.resume("0:00 device: a phone\n0:00 browser 1\n7:30 step 3000");
    at(10_000);
    log.line("came back");
    const text = [
      ...["0:00 device: a phone", "0:00 browser 1", "7:30 step 3000"],
      ...["0:00 browser 2", "0:01 came back"],
    ].join("\n");
    expect(log.text()).toBe(text);
    expect(open().kept[0]).toBe(text);
    // One that is full already keeps its newest lines.
    log.resume(
      Array.from({ length: 300 }, (_, i) => `0:01 ${String(i)}`).join("\n"),
    );
    expect(log.text().split("\n")).toHaveLength(RUN_LOG_LINES);
    expect(log.text()).toContain("0:01 299");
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

  // Why: the settings and the device's limits decide what a long run's log
  // means; losing them to the 200-line cut made the rest unreadable.
  it("keeps the facts when it is cut, and drops the oldest lines after them", () => {
    const { log } = setup();
    log.fact("settings: phone");
    log.begin();
    log.line("reading");
    log.fact("graphics card: x");
    for (let i = 0; i < RUN_LOG_LINES; i++) log.line(`line ${String(i)}`);
    const lines = log.text().split("\n");
    expect(lines).toHaveLength(200);
    expect(lines.slice(0, 3)).toEqual([
      "0:00 settings: phone",
      "0:00 graphics card: x",
      "0:00 line 2",
    ]);
    expect(lines.at(-1)).toBe("0:00 line 199");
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
      logs: { lines: string[] }[];
    };
    expect(stored.logs.map((l) => l.lines)).toEqual([lines]);
  });

  it("offers the log of a run that was cut off, with its last change", () => {
    const { log, open } = setup();
    log.begin();
    const steps = log.line("steps 10");
    steps.set("steps 1480 of 3000");
    // The tab dies here: nothing else is written.
    expect(open().kept[0]).toBe("0:00 steps 1480 of 3000");
    // It stays on offer until a new run begins.
    expect(open().kept[0]).toBe("0:00 steps 1480 of 3000");
  });

  // Why: a run that ended by itself is the one whose log is wanted most, and
  // a page closed before "Copy log" was tapped must not cost it.
  it("offers the log of the last run however it ended, and nothing before any run", () => {
    const { log, open } = setup();
    expect(log.kept).toEqual([]);
    log.begin();
    log.line("stretch 1 finished");
    log.line("training ended: every stretch is through");
    const next = open();
    expect(next.kept).toEqual([log.text()]);
    next.begin();
    next.line("another run");
    expect(open().kept[0]).toBe("0:00 another run");
  });

  // Why: each "Look at it" opens a tab of its own. The log of the one that died
  // is the one that is wanted, whatever the others still write.
  it("keeps the logs of several open tabs, the last one written first", () => {
    const { log, open } = setup();
    const other = open();
    log.begin();
    log.line("the tab that dies");
    other.begin();
    other.line("the tab that goes on");
    expect(open().kept).toEqual([
      "0:00 the tab that goes on",
      "0:00 the tab that dies",
    ]);
    // A tab replaces its own log only.
    other.begin();
    other.line("its next run");
    expect(open().kept).toEqual([
      "0:00 its next run",
      "0:00 the tab that dies",
    ]);
    expect(open().kept[0]).toBe("0:00 its next run");
  });

  // Why: the storage is small, and the page's other data lives there too.
  it("keeps five logs at most", () => {
    const { open } = setup();
    for (let i = 0; i < 7; i++) {
      const tab = open();
      tab.begin();
      tab.line(`tab ${String(i)}`);
    }
    expect(open().kept).toEqual([6, 5, 4, 3, 2].map((i) => `0:00 tab ${i}`));
  });

  // Why: both pages offer one button. It must hold the run that crashed in
  // another tab as well as this one, told apart, and the bare facts of a page
  // that has run nothing only when they are asked for.
  it("gives this page's run and the logs from before as one text, or null", () => {
    const { log, open } = setup();
    log.fact("device: a phone");
    expect(log.copyText()).toBeNull();
    expect(log.copyText(true)).toBe("0:00 device: a phone");
    log.begin();
    const other = open();
    other.begin();
    other.line("newer");
    const page = open();
    const before =
      "--- an earlier log, 1 of 2 ---\n0:00 newer\n\n--- an earlier log, 2 of 2 ---\n0:00 device: a phone";
    page.fact("device: a phone");
    expect(page.copyText()).toBe(before);
    page.begin();
    page.line("now");
    expect(page.copyText()).toBe(`0:00 device: a phone\n0:00 now\n\n${before}`);
  });

  // Why: the page offers "Copy log" from the first run on, also while the
  // next recording is being chosen.
  it("says whether a run has begun", () => {
    const { log } = setup();
    log.fact("device: a phone");
    expect(log.hasRun()).toBe(false);
    log.begin();
    expect(log.hasRun()).toBe(true);
  });

  // Why: the facts of a page just opened must not replace the one copy of
  // the log the person came back for.
  it("leaves the stored log alone until a run begins", () => {
    const { log, open } = setup();
    log.begin();
    log.line("training");
    open().fact("device: a phone");
    expect(open().kept[0]).toBe("0:00 training");
  });

  it.each([
    "not json",
    "null",
    "[]",
    "{}",
    '{"logs":"x"}',
    '{"logs":[null,1,{}]}',
    '{"logs":[{"id":"a","lines":"x"}]}',
    '{"logs":[{"id":"a","lines":[]}]}',
    '{"logs":[{"id":"a","lines":[1,null]}]}',
    '{"logs":[{"lines":["no id"]}]}',
    '{"lines":"x"}',
    '{"lines":[1,null]}',
  ])("ignores a stored value that is no log: %s", (raw) => {
    const storage = fakeStorage();
    storage.setItem(RUN_LOG_KEY, raw);
    expect(setup(storage).log.kept).toEqual([]);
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
