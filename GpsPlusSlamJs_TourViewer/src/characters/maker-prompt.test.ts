import { describe, expect, it } from "vitest";

import { PROMPT_EMPTY, promptText } from "./maker-prompt.js";

describe("maker-prompt", () => {
  // Why: the author's words go into the prompt as written; with none, the
  // placeholder says what to write, so a copied empty prompt still works.
  it("puts the description into the prompt, or the placeholder", () => {
    expect(promptText("  a fox  ")).toContain("Character: a fox\n");
    expect(promptText(" ")).toContain(PROMPT_EMPTY);
  });

  // Why: the cut needs two rows of four poses in this order; the prompt is what asks the image AI for that.
  it("asks for the eight poses the cut expects, in their order", () => {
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
    ]) {
      expect(p.indexOf(pose)).toBeGreaterThan(before);
      before = p.indexOf(pose);
    }
    expect(p).toContain("two rows of four");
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

  // Why: an outline that the image AI paints into the picture cannot be taken
  // out again, and hair in front of a camera picture shows it at once.
  it("asks for transparency and for no outline", () => {
    const p = promptText("x");
    expect(p).toContain("transparent background");
    expect(p).toContain("natural partial transparency");
    expect(p).toContain("No outline around the figure");
    expect(p).not.toMatch(/dark outline|white background/);
  });
});
