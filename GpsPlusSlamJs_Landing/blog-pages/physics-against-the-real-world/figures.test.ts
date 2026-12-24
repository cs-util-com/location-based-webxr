import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Why these tests matter: a scene finds its place in the page by an id that is
// written in an HTML file. One that is renamed on one side only would silently
// show a still for ever.

const read = (name: string): string =>
  readFileSync(join(import.meta.dirname, name), "utf8");
const fragments = readdirSync(join(import.meta.dirname, "figures")).map(
  (name) => read(join("figures", name)),
);
const html = [read("page.html"), ...fragments].join("\n");

describe("the page's figures", () => {
  it("have a place for every scene the script builds", () => {
    const ids = [...read("rooms.ts").matchAll(/make\(\s*"(\w+)"/g)];
    expect(ids.map(([, id]) => id).sort()).toEqual([
      "desk",
      "duel",
      "lost",
      "scan",
      "size",
      "walk",
    ]);
    for (const [, id] of ids) {
      expect(html).toContain(`id="${id}"`);
    }
  });

  it("describe every still picture for readers who see none", () => {
    const stills = [...html.matchAll(/<img[^>]*>/g)].map(([tag]) => tag);
    expect(stills).toHaveLength(5);
    for (const tag of stills) {
      expect(tag).toMatch(/alt="[^"]{40,}"/);
    }
  });
});
