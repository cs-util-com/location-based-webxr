import { describe, expect, it } from "vitest";

import { SCENES } from "./data.js";
import { copyOf, dayAndTime, originWords, titleOf } from "./words.js";

describe("the day and time of a scene", () => {
  it.each([
    ["2026-12-25T00:05", "Today, 00:05"],
    ["2026-12-24T23:59", "Yesterday, 23:59"],
    ["2026-12-19T12:00", "Saturday, 12:00"],
    ["2026-12-18T12:00", "18 December, 12:00"],
    ["2025-12-25T20:30", "25 December 2025, 20:30"],
  ])("%s is %s", (at, words) => {
    // Why this test matters: the day is all that names a scene without a
    // name, and "Friday" for last week's Friday names the wrong one.
    expect(dayAndTime(at, "2026-12-25T20:30")).toBe(words);
  });

  it("is still yesterday over a change of the clock", () => {
    // Why this test matters: that day has 25 hours in many places.
    expect(dayAndTime("2026-10-24T23:30", "2026-10-25T00:10")).toBe("Yesterday, 23:30");
  });
});

describe("which copy is which", () => {
  const [first] = SCENES;
  const copy = (more) => ({ ...first, id: "copy", from: first.id, openedAt: "2026-12-25T20:30", ...more });

  it("numbers a copy that is called like the one before it", () => {
    // Why this test matters: two scenes of one name and one day cannot be
    // told apart, and the wrong one would be deleted.
    const twin = copy({});
    expect(titleOf([first, twin], twin)).toBe("The stolen nut (2)");
    expect(titleOf([first, twin], first)).toBe("The stolen nut");
    expect(originWords([first, twin], twin)).toBe("Second copy, opened today, 20:30");
  });

  it("lets a name of its own stand as it is", () => {
    const renamed = copy({ name: "The found nut" });
    expect(titleOf([first, renamed], renamed)).toBe("The found nut");
    expect(copyOf([first, renamed], renamed)).toBe(2);
  });

  it("is no copy any more when the first one is gone", () => {
    const left = copy({});
    expect(titleOf([left], left)).toBe("The stolen nut");
    expect(originWords([left], left)).toBe("From a file, opened today, 20:30");
  });
});
