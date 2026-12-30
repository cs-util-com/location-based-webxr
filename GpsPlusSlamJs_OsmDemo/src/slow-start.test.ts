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
    const [say, unsay] = [vi.fn(), vi.fn()];
    const start = after(60_000, () => "rules");
    const said = sayWhenSlow(start, say, unsay);
    await vi.advanceTimersByTimeAsync(SLOW_START_MS - 1);
    expect(say).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(say).toHaveBeenCalledExactlyOnceWith(SLOW_START_MESSAGE);
    expect(unsay).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60_000);
    await expect(said).resolves.toBe("rules");
    expect(unsay).toHaveBeenCalledOnce();
    expect(say).toHaveBeenCalledOnce();
  });

  it("is no longer said when it failed, so that the failure can be read", async () => {
    const unsay = vi.fn();
    const start = after(20_000, () => {
      throw new Error("no worker");
    });
    const failed = sayWhenSlow(start, vi.fn(), unsay).catch(String);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await failed).toBe("Error: no worker");
    expect(unsay).toHaveBeenCalledOnce();
  });

  it("says nothing of a quick one", async () => {
    const [say, unsay] = [vi.fn(), vi.fn()];
    await sayWhenSlow(Promise.resolve(), say, unsay);
    expect(vi.getTimerCount()).toBe(0);
    expect(say).not.toHaveBeenCalled();
    expect(unsay).not.toHaveBeenCalled();
  });
});
