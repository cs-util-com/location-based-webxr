/**
 * Why this test matters: what an app outside writes comes back as the text of
 * the play. A prompt that asks for another form, or leaves out a name, gives
 * a text in which every line has to be mended.
 */
import { expect, it } from "vitest";
import { scriptIn } from "./script-text";
import { FORM, promptFor } from "./text-prompt";

it("asks for the form that the page reads, with the names of the cast", () => {
  const prompt = promptFor(["King", "Ada"]);
  expect(prompt).toContain("King, Ada");
  expect(prompt).toContain("Name: words");
  expect(prompt.length).toBeLessThan(900);
  expect(promptFor([])).toContain("Invent");
});

it("shows an example that is read whole", () => {
  const cast = ["King", "Fox"].map((name) => ({ actorId: name, name }));
  expect(scriptIn(FORM, cast)).toMatchObject({
    ...{ kind: "read", unknown: [], before: "" },
    parts: [{ lines: [{}, { note: "a pause" }] }, { lines: [{}] }],
  });
});
