/**
 * Why these tests matter: a person finds a scene again by these words alone,
 * and a file that is refused is somebody's evening. The words have to say
 * which scene it is, which of two is the copy, and what to do next.
 */
import { describe, expect, it } from "vitest";
import {
  dayAndTime,
  importedWords,
  lastCopyWords,
  originWords,
  refusalWords,
  titleOf,
  type NamedScene,
} from "./scene-words";

const at = (...parts: [number, number, number, number, number]): number =>
  new Date(...parts).getTime();
const NOW = at(2026, 11, 25, 20, 30);

const scene = (
  sceneId: string,
  more: Partial<NamedScene> = {},
): NamedScene => ({
  sceneId,
  name: null,
  importedFrom: null,
  madeAtMs: at(2026, 11, 25, 18, 10),
  importedAtMs: null,
  ...more,
});

describe("a day and a time", () => {
  it.each([
    [at(2026, 11, 25, 18, 10), "Today, 18:10"],
    [at(2026, 11, 25, 0, 0), "Today, 00:00"],
    [at(2026, 11, 24, 23, 59), "Yesterday, 23:59"],
    [at(2026, 11, 22, 19, 20), "Tuesday, 19:20"],
    [at(2026, 11, 19, 9, 5), "Saturday, 09:05"],
    [at(2026, 11, 18, 15, 30), "18 December, 15:30"],
    [at(2025, 11, 30, 15, 30), "30 December 2025, 15:30"],
    // A clock that was set back.
    [at(2026, 11, 26, 8, 0), "26 December, 08:00"],
  ])("%s is said as people say it: %s", (then, words) => {
    expect(dayAndTime(then, NOW)).toBe(words);
  });
});

describe("what a scene is called", () => {
  it("is its name, or its day and time, and a new one is called so", () => {
    const own = scene("a", { name: "The nut" });
    expect(titleOf([own], own, NOW)).toBe("The nut");
    expect(titleOf([scene("a")], scene("a"), NOW)).toBe("Today, 18:10");
    const empty = scene("a", { isNew: true });
    expect(titleOf([empty], empty, NOW)).toBe("New scene");
    const named = scene("a", { name: "The nut", isNew: true });
    expect(titleOf([named], named, NOW)).toBe("The nut");
  });

  // Why this test matters: two tiles with the same name and the same figures
  // are one scene to anybody, and one of them gets deleted.
  it("tells a copy from the one that was here first, which stays unmarked", () => {
    const first = scene("a");
    const second = scene("c", {
      importedFrom: "a",
      importedAtMs: at(2026, 11, 25, 20, 30),
    });
    const third = scene("d", { ...second, sceneId: "d" });
    const other = scene("b");
    const all = [third, other, first, second];
    const titles = all.map((one) => titleOf(all, one, NOW));
    expect(titles).toEqual([
      "Today, 18:10 (3)",
      "Today, 18:10",
      "Today, 18:10",
      "Today, 18:10 (2)",
    ]);
    expect(all.map((one) => originWords(all, one, NOW))).toEqual([
      "Third copy, opened today, 20:30",
      "",
      "",
      "Second copy, opened today, 20:30",
    ]);
    expect(originWords(all, second, NOW, true)).toBe("Second copy");
    // One with another name needs no number, and is a copy all the same.
    const named = { ...second, name: "Mine" };
    expect(titleOf([first, named], named, NOW)).toBe("Mine");
    expect(originWords([first, named], named, NOW, true)).toBe("Second copy");
  });

  it("is from a file, not a copy, when the first one is somewhere else", () => {
    const sent = scene("c", {
      importedFrom: "elsewhere",
      importedAtMs: at(2026, 11, 24, 9, 0),
    });
    expect(originWords([scene("a"), sent], sent, NOW)).toBe(
      "From a file, opened yesterday, 09:00",
    );
    expect(originWords([sent], sent, NOW, true)).toBe("From a file");
    const fourth = [..."defg"].map((id) => scene(id, { ...sent, sceneId: id }));
    expect(originWords(fourth, fourth[3]!, NOW, true)).toBe("Copy number 4");
  });
});

describe("the last copy", () => {
  it("is told with its time, and that it is not the scene of now any more", () => {
    const copy = { atMs: at(2026, 11, 25, 20, 1), of: "" };
    expect(lastCopyWords(null, false, NOW)).toBe("No copy saved yet");
    expect(lastCopyWords(copy, true, NOW)).toBe("Last copy: today, 20:01");
    expect(lastCopyWords(copy, false, NOW)).toBe(
      "Last copy: today, 20:01. Changed since",
    );
  });
});

describe("what came of a file", () => {
  it("is a new scene beside the others, or a copy of one of them", () => {
    expect(importedWords({ n: 1, skipped: 0, isAlone: false })).toBe(
      "This is the scene from the file. It is a new one beside your others.",
    );
    expect(importedWords({ n: 1, skipped: 0, isAlone: true })).toBe(
      "This is the scene from the file.",
    );
    expect(importedWords({ n: 2, skipped: 0, isAlone: false })).toBe(
      "You had this scene already. This is a second copy.",
    );
  });

  it("says that something was left out, if anything was", () => {
    expect(importedWords({ n: 1, skipped: 1, isAlone: true })).toBe(
      "This is the scene from the file. 1 part of the file could not be used and was left out.",
    );
    expect(importedWords({ n: 3, skipped: 4, isAlone: false })).toBe(
      "You had this scene already. This is a third copy. 4 parts of the file could not be used and were left out.",
    );
  });

  // Why this test matters: "could not be opened" leaves a person with a file
  // they try again and again. Each reason has another way out.
  it("is refused for a reason of its own, with what to do", () => {
    const reasons = [
      "no scene",
      "nothing in it",
      "too large",
      "too many actors",
      "damaged",
      "newer",
      "older",
      "disk full",
      "not readable",
    ] as const;
    const said = reasons.map((because) =>
      refusalWords({ is: "refused", because }),
    );
    expect(new Set(said).size).toBe(reasons.length);
    for (const words of said) {
      expect(words).toMatch(/^[A-Z][^.]+\..*\.?$/);
      expect(words).not.toMatch(/zip|json|import|version \d|undefined/i);
    }
    expect(refusalWords({ is: "refused", because: "newer" })).toMatch(
      /later version/,
    );
  });

  it("names whose take is not whole, and what of it is missing", () => {
    const missing = {
      is: "refused",
      because: "missing",
      takeId: "a",
      actorName: "King",
    } as const;
    expect(refusalWords({ ...missing, what: "voice" })).toBe(
      "The voice of a take of the King is missing from this file. Save a new copy on the phone it came from.",
    );
    expect(refusalWords({ ...missing, what: "voice and movement" })).toMatch(
      /^The voice and movement of a take of the King are missing from/,
    );
    expect(
      refusalWords({ ...missing, actorName: "", what: "movement" }),
    ).toMatch(/^The movement of a take is missing from/);
  });
});
