/**
 * WHY THESE TESTS MATTER. On a weak line the page stood empty for a minute and
 * more without a word. Words that come for every quick start, or that stay over
 * the finished map, would be no better.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  sayWhenSlow,
  SLOW_START_MESSAGE,
  SLOW_START_MS,
} from "./slow-start.js";

const after = <T>(ms: number, answer: () => T): Promise<T> =>
  new Promise((resolve) => setTimeout(resolve, ms)).then(answer);

describe("a start that takes long", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("is said at the limit, and no longer once it is done", async () => {
    const [say, unsay, fail] = [vi.fn(), vi.fn(), vi.fn()];
    const start = after(60_000, () => "rules");
    const said = sayWhenSlow(start, { say, unsay, fail });
    await vi.advanceTimersByTimeAsync(SLOW_START_MS - 1);
    expect(say).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(say).toHaveBeenCalledExactlyOnceWith(SLOW_START_MESSAGE);
    expect(unsay).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60_000);
    await expect(said).resolves.toBe("rules");
    expect(unsay).toHaveBeenCalledOnce();
    expect(say).toHaveBeenCalledOnce();
    expect(fail).not.toHaveBeenCalled();
  });

  // Why: taken down with nothing in their place, the slow words left an empty
  // page; the reason stood only in a panel that is closed at the start.
  it("says why it failed, in the place of the slow words", async () => {
    const [say, unsay, fail] = [vi.fn(), vi.fn(), vi.fn()];
    const start = after(20_000, () => {
      throw new Error("no worker");
    });
    const failed = sayWhenSlow(start, { say, unsay, fail }).catch(String);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await failed).toBe("Error: no worker");
    expect(say).toHaveBeenCalledOnce();
    expect(fail).toHaveBeenCalledExactlyOnceWith("Failed: no worker");
    expect(unsay).not.toHaveBeenCalled();
  });

  // Why: a start that fails at once leaves the same empty page.
  it("says why it failed before the slow words came, too", async () => {
    const [say, unsay, fail] = [vi.fn(), vi.fn(), vi.fn()];
    const start = Promise.reject(new Error("no rules"));
    await expect(sayWhenSlow(start, { say, unsay, fail })).rejects.toThrow();
    expect(fail).toHaveBeenCalledExactlyOnceWith("Failed: no rules");
    expect(vi.getTimerCount()).toBe(0);
    expect(say).not.toHaveBeenCalled();
  });

  it("says nothing of a quick one", async () => {
    const [say, unsay, fail] = [vi.fn(), vi.fn(), vi.fn()];
    await sayWhenSlow(Promise.resolve(), { say, unsay, fail });
    expect(vi.getTimerCount()).toBe(0);
    expect(say).not.toHaveBeenCalled();
    expect(unsay).not.toHaveBeenCalled();
  });
});
