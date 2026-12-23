import { describe, expect, it } from "vitest";

import { createScene, nextState, STEPS } from "./scene.js";

const king = { id: "king", name: "King", figure: "king" };
const jester = { id: "jester", name: "Jester", figure: "jester" };

describe("the steps", () => {
  // Why this test matters: a state without a way in or out traps the person.
  it("reach every state and leave every state", () => {
    const seen = new Set(["placing"]);
    for (const state of seen) {
      const steps = Object.values(STEPS[state]);
      expect(steps.length, state).toBeGreaterThan(0);
      for (const to of steps.flat()) seen.add(to);
    }
    expect([...seen].sort()).toEqual(Object.keys(STEPS).sort());
  });

  // Why this test matters: a take must never start without its countdown, and
  // a page that takes an unlisted step must fail loudly.
  it("record only after a countdown and refuse unlisted steps", () => {
    const into = Object.keys(STEPS).filter((s) => Object.values(STEPS[s]).flat().includes("recording"));
    expect(into).toEqual(["countdown"]);
    expect(() => nextState("ready", "stop")).toThrow("No step");
    expect(() => nextState("ready", "undo", "saving")).toThrow("No step");
    expect(nextState("ready", "undo", "recovering")).toBe("recovering");
  });
});

describe("the takes", () => {
  // Why this test matters: two takes of one character must not play at once,
  // and a character's own old take must not play into its new one.
  it("play one take per character, without the one being acted", () => {
    const scene = createScene([king, jester]);
    const first = scene.keep(king, {});
    const second = scene.keep(king, {});
    const other = scene.keep(jester, {});
    expect(scene.playing()).toEqual([second, other]);
    expect(scene.playing(king)).toEqual([other]);
    scene.use(first);
    expect(scene.playing(jester)).toEqual([first]);
  });

  // Why this test matters: one wrong tap on delete must lose nothing.
  it("bring a deleted take back to its place and into the scene", () => {
    const scene = createScene([king]);
    const first = scene.keep(king, {});
    const second = scene.keep(king, {});
    scene.remove(second);
    expect(scene.playing()).toEqual([first]);
    scene.undo();
    expect(scene.entries).toEqual([first, second]);
    expect(scene.playing()).toEqual([second]);
    scene.undo();
    expect(scene.entries).toHaveLength(2);
  });

  // Why this test matters: two wrong taps in a row must lose nothing either,
  // nor change which take is in the scene.
  it("bring back every deleted take, the last one first", () => {
    const scene = createScene([king, jester]);
    const all = [scene.keep(king, {}), scene.keep(king, {}), scene.keep(jester, {})];
    for (const entry of all.toReversed()) scene.remove(entry);
    expect(scene.entries).toEqual([]);
    for (const entry of all) {
      expect(scene.deleted).toBe(entry);
      scene.undo();
    }
    expect(scene.deleted).toBeNull();
    expect(scene.entries).toEqual(all);
    expect(scene.playing()).toEqual([all[1], all[2]]);
  });

  // Why this test matters: a late undo must not overrule a newer take.
  it("leave a newer take in the scene when an older delete is undone", () => {
    const scene = createScene([king]);
    const first = scene.keep(king, {});
    scene.remove(first);
    expect(scene.playing()).toEqual([]);
    const second = scene.keep(king, {});
    expect(second.n).toBe(2);
    scene.undo();
    expect(scene.entries).toEqual([first, second]);
    expect(scene.playing()).toEqual([second]);
  });
});
