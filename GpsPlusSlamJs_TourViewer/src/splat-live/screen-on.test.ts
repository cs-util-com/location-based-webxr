import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { keepScreenOn, WAITS_MS } from "./screen-on.js";

type Seen = Parameters<typeof keepScreenOn>[0]["store"] extends {
  getState(): infer S;
}
  ? S
  : never;

function setup() {
  let state: Seen = {
    phase: "start",
    kept: null,
    finished: [],
    save: "idle",
    export: { status: "closed" },
    ...{ sharper: null, unseen: false },
  };
  const heard = new Set<() => void>();
  const lines: string[] = [];
  let on = 0;
  let started = 0;
  const stop = keepScreenOn({
    store: {
      getState: () => state,
      subscribe: (f) => {
        heard.add(f);
        return () => heard.delete(f);
      },
    },
    guard: (note) => {
      on++;
      started++;
      note("held");
      return { wasHidden: () => false, end: () => void on-- };
    },
    log: (line) => lines.push(line),
  });
  const set = (part: Partial<Seen>): void => {
    state = { ...state, ...part };
    for (const f of heard) f();
  };
  return { set, stop, lines, on: () => on, started: () => started, heard };
}

const KEPT = { step: 500, result: null };

// Why these tests matter: the page tells people to put the phone down. When
// the screen then goes dark, the training stops, and the browser may drop the
// page with a splat that took ten minutes and is not saved yet.
describe("keepScreenOn", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("holds the screen from the chosen file through a pause, once", () => {
    const t = setup();
    expect(t.on()).toBe(0);
    for (const phase of [
      "reading",
      "preparing",
      "training",
      "paused",
      "finishing",
    ] as const) {
      t.set({ phase });
      expect(t.on()).toBe(1);
    }
    expect(t.started()).toBe(1);
    expect(t.lines).toEqual(["the screen is kept on"]);
  });

  // Why this test matters: a long walk takes a while to be read. A screen that
  // went dark just as the question comes would hide it; one that nobody answers
  // must not burn all night.
  it("keeps it on while it asks, for a while", () => {
    const t = setup();
    t.set({ phase: "reading" });
    t.set({ phase: "asking" });
    expect(t.on()).toBe(1);
    vi.advanceTimersByTime(WAITS_MS + 1);
    expect(t.on()).toBe(0);
    t.set({ phase: "preparing" });
    expect(t.on()).toBe(1);
  });

  it("keeps it on for a splat that waits to be saved, and no longer", () => {
    const t = setup();
    t.set({ phase: "training", kept: KEPT });
    t.set({ phase: "ended" });
    vi.advanceTimersByTime(WAITS_MS - 1);
    expect(t.on()).toBe(1);
    vi.advanceTimersByTime(1);
    expect(t.on()).toBe(0);
  });

  it.each([{ save: "saved" }, { export: { status: "done" } }] as const)(
    "lets it go once the splat is a file: %o",
    (file) => {
      const t = setup();
      t.set({ phase: "training", kept: KEPT });
      t.set({ phase: "failed" });
      expect(t.on()).toBe(1);
      t.set(file);
      expect(t.on()).toBe(0);
    },
  );

  // Why this test matters: a file of one of two splats is none of the other,
  // which a page dropped in the dark would lose.
  it("keeps it on until both of two splats are files", () => {
    const t = setup();
    const other = (save: "idle" | "saved") => ({
      ...{ from: 1, shows: "sharper" as const },
      other: { kept: KEPT, save, enough: false },
    });
    t.set({ phase: "training", kept: KEPT, sharper: other("idle") });
    t.set({ phase: "ended", save: "saved" });
    expect(t.on()).toBe(1);
    t.set({ sharper: other("saved") });
    expect(t.on()).toBe(0);
    t.set({ save: "idle" });
    expect(t.on()).toBe(0);
  });

  // Why this test matters: the last piece of a long walk can fail before it has
  // a splat. The hour of the others is not saved yet all the same.
  it.each(["ended", "failed"] as const)(
    "keeps it on for finished pieces when the last one gave none: %s",
    (phase) => {
      const t = setup();
      t.set({ phase: "preparing", finished: [1, 2] });
      t.set({ phase });
      expect(t.on()).toBe(1);
      t.set({ save: "saved" });
      expect(t.on()).toBe(0);
    },
  );

  it("lets it go when it ends with nothing to save", () => {
    const t = setup();
    t.set({ phase: "preparing" });
    t.set({ phase: "failed" });
    expect(t.on()).toBe(0);
  });

  it("holds it again for another recording after one that was refused", () => {
    const t = setup();
    t.set({ phase: "reading" });
    t.set({ phase: "start" });
    expect(t.on()).toBe(0);
    t.set({ phase: "reading" });
    expect(t.on()).toBe(1);
  });

  it("leaves the screen alone while a run that came back waits for an answer", () => {
    const t = setup();
    t.set({ phase: "returned", kept: KEPT });
    expect(t.on()).toBe(0);
    t.set({ phase: "training" });
    expect(t.on()).toBe(1);
  });

  it("lets everything go when it is stopped", () => {
    const t = setup();
    t.set({ phase: "training" });
    t.stop();
    expect(t.on()).toBe(0);
    expect(t.heard.size).toBe(0);
  });
});
