// @vitest-environment jsdom
/**
 * Why these tests matter: two pages cut with these sliders. One that sends the
 * wrong setting, or says the wrong thing of a cut, spoils a character on both.
 */
import { describe, expect, it, vi } from "vitest";

import {
  createCutControls,
  cutDone,
  cutRefused,
  CUTTING,
  NO_LINE,
} from "./cut-controls.js";
import { CUT_CHOICE_DEFAULTS, type CutChoice } from "./cut-settings.js";

function controls() {
  const box = document.createElement("div");
  const changed = vi.fn<(cut: CutChoice) => void>();
  const { show, tell } = createCutControls(box, changed);
  show(CUT_CHOICE_DEFAULTS);
  const input = (id: string) => box.querySelector<HTMLInputElement>(`#${id}`)!;
  const said = (id: string) =>
    input(id).closest("label")!.querySelector("output")!.textContent;
  const move = (id: string, value: number) => {
    input(id).value = String(value);
    input(id).dispatchEvent(new Event("input"));
  };
  return { box, changed, show, tell, input, said, move };
}

describe("the sliders of a cut", () => {
  // Why: each has to change its own setting, and the others must stay.
  it("give all settings after each move of one", () => {
    const { changed, move, said } = controls();
    const want: CutChoice = {
      ...{ whiteTol: 40, shadowOn: true, shadowFloor: 200 },
      ...{ islandMin: 100, edgeSoft: 128 },
    };
    move("rTol", 40);
    expect(changed).toHaveBeenLastCalledWith({
      ...{ ...CUT_CHOICE_DEFAULTS, whiteTol: 40 },
    });
    move("rFloor", 200);
    move("rSpeck", 100);
    move("rEdge", 128);
    expect(changed).toHaveBeenLastCalledWith(want);
    expect(["rTol", "rSpeck"].map(said)).toEqual(["40", "up to 100 dots"]);
    move("rSpeck", 0);
    expect(said("rSpeck")).toBe("off");
  });

  // Why: without a shadow to take away, how light it may be has no effect.
  it("have none for a shadow that is not looked for", () => {
    const { box, changed, input } = controls();
    input("cShadow").checked = false;
    input("cShadow").dispatchEvent(new Event("change"));
    expect(changed.mock.lastCall![0].shadowOn).toBe(false);
    expect(input("rFloor").disabled).toBe(true);
    box.querySelector<HTMLButtonElement>("#cutReset")!.click();
    expect(changed).toHaveBeenLastCalledWith(CUT_CHOICE_DEFAULTS);
    expect(input("rFloor").disabled).toBe(false);
    expect(input("cShadow").checked).toBe(true);
  });

  // Why: whoever moves a slider and sees no change has to know why.
  it("say what became of the cut", () => {
    const { box, tell } = controls();
    const line = box.querySelector("#cutStatus")!;
    tell(CUTTING);
    expect([line.className, line.textContent]).toEqual([
      ...["cut-status busy", "Cutting again..."],
    ]);
    tell(NO_LINE);
    expect(line.textContent).toBe("");
    const text = (islandMin: number, specks: number) =>
      cutDone({ ...CUT_CHOICE_DEFAULTS, islandMin }, specks).text;
    expect([text(0, 0), text(4, 0), text(4, 1), text(4, 2)]).toEqual([
      "Updated. Cleaning small specks is off.",
      "Updated. No small specks found.",
      "Updated. 1 small speck cleaned away.",
      "Updated. 2 small specks cleaned away.",
    ]);
    expect(cutRefused(new Error("Only 3 poses.")).text).toBe(
      "With these settings the picture cannot be cut: Only 3 poses. The last good cut is still shown.",
    );
  });
});
