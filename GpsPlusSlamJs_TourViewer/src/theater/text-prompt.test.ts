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
  expect(promptFor([])).toContain("who takes part");
});

// Why this test matters: a prompt that ends in a gap to fill in is sent off
// with the gap, and the app then invents a play nobody asked for.
it("lets the app ask first and give the text only at the end", () => {
  for (const prompt of [promptFor([]), promptFor(["King"])]) {
    const at = (words: string) => prompt.indexOf(words);
    expect(at("asking me what the play is about")).toBeGreaterThan(0);
    expect(at("until we are both happy")).toBeGreaterThan(
      at("asking me what the play is about"),
    );
    expect(at("one code block")).toBeGreaterThan(at("until we are both happy"));
    expect(prompt).toMatch(/first question\.$/);
  }
});

it("shows an example that is read whole", () => {
  const cast = ["King", "Fox"].map((name) => ({ actorId: name, name }));
  const whole = scriptIn(FORM, cast);
  expect(whole).toMatchObject({
    ...{ kind: "read", unknown: [], before: "" },
    parts: [{ lines: [{}, { note: "a pause" }] }, { lines: [{}] }],
  });
  // Some apps copy the marks of the code block along with the text.
  for (const mark of ["```", "```text"])
    expect(scriptIn(`${mark}\n${FORM}\n\`\`\``, cast)).toEqual(whole);
});
