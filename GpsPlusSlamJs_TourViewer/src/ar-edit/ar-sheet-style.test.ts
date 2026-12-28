// @vitest-environment jsdom
/**
 * The AR sheet's styles: the desktop inspector's rules held inside the
 * sheet, and the rules of its own.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { addSheetStyles, sheetStyles } from "./ar-sheet-style.js";

/** A stylesheet of the package, off the disk: Vitest hands the imports of
 *  `.css` files out empty. */
function css(name: string): string {
  return readFileSync(
    fileURLToPath(new URL(name, import.meta.url)),
    "utf8",
  ).replace(/\/\*[\s\S]*?\*\//g, "");
}
const SHARED = [
  "../editor/editor-shell/inspector.css",
  "../editor/long-text/long-text-editor.css",
];
const OWN = `${css("./ar-sheet.css")}\n${css("./ar-add-list.css")}`;

/** The selectors of `text`, one per rule. */
function selectors(text: string): string[] {
  return [...text.matchAll(/([^{};]+)\{/g)].map((m) => (m[1] ?? "").trim());
}

/** What stands inside `text`'s first pair of braces, and after it. */
function block(text: string): { inside: string; after: string } {
  const start = text.indexOf("{");
  let depth = 0;
  for (let i = start; i < text.length; i += 1) {
    if (text[i] === "{") depth += 1;
    if (text[i] === "}") depth -= 1;
    if (depth === 0) {
      return { inside: text.slice(start + 1, i), after: text.slice(i + 1) };
    }
  }
  throw new Error("The braces do not close.");
}

describe("the AR sheet's styles", () => {
  it("hold every shared rule inside the sheet", () => {
    // Why this test matters: the inspector's rules name short, common
    // classes (`.chip`, `.note`, `.num`). Outside the sheet they would
    // restyle the creator's page the moment "Edit" is first pressed.
    const shared = SHARED.map(css).join("\n");
    const all = sheetStyles(shared, OWN);
    expect(all.startsWith("@scope (.ar-sheet) {")).toBe(true);
    const { inside, after } = block(all);
    expect(selectors(inside)).toHaveLength(selectors(shared).length);
    expect(after.trim()).toBe(OWN.trim());
  });

  it("set the shared colours on the sheet, not on the page", () => {
    // Why this test matters: `:root` matches nothing inside a scope, and
    // every colour of the inspector would be missing.
    const all = sheetStyles(SHARED.map(css).join("\n"), OWN);
    expect(all).not.toContain(":root");
    expect(all).toMatch(/:scope\s*\{\s*--s-bg0:/);
  });

  it("name the sheet in every rule of their own", () => {
    // Why this test matters: these stand outside the scope, on a page with
    // classes of the same names.
    const loose = selectors(OWN).filter((s) => !s.includes(".ar-sheet"));
    expect(loose).toEqual([
      "@container ar-sheet (height < 270px)",
      "@container ar-sheet (height < 170px)",
      "@media (width < 640px) and (height < 760px)",
      "@media (height < 500px) and (width >= 640px)",
    ]);
  });

  it("are put into the page once", () => {
    // Why this test matters: a second sheet (a retry, a test) must not
    // stack the same rules again.
    addSheetStyles(document);
    addSheetStyles(document);
    expect(document.head.querySelectorAll("style")).toHaveLength(1);
  });
});
