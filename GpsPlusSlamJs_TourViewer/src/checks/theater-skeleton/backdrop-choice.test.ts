// @vitest-environment jsdom
/**
 * Why this test matters: a swatch shows no word. Who cannot see its colours has
 * only its label and its mark.
 */
import { expect, it, vi } from "vitest";
import { createBackdropChoice } from "./backdrop-choice";

it("each ground has a name, and the chosen one is marked", () => {
  const box = document.createElement("div");
  const chosen = vi.fn();
  const show = createBackdropChoice(box, chosen);
  const all = [...box.querySelectorAll("button")];
  expect(all.map(({ ariaLabel, title }) => ariaLabel ?? title)).toEqual([
    ...["Dark and light", "Meadow", "Autumn path"],
    ...["City stone", "Snow and sky"],
  ]);
  show("split");
  all[4]!.click();
  expect(chosen).toHaveBeenCalledWith("snow");
  const marked = () =>
    all.filter((one) => one.getAttribute("aria-pressed") === "true");
  expect(marked()).toEqual([all[0]]);
  show("snow");
  expect(marked()).toEqual([all[4]]);
});
