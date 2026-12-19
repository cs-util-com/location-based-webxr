/**
 * `arrives-within.ts`: a wait with an end.
 *
 * Why these tests matter: the city's start waits for an optional file. A
 * request that hangs never rejects, so without an end the start would hang
 * with it.
 *
 * @see arrives-within.ts.md
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { arrivesWithin } from "./arrives-within.js";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("arrivesWithin", () => {
  it("gives what arrives in time and leaves no timer behind", async () => {
    await expect(arrivesWithin(Promise.resolve(7), 1000)).resolves.toBe(7);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("passes a failure on as it is and leaves no timer behind", async () => {
    const failure = new Error("offline");
    await expect(arrivesWithin(Promise.reject(failure), 1000)).rejects.toBe(
      failure,
    );
    expect(vi.getTimerCount()).toBe(0);
  });

  it("rejects a wait that does not end, and not before its time", async () => {
    const settled = vi.fn();
    arrivesWithin(new Promise(() => undefined), 1000).catch(settled);
    await vi.advanceTimersByTimeAsync(999);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toHaveBeenCalledWith(
      expect.objectContaining({ message: "nothing arrived within 1 s" }),
    );
  });
});
