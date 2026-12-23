import { describe, expect, it } from "vitest";

import { folds, sceneAt, stepStarts } from "./text";

// Why these tests matter: the headings are typed in the wiki, which anyone may
// be able to edit. Whatever they become, the page has to find its steps, keep
// every paragraph and never be without a scene.

describe("stepStarts", () => {
  it("cuts a section at every h3 but the first, which belongs to its h2", () => {
    expect(stepStarts(["H2", "H3", "P", "H3", "P", "H4", "H3"])).toEqual([
      3, 6,
    ]);
    expect(stepStarts(["H2", "P", "H3", "P"])).toEqual([]);
    expect(stepStarts([])).toEqual([]);
  });
});

describe("folds", () => {
  it("folds an h4 with everything up to the next heading", () => {
    expect(folds(["H2", "P", "H4", "P", "IMG", "H4", "P"])).toEqual([
      [2, 5],
      [5, 7],
    ]);
    expect(folds(["H4", "P", "H3", "P"])).toEqual([[0, 2]]);
  });

  it("does not take a deeper heading for the end", () => {
    expect(folds(["H4", "P", "H5", "P"])).toEqual([[0, 4]]);
  });
});

describe("sceneAt", () => {
  const steps = [
    { top: -900, scene: "start" },
    { top: -100, scene: "slip" },
    { top: 300, scene: undefined },
    { top: 800, scene: "fit" },
  ] as const;

  it("takes the last step whose upper edge is above the reading line", () => {
    expect(sceneAt(steps, 200)).toBe("slip");
    expect(sceneAt(steps, 801)).toBe("fit");
  });

  it("keeps the scene above while a section it does not know is read", () => {
    expect(sceneAt(steps, 500)).toBe("slip");
  });

  it("starts with the first scene when no step has reached the line", () => {
    expect(sceneAt(steps, -5000)).toBe("start");
  });

  it("has no scene when the text has no known section at all", () => {
    expect(sceneAt([{ top: 0, scene: undefined }], 10)).toBeUndefined();
  });
});
