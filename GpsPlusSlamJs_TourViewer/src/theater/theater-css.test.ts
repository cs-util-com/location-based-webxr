/**
 * Why these tests matter: a tour editor and a game use the same page, each in
 * its own colours. A colour that is written anywhere but in the one block
 * stays when a host sets all of the others, and a name that nobody sets makes
 * a mark on the stage or a lane of the strip disappear without an error.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PLAIN } from "./stage-colours";
import { LANE_COLOURS } from "./timeline-strip";

const read = (path: string): string =>
  readFileSync(new URL(path, import.meta.url), "utf8");
const css = read("./theater.css").replaceAll(/\/\*[\s\S]*?\*\//g, "");
/** The first rule, and all behind it. */
const [block = "", ...others] = css.split(/(?<=\})/);
const rest = others.join("");

/** One that is made from a variable goes along with it. */
const COLOUR =
  /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\((?!from var\()|\b(?:white|black|red|gold|gray|grey)\b(?!-)/gi;
const setHere = [...block.matchAll(/^\s*(--theater-[\w-]+):/gm)].map(
  ([, name]) => name!,
);
const usedIn = (text: string): string[] =>
  [...text.matchAll(/var\((--theater-[\w-]+)/g)].map(([, name]) => name!);
const lanes = Array.from(
  { length: LANE_COLOURS },
  (_, i) => `--theater-lane-${i + 1}`,
);
const onStage = Object.keys(PLAIN).map((name) => `--theater-${name}`);

describe("the colours of the page", () => {
  it("are written in one block only", () => {
    expect(block).toMatch(COLOUR);
    expect(rest.match(COLOUR)).toBeNull();
  });

  it("are all there, and none is there for nothing", () => {
    const more = (read("./cast.css") + read("./acting.css")).replaceAll(
      /\/\*[\s\S]*?\*\//g,
      "",
    );
    expect(more.match(COLOUR)).toBeNull();
    const all = usedIn(css + more);
    const used = new Set([...all, ...lanes, ...onStage]);
    expect([...setHere].sort()).toEqual([...used].sort());
  });

  it("can be set by a host, wherever its rule comes", () => {
    expect(block.trim()).toMatch(/^html\s*\{/);
  });

  it("come after those of the design system", () => {
    const sheets = [
      ...read("../../theater.html").matchAll(/stylesheet" href="([^"]+)"/g),
    ].map(([, href]) => href);
    expect(sheets).toEqual([
      ...["./design.css", "./src/theater/theater.css"],
      ...["./src/theater/cast.css", "./src/theater/acting.css"],
    ]);
  });
});
