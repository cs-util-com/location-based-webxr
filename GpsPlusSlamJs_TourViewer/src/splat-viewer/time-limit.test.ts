/**
 * Why these tests matter: the renderer of the splats hangs without a message
 * where a page's policy refuses its workers. This limit is all that stands
 * between that and a person who waits for ever; one that also counts while
 * the page is hidden would call a phone in a pocket broken.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { within } from "./time-limit.js";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const never = new Promise<string>(() => {});

it("hands on what the work gives, and leaves no timer behind", async () => {
  expect(await within(Promise.resolve("a"), 1000, () => false)).toBe("a");
  await expect(
    within(Promise.reject(new Error("no")), 1000, () => false),
  ).rejects.toThrow("no");
  expect(vi.getTimerCount()).toBe(0);
});

it("gives up on work that never ends", async () => {
  const late = within(never, 3000, () => false);
  const said = vi.fn();
  void late.then(said);
  await vi.advanceTimersByTimeAsync(2500);
  expect(said).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(500);
  expect(await late).toBe("late");
  expect(vi.getTimerCount()).toBe(0);
});

it("does not count while the page is hidden", async () => {
  let hidden = true;
  const said = vi.fn();
  void within(never, 1000, () => hidden).then(said);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(said).not.toHaveBeenCalled();
  hidden = false;
  await vi.advanceTimersByTimeAsync(1000);
  expect(said).toHaveBeenCalledWith("late");
});

// One signal serves every load of a page, for as long as the page is open.
it("leaves nothing on the signal once the work is done", async () => {
  const { signal } = new AbortController();
  const added = vi.spyOn(signal, "addEventListener");
  const removed = vi.spyOn(signal, "removeEventListener");
  await within(Promise.resolve("a"), 1000, () => false, signal);
  await vi.advanceTimersByTimeAsync(0);
  expect(added).toHaveBeenCalledTimes(1);
  expect(removed).toHaveBeenCalledWith("abort", added.mock.calls[0]?.[1]);
});
