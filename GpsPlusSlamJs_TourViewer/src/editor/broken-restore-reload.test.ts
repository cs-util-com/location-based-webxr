/**
 * Why these tests matter: after a Restore that broke off the page can only be
 * reloaded, and the reload is where work could still go. A save that runs
 * must not be cut off without the browser asking, and a creator who then
 * chooses to stay must be able to press the reload again and get the whole
 * wait, not a stale answer from the first press.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBrokenRestoreReload } from "./broken-restore-reload.js";

const WAIT = 10_000;

/** A page whose save and lock the test ends itself. */
function page() {
  const log: string[] = [];
  let running = false;
  let endSave: () => void = () => undefined;
  let saved = Promise.resolve();
  let letLockGo: () => void = () => undefined;
  let released = Promise.resolve();
  const reload = createBrokenRestoreReload({
    saving: () => running,
    savesSettled: () => saved,
    draft: {
      idle: () => {
        log.push("idle");
        return Promise.resolve();
      },
      close: () => log.push("close"),
      letGo: () => released,
    },
    leave: (unasked) => log.push(unasked ? "leave" : "leave, browser asks"),
    waitMs: WAIT,
  });
  return {
    log,
    reload,
    startSave() {
      running = true;
      saved = new Promise((resolve) => {
        endSave = () => {
          running = false;
          resolve();
        };
      });
    },
    endSave: () => endSave(),
    holdLock() {
      released = new Promise((resolve) => {
        letLockGo = resolve;
      });
    },
    letLockGo: () => letLockGo(),
  };
}

const flushed = () => vi.advanceTimersByTimeAsync(0);

describe("the reload after a Restore that broke off", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  // Why: a save that lands moves the draft to the file it wrote, which a
  // closed draft no longer does; and a page loaded while the draft's lock is
  // held is told that another tab has the tour, and offers nothing.
  it("waits for the save, then closes the draft, then for its lock, and leaves unasked", async () => {
    const p = page();
    p.startSave();
    p.holdLock();
    const done = p.reload();
    await flushed();
    expect(p.log).toEqual([]);
    p.endSave();
    await flushed();
    expect(p.log).toEqual(["idle", "close"]);
    p.letLockGo();
    await done;
    expect(p.log).toEqual(["idle", "close", "leave"]);
  });

  // Why: the save writes the creator's file. Cut off by a reload nobody was
  // asked about, it is lost without a word.
  it("lets the browser ask when the save still runs at the limit, the draft left open", async () => {
    const p = page();
    p.startSave();
    const done = p.reload();
    await vi.advanceTimersByTimeAsync(WAIT);
    await done;
    expect(p.log).toEqual(["leave, browser asks"]);
  });

  // Why: the creator may answer the browser with "stay". The save then ends
  // while the page stands there: the first press must do nothing more, and
  // the second one runs the whole wait and asks nothing.
  it("pressed again after the creator stayed, it waits anew and closes the draft once", async () => {
    const p = page();
    p.startSave();
    const first = p.reload();
    await vi.advanceTimersByTimeAsync(WAIT);
    await first;
    p.endSave();
    await flushed();
    expect(p.log).not.toContain("close");
    p.log.length = 0;
    await p.reload();
    expect(p.log).toEqual(["idle", "close", "leave"]);
  });

  // Why: with the save still running at the second press, that one must ask
  // again: the answer to the first said nothing about it.
  it("pressed again while the save still runs, the browser asks again", async () => {
    const p = page();
    p.startSave();
    for (let press = 0; press < 2; press += 1) {
      const done = p.reload();
      await vi.advanceTimersByTimeAsync(WAIT);
      await done;
    }
    expect(p.log).toEqual(["leave, browser asks", "leave, browser asks"]);
  });

  // Why: the reload is the one way on. A wait that fails or never ends must
  // not take it away.
  it("leaves also when the lock is never let go, or the wait fails", async () => {
    const stuck = page();
    stuck.holdLock();
    const done = stuck.reload();
    await vi.advanceTimersByTimeAsync(WAIT);
    await done;
    expect(stuck.log).toEqual(["idle", "close", "leave"]);

    const left: boolean[] = [];
    await createBrokenRestoreReload({
      saving: () => false,
      savesSettled: () => Promise.reject(new Error("no end")),
      draft: {
        idle: () => Promise.resolve(),
        close: () => undefined,
        letGo: () => Promise.resolve(),
      },
      leave: (unasked) => left.push(unasked),
      waitMs: WAIT,
    })();
    expect(left).toEqual([true]);
  });
});
