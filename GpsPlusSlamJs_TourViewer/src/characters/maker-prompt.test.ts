// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import {
  PROMPT_EMPTY,
  promptHtml,
  promptText,
  selectAllOf,
} from "./maker-prompt.js";

describe("maker-prompt", () => {
  // Why: the author's words go into the prompt as written; with none, the
  // placeholder says what to write, so a copied empty prompt still works.
  it("puts the description into the prompt, or the placeholder", () => {
    expect(promptText("  a fox  ")).toContain("Character: a fox\n");
    expect(promptText(" ")).toContain(PROMPT_EMPTY);
  });

  // Why: the cut needs four rows of four poses in this order; the prompt is what asks the image AI for that.
  it("asks for the 16 poses the cut expects, in their order", () => {
    const p = promptText("x");
    let before = 0;
    for (const pose of [
      "1. IDLE",
      "2. TALKING A",
      "3. TALKING B",
      "4. POINTING",
      "5. BACK",
      "6. STEP",
      "7. RAISED",
      "8. HURT",
      "9. STRIKE",
      "10. CAST",
      "11. GUARD",
      "12. KNEELING",
      "13. SITTING",
      "14. DEFEATED A",
      "15. DEFEATED B",
      "16. DEFEATED C",
    ]) {
      expect(p.indexOf(pose)).toBeGreaterThan(before);
      before = p.indexOf(pose);
    }
    expect(p).toContain("four rows of four");
  });

  // Why: an image AI follows one of two sentences that contradict each other,
  // and nobody knows which. Who lies on the line of who sits is not in the
  // middle of the height, who is curled up is not as long as they stand, and
  // who sits or lies holds nothing.
  it("does not contradict itself about where and how large the drawings are", () => {
    const p = promptText("x");
    expect(p).not.toContain("in the middle of its own equal cell");
    expect(p).toContain("centred from left to right in its own equal cell");
    expect(p).toContain("one invisible line, a little above the lower edge");
    expect(p).toContain("a body that lies stretched out is as LONG as");
    expect(p).toContain("In drawings 1 to 12 the held item is always in the");
  });

  // Why: the picture of a figure is one piece that is bent. A bag that touches
  // the arm is pulled along with it, so the arm could hardly be raised.
  it("asks for a gap between each arm and the body", () => {
    const p = promptText("x");
    expect(p).toContain("both arms held well out to the sides");
    expect(p).toContain("separates each arm from the body");
    expect(p).toMatch(/held item touches or covers the body, the belt, a bag/);
    expect(p).not.toContain("arms slightly away");
  });

  // Why: in a step an arm goes past the body, so a rule for all drawings
  // would contradict the pose that is asked for.
  it("asks for free arms only in the drawings that are bent", () => {
    expect(promptText("x")).toContain(
      "Free arms, in drawings 1 to 5 and 9 to 11 -",
    );
  });

  // Why: strike, cast and guard are moved by the skeleton of drawing 1. Drawn
  // in another stance they do not fit it, and nothing can move them.
  it("asks for strike, cast and guard in the stance of drawing 1", () => {
    const p = promptText("x");
    for (const pose of ["9. STRIKE", "10. CAST", "11. GUARD"])
      expect(p).toContain(`${pose} - exactly like drawing 1, same stance`);
    expect(p).toContain("do NOT draw a lunge");
  });

  // Why: legs without a gap are one piece and cannot step, a shield before the
  // arm hides where the arm is, and hair on an arm is pulled along by it.
  it("asks for free legs, a shield at the side and hair off the arms", () => {
    const p = promptText("x");
    expect(p).toMatch(/background shows between the legs/);
    expect(p).toMatch(/shield is held out to the side/);
    expect(p).toMatch(/Long hair,.* touch no arm/);
  });

  // Why: an outline that the image AI paints into the picture cannot be taken
  // out again, and hair in front of a camera picture shows it at once.
  it("asks for transparency and for no outline", () => {
    const p = promptText("x");
    expect(p).toContain("transparent background");
    expect(p).toContain("natural partial transparency");
    expect(p).toContain("No outline around the figure");
    expect(p).not.toMatch(/dark outline|white background/);
  });

  // Why: where a browser does not copy, what is seen and selected is what goes
  // into the image AI; words like "a <b> cat" must neither vanish nor run.
  it("shows the same words as it copies, and selects them all", () => {
    const shown = document.createElement("pre");
    document.body.append(shown);
    for (const words of ["a <b>fox</b> & hen ", ""]) {
      shown.innerHTML = promptHtml(words);
      expect(shown.textContent).toBe(promptText(words));
    }
    expect(shown.querySelector("mark.empty")).not.toBeNull();
    selectAllOf(shown);
    expect(String(getSelection())).toBe(promptText(""));
  });
});
