import { describe, expect, it } from "vitest";

import { PROMPT_EMPTY, promptText } from "./maker-prompt.js";

describe("maker-prompt", () => {
  // Why: the author's words go into the prompt as written; with none, the
  // placeholder says what to write, so a copied empty prompt still works.
  it("puts the description into the prompt, or the placeholder", () => {
    expect(promptText("  a fox  ")).toContain("Character: a fox\n");
    expect(promptText(" ")).toContain(PROMPT_EMPTY);
  });

  // Why: the cut needs two rows of four poses on transparency or flat white,
  // in this order; the prompt is what asks the image AI for that.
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
    expect(p).toContain("one flat, pure white background");
    expect(p).toContain("Transparent background");
  });
});
