// @vitest-environment jsdom
/**
 * Why these tests matter: how a character talks is saved into its pictures. A
 * tap that chooses the other way, or a mark at the wrong one, is seen only when
 * it talks in a tour.
 */
import { expect, it, vi } from "vitest";

import { createTalkChoice, talkWords } from "./talk-choice.js";
import type { TalkChoice } from "./maker-draft.js";

const CHECK = { jitter: true, bodyDiff: 0.123 };

it("shows both ways, marks the chosen one and gives a tap on", () => {
  const box = document.createElement("div");
  document.body.append(box);
  const chosen = vi.fn<(choice: TalkChoice) => void>();
  createTalkChoice(box, CHECK, chosen);
  // Filled anew for another cut.
  const talk = createTalkChoice(box, CHECK, chosen);
  const inputs = [...box.querySelectorAll("input")];
  expect(inputs.map(({ value }) => value)).toEqual(["drawn", "steady"]);
  for (const { value, labels } of inputs) {
    const own = talk.canvases[value as TalkChoice];
    expect(labels![0]!.contains(own)).toBe(true);
  }
  talk.show("steady");
  expect(inputs.map(({ checked }) => checked)).toEqual([false, true]);
  inputs[0]!.click();
  expect(chosen).toHaveBeenCalledExactlyOnceWith("drawn");
});

it("says how much of the body moves, or that nothing does", () => {
  expect(talkWords(CHECK)).toContain("12 in every 100 dots");
  expect(talkWords({ jitter: false, bodyDiff: 0 })).toContain("Only the mouth");
});
