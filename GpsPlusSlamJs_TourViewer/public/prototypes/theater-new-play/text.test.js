// The text of a play is what a person typed or brought from elsewhere: it is
// read, shown, changed and written again many times.
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { cleanName, cleanNote, cleanWords, LONGEST_NAME, nameKey, promptFor, readLine, readText, soundsAlike, WRONG, writeText } from "./text.js";

const line = (name, words, note = "") => ({ kind: "line", name, note, words });

describe("readText", () => {
  // Why this test matters: this is the form the page tells people to write.
  it("reads names with spaces, notes and parts, in German and English", () => {
    const text = "The Old King: Who took my crown?\nJester (a pause): Not me: I have a hat.\n\n\nKönigin Älwine (flüstert, leise): Schön ... wär’s!\n";
    expect(readText(text)).toEqual([
      line("The Old King", "Who took my crown?"),
      line("Jester", "Not me: I have a hat.", "a pause"),
      { kind: "gap" },
      line("Königin Älwine", "Schön ... wär’s!", "flüstert, leise"),
    ]);
  });

  // Why this test matters: a line that vanished is work somebody lost, and
  // each reason has its own words on the page.
  it.each([
    ["They all leave.", WRONG.noName],
    [": who am I?", WRONG.noName],
    ["King:", WRONG.noWords],
    ["King (a pause:  hm", WRONG.bracket],
    ["https://example.com/play", WRONG.notAName],
    ["10:30", WRONG.notAName],
    [`${"And then he said to all of them ".repeat(2)}: go`, WRONG.longName],
  ])("keeps %j as it is and says why", (raw, why) => {
    expect(readText(`King: a\n${raw}\nKing: b`)).toEqual([line("King", "a"), { kind: "wrong", raw, why }, line("King", "b")]);
  });

  // Why this test matters: chat apps answer with bold names, and phones from
  // different makers end a line differently.
  it("takes bold names, other line ends and a wide colon", () => {
    expect(readText("**King:** Hello\r\n**Fox** (sly): Hi\r__Owl__： Hu")).toEqual([
      line("King", "Hello"),
      line("Fox", "Hi", "sly"),
      line("Owl", "Hu"),
    ]);
  });

  it("keeps a colon inside a note", () => {
    expect(readLine("King (aside: low): yes")).toEqual(line("King", "yes", "aside: low"));
  });
});

const anyText = fc.string({ unit: fc.constantFrom(..."abÄßé :()*-_\n\r\t.,„“7", "Anna"), maxLength: 80, size: "max" });
const lineArb = fc
  .record({ name: fc.string({ unit: "grapheme" }), note: fc.string({ unit: "grapheme" }), words: fc.string({ unit: "grapheme" }) })
  .map(({ name, note, words }) => line(cleanName(`A${name}`), cleanWords(`x${words}`), cleanNote(note)));

describe("round trips", () => {
  // Why this test matters: the whole text can be opened as text and closed
  // again, and nothing may have moved or changed by that.
  it("writes what it reads, and reads the same again", () => {
    fc.assert(
      fc.property(anyText, (text) => {
        const rows = readText(text);
        expect(readText(writeText(rows))).toEqual(rows);
      }),
    );
  });

  it("gives back every line that was made on the page", () => {
    fc.assert(
      fc.property(fc.array(lineArb), (rows) => {
        expect(readText(writeText(rows))).toEqual(rows);
      }),
    );
  });

  // Why this test matters: "never lost" is the promise beside the field.
  it("loses no letter of any text", () => {
    const letters = (s) => s.normalize("NFC").replace(/[^\p{L}\p{N}]/gu, "");
    fc.assert(
      fc.property(anyText, (text) => {
        expect(letters(writeText(readText(text)))).toBe(letters(text));
      }),
    );
  });
});

describe("names and wordings", () => {
  // Why this test matters: KING and King would otherwise be two figures.
  it("knows a name in capitals and in both ways to store an umlaut", () => {
    expect(nameKey(" KÖNIG  Otto ")).toBe(nameKey("Ko\u0308nig otto"));
    expect(cleanName("x".repeat(90))).toHaveLength(LONGEST_NAME);
  });

  // Why this test matters: some signs are another one in the form in which
  // text is stored. The Greek varia becomes a backtick, which a name cannot
  // have, so the line came back from the text with another name.
  it("leaves no sign in a name that only its stored form has", () => {
    expect(cleanName("A\u1FEF")).toBe("A");
  });

  // Why this test matters: a comma that was added later is not heard, so the
  // voice still fits and nobody should be asked to speak again.
  it("tells a change that is heard from one that is not", () => {
    expect(soundsAlike("Who took it?", "who took it")).toBe(true);
    expect(soundsAlike("Who took it?", "Who took that?")).toBe(false);
  });
});

describe("promptFor", () => {
  // Why this test matters: the answer is pasted back, so the form it asks
  // for has to be one that this page reads.
  it("names the figures and shows a form that can be read", () => {
    const prompt = promptFor({ names: ["The Old King", "Fox"], about: " a lost\nhat " });
    expect(prompt).toContain("The Old King, Fox");
    expect(prompt).toContain("What it is about: a lost hat.");
    const shown = prompt.split("\n").filter((l) => l.startsWith("Name"));
    expect(shown.map((l) => readLine(l).kind)).toEqual(["line", "line"]);
    expect(promptFor({ names: [], about: "" })).toContain("Invent two or three");
  });
});
