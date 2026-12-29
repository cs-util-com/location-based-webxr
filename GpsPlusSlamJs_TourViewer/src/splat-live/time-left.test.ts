import { describe, expect, it } from "vitest";

import { nextTimeLeft, NO_TIME, type TimeLeft } from "./time-left.js";

/** Reads once a second for `seconds`, `perS` of the work done in each. */
function after(
  seconds: number,
  perS: (s: number) => number,
  from: TimeLeft = NO_TIME,
) {
  let left = from;
  let done = 0;
  const shown: (number | null)[] = [];
  for (let s = 0; s <= seconds; s++) {
    left = nextTimeLeft(left, { ms: s * 1000, done });
    shown.push(left.minutes);
    done += perS(s);
  }
  return { left, shown };
}

describe("the time left", () => {
  // Why this test matters: a number out of the first steps, which also build
  // programs, would be far too long and frighten people away.
  it("says nothing before there is something to measure", () => {
    const { shown } = after(12, () => 1 / 600);
    expect(shown.slice(0, 10)).toEqual(Array(10).fill(null));
    expect(shown[10]).toBe(10);
    expect(after(60, () => 0).left.minutes).toBeNull();
  });

  // Why this test matters: a measured speed is never quite even. A number that
  // goes up and down at every reading is one nobody believes.
  it("does not jump up and down where the speed is uneven", () => {
    const { shown } = after(
      1000,
      (s) => (1 / 1200) * (1 + 0.4 * Math.sin(s) * Math.cos(s / 9)),
    );
    const changes = shown
      .slice(11)
      .map((m, i) => (m ?? 0) - (shown[i + 10] ?? 0))
      .filter((d) => d !== 0);
    expect(changes.every((d) => d === -1)).toBe(true);
  });

  // Why this test matters: larger photos later in the run make each step
  // slower. The number has to follow what is true, not what it once said.
  it("follows a speed that has really changed", () => {
    const { shown } = after(400, (s) => (s < 200 ? 1 / 1200 : 1 / 2400));
    expect(shown[199]).toBe(17);
    // 1/6 + 1/12 of it is done: 3/4 at the slower speed take 30 minutes.
    const [low, high] = [30, 33];
    expect(shown[400]).toBeGreaterThanOrEqual(low);
    expect(shown[400]).toBeLessThanOrEqual(high);
  });
});
