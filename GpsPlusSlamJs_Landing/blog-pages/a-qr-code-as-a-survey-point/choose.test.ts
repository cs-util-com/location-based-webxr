import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { isScene, sceneAt } from "./choose";

const steps = [
  { scene: "lost", top: 80 },
  { scene: "look", top: 700 },
  { scene: "walk", top: 1500 },
] as const;

describe("sceneAt", () => {
  // Why this test matters: the text beside the scene has to be about it.
  it("takes the last heading above the line", () => {
    expect(sceneAt(steps, 600)).toBe("lost");
    expect(sceneAt(steps, 701)).toBe("look");
    expect(sceneAt(steps, 9000)).toBe("walk");
  });

  // Why this test matters: an edited text can lose every marker, and a window
  // can be so low that not even the title is above the line.
  it("starts with the first scene, with or without markers", () => {
    expect(sceneAt([], 500)).toBe("lost");
    expect(sceneAt(steps, 10)).toBe("lost");
  });
});

describe("the markers", () => {
  // Why this test matters: a misspelled name would silently keep the scene of
  // the section before.
  it("name scenes that exist", () => {
    const folder = new URL("figures/", import.meta.url);
    const names = readdirSync(folder).map(
      (file) =>
        /data-scene="([^"]*)"/.exec(
          readFileSync(new URL(file, folder), "utf8"),
        )?.[1],
    );
    expect(names.length).toBeGreaterThan(3);
    expect(names.filter((name) => !isScene(name))).toEqual([]);
    expect(isScene("toString")).toBe(false);
    expect(isScene(undefined)).toBe(false);
  });
});
