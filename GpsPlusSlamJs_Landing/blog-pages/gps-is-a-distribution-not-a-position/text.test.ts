import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { SCENE_NAMES } from "./scenes";
import { partsOf, sceneAt } from "./text";

// Why these tests matter: the text is typed in the wiki, which anyone may be
// able to edit. Whatever happens to its headings and markers, every paragraph
// stays and the map is never without a scene.

const none = undefined;

describe("partsOf", () => {
  it("ends a part after each marker", () => {
    expect(partsOf([none, none, "accuracy", none, "glass"])).toEqual([
      { from: 0, to: 3, scene: "accuracy" },
      { from: 3, to: 5, scene: "glass" },
    ]);
  });

  it("keeps what follows the last marker with the last part", () => {
    expect(partsOf([none, "snap", none, "median", none, none])).toEqual([
      { from: 0, to: 2, scene: "snap" },
      { from: 2, to: 6, scene: "median" },
    ]);
  });

  it("leaves a section without a marker whole and without a scene", () => {
    expect(partsOf([none, none])).toEqual([{ from: 0, to: 2, scene: none }]);
  });
});

describe("sceneAt", () => {
  const steps = [
    { top: -900, scene: "hero" },
    { top: -100, scene: "accuracy" },
    { top: 300, scene: none },
    { top: 800, scene: "glass" },
  ] as const;

  it("takes the last step whose upper edge has reached the line", () => {
    expect(sceneAt(steps, 200)).toBe("accuracy");
    expect(sceneAt(steps, 800)).toBe("glass");
  });

  it("keeps the scene above while a section it does not know is read", () => {
    expect(sceneAt(steps, 500)).toBe("accuracy");
  });

  it("starts with the first scene when no step has reached the line", () => {
    expect(sceneAt(steps, -5000)).toBe("hero");
  });

  it("has no scene when the text has none at all", () => {
    expect(sceneAt([{ top: 0, scene: none }], 10)).toBeUndefined();
  });
});

describe("the figures", () => {
  it("name each scene but the first, which page.html has", () => {
    const folder = join(import.meta.dirname, "figures");
    const names = readdirSync(folder).map((file) => {
      const html = readFileSync(join(folder, file), "utf8");
      const scene = /data-scene="([a-z]+)"/.exec(html)?.[1];
      expect(`${scene}.html`).toBe(file);
      return scene;
    });
    const expected = SCENE_NAMES.filter((name) => name !== "hero");
    expect(names.sort()).toEqual(expected.sort());
  });
});
