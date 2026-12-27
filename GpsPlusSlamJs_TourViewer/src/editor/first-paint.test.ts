// @vitest-environment jsdom
/**
 * Why these tests matter: the editor is dark, and its 3D view's code takes
 * seconds to come. Whatever the page itself paints until then is what a
 * creator sees first: a light page, or a light bar over it, reads as a
 * flash of another page, and a panel shown before the docking has placed
 * it stands across the whole view. These run the page's own markup under
 * its own stylesheets, with none of its scripts.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it } from "vitest";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const page = new DOMParser().parseFromString(
  readFileSync(resolve(packageRoot, "edit.html"), "utf8"),
  "text/html",
);
/** The stylesheets the page links in its head: there before it paints. */
const sheets = [
  ...page.head.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'),
].map((link) => link.getAttribute("href") ?? "");

/** The stylesheet at `path`, with those it imports in their place, as the
 *  build joins them (jsdom leaves an `@import` out). */
function cssOf(path: string): string {
  return readFileSync(path, "utf8").replace(
    /@import "(\.[^"]+)";/g,
    (_, imported: string) => cssOf(resolve(dirname(path), imported)),
  );
}

const byId = (id: string): HTMLElement => {
  const found = document.getElementById(id);
  if (found === null) throw new Error(`no #${id}`);
  return found;
};

/** `element`'s computed `property`, its variables looked up (jsdom
 *  leaves a `var()` as written). */
function painted(element: Element, property: string): string {
  const style = getComputedStyle(element);
  let value = style.getPropertyValue(property).trim();
  for (let i = 0; i < 5; i += 1) {
    const name = /^var\((--[\w-]+)\)$/.exec(value)?.[1];
    if (name === undefined) break;
    value = style.getPropertyValue(name).trim();
  }
  return value;
}

/** A colour's lightness, 0 (black) to 255 (white). */
function lightness(colour: string): number {
  const hex = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(colour);
  const channels =
    hex === null
      ? (/^rgba?\(([^)]*)\)$/.exec(colour)?.[1] ?? "")
          .split(/[\s,/]+/)
          .map(Number)
      : hex.slice(1).map((c) => Number.parseInt(c, 16));
  const [r, g, b, alpha] = channels;
  if (alpha === 0) throw new Error("nothing painted: a clear colour");
  if (r === undefined || g === undefined || b === undefined) {
    throw new Error(`not a colour: "${colour}"`);
  }
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Below it a ground is dark, above `LIGHT` its words are light. */
const DARK = 50;
const LIGHT = 130;

beforeEach(() => {
  document.head.replaceChildren(
    ...sheets.map((href) => {
      const style = document.createElement("style");
      style.textContent = cssOf(resolve(packageRoot, `.${href}`));
      return style;
    }),
  );
  document.body.replaceChildren(
    ...[...page.body.childNodes].map((n) => document.importNode(n, true)),
  );
  delete document.body.dataset["view"];
  delete document.body.dataset["start"];
});

describe("the editor's first paint", () => {
  // Why: until the 3D view opens there is nothing over the page's own
  // ground, so its colour fills the window.
  it("has a dark ground, before its stylesheets arrive too", () => {
    const ground = painted(document.body, "background-color");
    expect(lightness(ground), ground).toBeLessThan(DARK);
    // The browser's own canvas, painted until a stylesheet is there.
    expect(
      page.head.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')
        ?.content,
    ).toBe("dark");
  });

  // Why: the top bar shows as soon as a tour opens, seconds before the
  // view: a light one over the dark page is a flash of its own.
  it("has a dark top bar with light words while the 3D view loads", () => {
    const bar = painted(byId("topbar"), "--panel");
    expect(lightness(bar), bar).toBeLessThan(DARK);
    for (const id of ["topbar", "file-menu-btn"]) {
      const words = painted(byId(id), "color");
      expect(lightness(words), `#${id}: ${words}`).toBeGreaterThan(LIGHT);
    }
  });

  // Why: the panels are in the page before there is a layout to stand in.
  // Shown then, Assets fills the view; it waits for the docking, also
  // once the view itself shows.
  it("keeps the panels out of sight until the docking has placed them", () => {
    const view = byId("view3d");
    const shown = () =>
      ["shell-shelf", "shell-tree"].map(
        (id) => getComputedStyle(byId(id)).display !== "none",
      );
    expect(view.hidden).toBe(true);
    expect(view.contains(byId("shell-shelf"))).toBe(true);
    view.hidden = false;
    document.body.dataset["view"] = "3d";
    expect(shown()).toEqual([false, false]);
    view.classList.add("docked");
    expect(shown()).toEqual([true, true]);
  });

  // Why: a link that opens the example must never flash the start card, and
  // a dark empty page until the editor's code comes looks broken. The
  // page's own script marks the body before the paint (start-link.test.ts);
  // this is what the mark shows.
  it("shows the loading line in place of the start card for a link that opens the example", () => {
    // The bar's own status line would say the same words a second time.
    byId("view-loading").hidden = false;
    const shown = () =>
      ["open-modal", "view-loading", "start-loading"].map(
        (id) => getComputedStyle(byId(id)).display !== "none",
      );
    expect(shown()).toEqual([true, true, false]);
    document.body.dataset["start"] = "example";
    expect(shown()).toEqual([false, false, true]);
    const words = painted(byId("start-loading"), "color");
    expect(lightness(words), words).toBeGreaterThan(LIGHT);
  });
});
