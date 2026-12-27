// @vitest-environment jsdom
/**
 * Why these tests matter: a public link opens the example in the editor
 * with no click. What the address asks for is read twice, by the page's own
 * script before its first paint and by the editor's code seconds later. If
 * the two disagree, a visitor sees the start card flash, or a loading line
 * nothing ends; if either is too eager, the plain editor changes for
 * everyone.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { EXAMPLE_FETCHING, readStartLink } from "./start-link.js";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const html = readFileSync(resolve(packageRoot, "edit.html"), "utf8");

const CASES: readonly (readonly [string, string, "example" | null])[] = [
  ["the known value", "?start=example", "example"],
  ["no search at all", "", null],
  ["an empty search", "?", null],
  ["an empty value", "?start=", null],
  ["the name alone", "?start", null],
  ["an unknown value", "?start=new", null],
  ["another spelling of the value", "?start=Example", null],
  ["another spelling of the name", "?Start=example", null],
  ["a name that only ends in it", "?restart=example", null],
  [
    "a repeated parameter, the known value first",
    "?start=example&start=new",
    "example",
  ],
  [
    "a repeated parameter, the known value last",
    "?start=new&start=example",
    null,
  ],
  ["the globe's knobs before it", "?globe=1&dust=0&start=example", "example"],
  [
    "the globe's knobs after it",
    "?start=example&quality=low&startKm=8000",
    "example",
  ],
  ["only the globe's knobs", "?globe=1&startKm=8000", null],
];

describe("readStartLink", () => {
  it.each(CASES)("reads %s (%s)", (_, search, expected) => {
    expect(readStartLink(search)).toBe(expected);
  });
});

describe("the page's own script, before its first paint", () => {
  afterEach(() => {
    history.replaceState(null, "", "/");
    delete document.body.dataset["start"];
  });

  // Why: only a classic script that is the body's first child runs before
  // anything of the page can be painted.
  const script =
    /<body>\s*<script id="start-link-paint">([\s\S]*?)<\/script>/.exec(
      html,
    )?.[1];

  it.each(CASES)("reads %s as the editor does (%s)", (_, search, expected) => {
    expect(script).toBeDefined();
    history.replaceState(null, "", `/edit${search}`);
    const run = document.createElement("script");
    run.textContent = script ?? "";
    document.head.append(run);
    run.remove();
    expect(document.body.dataset["start"] ?? null).toBe(expected);
  });

  // Why: the first words are the page's own, the next ones the editor's:
  // a difference reads as a jump.
  it("starts with the words of the fetch", () => {
    const page = new DOMParser().parseFromString(html, "text/html");
    expect(page.getElementById("start-loading")?.textContent.trim()).toBe(
      EXAMPLE_FETCHING,
    );
  });
});
