import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { renderDesignedContent } from "./render.mjs";

// Why these tests matter: the wiki may be edited by anyone, and this function
// joins its text to HTML from the repository. `designed-content.test.mjs` tries
// single attacks; here they stand in any order and next to each other, where
// markdown blocks could swallow or complete one another.

const NAMES = ["map", "chart", "photo"];
/** `$&` would be expanded by a text replacement. */
const figureHtml = (name) => `<figure data-name="${name}">$& $1</figure>`;

/**
 * One block of a post, with what it should lead to.
 *
 * @typedef {{ text: string, marker?: string, section?: true }} Block
 */

const marker = fc
  .constantFrom(...NAMES, "unknown", "constructor")
  .map((name) => ({ text: `<!-- figure: ${name} -->`, marker: name }));
const section = fc
  .constantFrom("Part", "Part 2", "part", "!?", "`map`", "[a](/b) <b>c</b>")
  .map((heading) => ({ text: `## ${heading}`, section: true }));
const other = fc
  .constantFrom(
    "Plain text.",
    "### Sub",
    "- a\n- <!-- figure: map -->",
    "> <!-- figure: map -->",
    "Text <!-- figure: map --> text.",
    "```\n<!-- figure: map -->\n## No heading\n```",
    "<!-- figure: ../map -->",
    "<!-- figure: map --><img src=x onerror=a()>",
    "<script>a()</script>",
    '<div onclick="a()">\n## No heading either\n</div>',
    "</section>",
    "[x](javascript:a()) ![y](javascript:a())",
  )
  .map((text) => ({ text }));

const blocks = fc.array(fc.oneof(marker, section, other), { maxLength: 12 });
const names = fc.uniqueArray(fc.constantFrom(...NAMES));

/** @param {Block[]} parts @param {string[]} figures @param {string[]} requires */
const render = (parts, figures, requires = []) => {
  const content = renderDesignedContent(
    { slug: "a-post", body: parts.map((part) => part.text).join("\n\n") },
    {
      figures: new Map(figures.map((name) => [name, figureHtml(name)])),
      requires,
    },
    () => {},
  );
  return content && content.intro + content.sections;
};

/** @param {Block[]} parts @param {string[]} figures in the order placed */
const expectedFigures = (parts, figures) => [
  ...new Set(
    parts.flatMap(({ marker: name }) =>
      name !== undefined && figures.includes(name) ? [name] : [],
    ),
  ),
];

describe("renderDesignedContent, for any order of blocks", () => {
  it("places each named figure once, unchanged, and no other", () => {
    fc.assert(
      fc.property(blocks, names, (parts, figures) => {
        const html = render(parts, figures) ?? "";
        const placed = [...html.matchAll(/<figure data-name="(\w+)">/g)];

        const expected = expectedFigures(parts, figures);
        expect(placed.map((match) => match[1])).toEqual(expected);
        for (const name of expected) {
          expect(html).toContain(figureHtml(name));
        }
      }),
    );
  });

  it("adds nothing but the figures to what the wiki's text gives", () => {
    fc.assert(
      fc.property(blocks, names, (parts, figures) => {
        let html = render(parts, figures) ?? "";
        for (const name of figures) {
          html = html.replace(`${figureHtml(name)}\n`, () => "");
        }

        expect(html).toBe(render(parts, []));
        expect(html).not.toMatch(/<!--|<script|<img|<div|onclick|javascript:/);
      }),
    );
  });

  it("opens and closes one section for each ## heading, with its own id", () => {
    fc.assert(
      fc.property(blocks, names, (parts, figures) => {
        const html = render(parts, figures) ?? "";
        const tags = [...html.matchAll(/<\/?section/g)].map(([tag]) => tag);
        const ids = [...html.matchAll(/<section id="([^"]*)">/g)].map(
          (match) => match[1],
        );

        const count = parts.filter((part) => part.section).length;
        expect(tags).toEqual(
          Array.from({ length: count }, () => ["<section", "</section"]).flat(),
        );
        expect(new Set(ids).size).toBe(count);
      }),
    );
  });

  it("gives up exactly when a required figure is not placed", () => {
    fc.assert(
      fc.property(blocks, names, names, (parts, figures, others) => {
        const requires = figures.filter((name) => others.includes(name));
        const placed = expectedFigures(parts, figures);

        expect(render(parts, figures, requires) === null).toBe(
          requires.some((name) => !placed.includes(name)),
        );
      }),
    );
  });
});
