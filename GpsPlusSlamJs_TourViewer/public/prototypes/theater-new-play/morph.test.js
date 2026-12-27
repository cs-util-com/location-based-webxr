// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";

import { morph } from "./morph.js";

let root;
beforeEach(() => {
  root = document.createElement("div");
  document.body.replaceChildren(root);
});

describe("morph and fields", () => {
  // Why this test matters: somebody writes a line, sees that the wrong figure
  // is chosen and taps the right one. The page is drawn anew by that tap.
  it.each(["<input id='say' data-own>", "<textarea id='say' data-own></textarea>"])("keeps what was typed into %s", (field) => {
    morph(root, `<p>King</p>${field}`);
    root.querySelector("#say").value = "Who is there?";
    morph(root, `<p>Jester</p>${field}`);
    expect(root.textContent).toContain("Jester");
    expect(root.querySelector("#say").value).toBe("Who is there?");
  });

  it("does not carry it over into another field", () => {
    morph(root, "<input id='name' value='King'>");
    root.querySelector("input").value = "Kin";
    morph(root, "<input id='say' data-own>");
    expect(root.querySelector("input").value).toBe("");
  });

  it("shows what the play holds in every other field", () => {
    morph(root, "<input id='name' value='King'>");
    root.querySelector("input").value = "Kin";
    morph(root, "<input id='name' value='Queen'>");
    expect(root.querySelector("input").value).toBe("Queen");
  });
});
