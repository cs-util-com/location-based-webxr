/**
 * Why these tests matter: a fetched cell is drawn first and written to the
 * browser storage afterwards. Until the write has ended the cell exists only
 * in this queue, so the queue must hand it out, must not lose a newer copy to
 * an older write, and must not hold the store's turn forever. And the write
 * must stay out of the way while someone waits for a picture.
 *
 * @see deferred-writes.ts.md
 */

import { describe, expect, it, onTestFinished, vi } from "vitest";
import fc from "fast-check";
import {
  DeferredWrites,
  WRITE_HOLD_MAX_MS,
  WriteHold,
} from "./deferred-writes.js";

const macrotask = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 0));

/** A turn that is given by hand. */
function manualTurn() {
  const waiting: (() => void)[] = [];
  return {
    turn: () => new Promise<void>((resolve) => waiting.push(resolve)),
    async give() {
      waiting.shift()?.();
      await macrotask();
    },
  };
}

describe("DeferredWrites", () => {
  it("holds a value until its write has ended, then lets it go", async () => {
    const { turn, give } = manualTurn();
    let endWrite: () => void = () => {};
    const write = vi.fn(
      () => new Promise<void>((resolve) => (endWrite = resolve)),
    );
    const writes = new DeferredWrites<string>({ write, turn });

    writes.add("a", "one");
    expect(write).not.toHaveBeenCalled();
    expect(writes.get("a")).toBe("one");

    await give();
    expect(write).toHaveBeenCalledWith("a", "one");
    expect(writes.get("a")).toBe("one"); // being written: still ours

    endWrite();
    await writes.settled();
    expect(writes.get("a")).toBeUndefined();
  });

  it("writes one value at a time, asking for a turn before each", async () => {
    // Two dense cells written back to back would hold the worker for both.
    const { turn, give } = manualTurn();
    const written: string[] = [];
    const writes = new DeferredWrites<string>({
      write: (key) => {
        written.push(key);
        return Promise.resolve();
      },
      turn,
    });
    writes.add("a", "1");
    writes.add("b", "2");
    await give();
    expect(written).toEqual(["a"]);
    await give();
    expect(written).toEqual(["a", "b"]);
  });

  it("writes a newer value that arrived during the older one's write", async () => {
    const written: string[] = [];
    let endFirst: () => void = () => {};
    const writes = new DeferredWrites<string>({
      write: (_key, value) => {
        written.push(value);
        return written.length === 1
          ? new Promise<void>((resolve) => (endFirst = resolve))
          : Promise.resolve();
      },
    });
    writes.add("a", "old");
    await macrotask();
    writes.add("a", "new");
    endFirst();
    await writes.settled();
    expect(written).toEqual(["old", "new"]);
    expect(writes.get("a")).toBeUndefined();
  });

  it("goes on after a failed write, and after a turn that throws", async () => {
    // One full disk must not stop every later write, or leave a value held.
    const written: string[] = [];
    let turns = 0;
    const writes = new DeferredWrites<string>({
      write: (key) => {
        written.push(key);
        return key === "a"
          ? Promise.reject(new Error("disk full"))
          : Promise.resolve();
      },
      turn: () =>
        ++turns === 2 ? Promise.reject(new Error("no turn")) : macrotask(),
    });
    writes.add("a", "1");
    writes.add("b", "2");
    await writes.settled();
    expect(written).toEqual(["a", "b"]);
    expect(writes.get("a")).toBeUndefined();
    expect(writes.get("b")).toBeUndefined();
  });

  it("goes on after a write that throws before it returns a promise", async () => {
    // The queue would end there: every later cell stays in memory, unstored.
    const written: string[] = [];
    const writes = new DeferredWrites<string>({
      write: (key) => {
        if (key === "a") throw new Error("not ready");
        written.push(key);
        return Promise.resolve();
      },
      turn: macrotask,
    });
    writes.add("a", "1");
    writes.add("b", "2");
    await expect(writes.settled()).resolves.toBeUndefined();
    expect(written).toEqual(["b"]);
  });

  it("drops a waiting value, and waits for a write in progress", async () => {
    // Deleting a stored cell needs both: a write that ends after the delete
    // would bring the cell back.
    const { turn, give } = manualTurn();
    let endWrite: () => void = () => {};
    const write = vi.fn(
      () => new Promise<void>((resolve) => (endWrite = resolve)),
    );
    const writes = new DeferredWrites<string>({ write, turn });
    writes.add("a", "1");
    writes.add("b", "2");
    await writes.drop("b");
    expect(writes.get("b")).toBeUndefined();

    await give();
    let dropped = false;
    const dropping = writes.drop("a").then(() => (dropped = true));
    await macrotask();
    expect(dropped).toBe(false);
    endWrite();
    await dropping;
    await writes.settled();
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("ends with the last value of every key written, whatever the order", async () => {
    // A property, because the hazard is an interleaving: a value added while
    // the queue is just running dry must not be left waiting forever.
    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.record({
            key: fc.constantFrom("a", "b", "c"),
            value: fc.integer(),
            pause: fc.integer({ min: 0, max: 6 }),
          }),
          { maxLength: 20 },
        ),
        async (steps) => {
          const stored = new Map<string, number>();
          const writes = new DeferredWrites<number>({
            write: async (key, value) => {
              await Promise.resolve();
              stored.set(key, value);
            },
            turn: () => Promise.resolve(),
          });
          const last = new Map<string, number>();
          for (const { key, value, pause } of steps) {
            writes.add(key, value);
            last.set(key, value);
            for (let i = 0; i < pause; i++) await Promise.resolve();
          }
          await writes.settled();
          expect(stored).toEqual(last);
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe("WriteHold", () => {
  it("gives a turn only when nobody holds, and in its own task", async () => {
    const hold = new WriteHold();
    const releaseA = hold.hold();
    const releaseB = hold.hold();
    let given = false;
    const turn = hold.turn().then(() => (given = true));

    await macrotask();
    releaseA();
    releaseA(); // a second release of the same hold must not free the other
    await macrotask();
    expect(given).toBe(false);

    releaseB();
    await Promise.resolve();
    expect(given).toBe(false); // not in the task that released it
    await turn;
    expect(given).toBe(true);
  });

  it("waits again when a new hold came before the turn was given", async () => {
    const hold = new WriteHold();
    const release = hold.hold();
    let given = false;
    const turn = hold.turn().then(() => (given = true));
    await macrotask();
    release();
    const releaseNext = hold.hold();
    await macrotask();
    await macrotask();
    expect(given).toBe(false);
    releaseNext();
    await turn;
    expect(given).toBe(true);
  });

  it("gives the turn after half a minute when the holds never leave a gap", async () => {
    // Somebody who walks or clicks on asks for the next picture before the
    // last one's hold is released. Without a limit the fetched cells would
    // stay in memory, be lost with the tab, and the clean-up would never run.
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const hold = new WriteHold();
    let release = hold.hold();
    const written: string[] = [];
    const writes = new DeferredWrites<string>({
      write: (key) => {
        written.push(key);
        return Promise.resolve();
      },
      turn: hold.turn,
    });
    writes.add("a", "1");
    writes.add("b", "2");
    const goOnFor = async (ms: number): Promise<void> => {
      for (let passed = 0; passed < ms; passed += 1000) {
        const next = hold.hold();
        release();
        release = next;
        await vi.advanceTimersByTimeAsync(1000);
      }
    };

    await goOnFor(WRITE_HOLD_MAX_MS - 1000);
    expect(written).toEqual([]);
    await goOnFor(2000);
    expect(written).toEqual(["a"]); // one write, not the whole queue
    await goOnFor(WRITE_HOLD_MAX_MS);
    expect(written).toEqual(["a", "b"]);

    release();
    await writes.settled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
