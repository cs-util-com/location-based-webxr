import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const classesOf = (file) => {
  const css = readFileSync(new URL(file, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  return new Set(css.match(/\.[a-z][\w-]*/g));
};

describe("the class names of the pages", () => {
  it.each(["scenes.css", "../theater-scenes-a-cards/style.css", "../theater-scenes-b-one/style.css"])(
    "%s takes none of design.css but its buttons",
    (file) => {
      // Why this test matters: design.css gives `.sheet` a display, which
      // showed a closed dialog at the end of the page.
      const taken = classesOf("design.css");
      expect([...classesOf(file)].filter((name) => taken.has(name) && !name.startsWith(".btn"))).toEqual([]);
    },
  );
});

describe("the note of the switch", () => {
  it("lets a tap through to the page below it", () => {
    // Why this test matters: the note lay over Cancel while a file was opened.
    const css = readFileSync(new URL("scenes.css", import.meta.url), "utf8");
    expect(css.match(/\.panel p \{[^}]*\}/)[0]).toContain("pointer-events: none");
  });
});
