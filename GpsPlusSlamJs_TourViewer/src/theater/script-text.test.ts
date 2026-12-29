/**
 * Why these tests matter: people write a play in a chat or a document and
 * paste it. A line that goes to the wrong figure, or that vanishes without a
 * word, is found only when somebody stands in the room and acts.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { charactersRead } from "../test-support/counted-work";
import {
  MOST_CHARACTERS,
  MOST_LINES,
  oneLine,
  scriptIn,
  textOf,
  type ReadPart,
} from "./script-text";

const CAST = [
  { actorId: "a", name: "Ada" },
  { actorId: "k", name: "The old King" },
  { actorId: "j", name: "José" },
];

function read(text: string, cast = CAST) {
  const reading = scriptIn(text, cast);
  if (reading.kind !== "read") throw new Error(reading.tooMany);
  return reading;
}
/** The lines of the only part of `text`. */
function lines(text: string, cast = CAST) {
  const { parts } = read(text, cast);
  expect(parts.length).toBeLessThanOrEqual(1);
  return parts[0]?.lines ?? [];
}

describe("a script that is read", () => {
  it("has a line for each name, and a part for each empty line", () => {
    const { parts, unknown, before } = read(
      "Ada: Who is there?\nThe old King: Me.\n\n\nAda: Come in.\n",
    );
    expect(parts).toEqual([
      {
        lines: [
          { actorId: "a", text: "Who is there?" },
          { actorId: "k", text: "Me." },
        ],
      },
      { lines: [{ actorId: "a", text: "Come in." }] },
    ]);
    expect([unknown, before]).toEqual([[], ""]);
  });

  // Why this test matters: a note behind the name says how all of the line is
  // meant; one within the words has its place there.
  it("keeps notes where they are meant", () => {
    expect(lines("Ada (a pause): Which part (bows) of it?")).toEqual([
      { actorId: "a", note: "a pause", text: "Which part (bows) of it?" },
    ]);
    expect(lines("Ada (to him: softly (very)): Yes.")).toEqual([
      { actorId: "a", note: "to him: softly (very)", text: "Yes." },
    ]);
    expect(lines("Ada (): Yes.")).toEqual([{ actorId: "a", text: "Yes." }]);
  });

  it("goes on with the line before where no name is", () => {
    expect(lines("Ada: One\n  two\tthree\r\nfour")).toEqual([
      { actorId: "a", text: "One two three four" },
    ]);
  });

  // Why this test matters: a heading or a stage direction that stands alone
  // would be spoken by whoever had the line before it.
  it("gives what stands alone to nobody, and tells it", () => {
    const { parts, nobody, before } = read(
      "The Crown\n\nAda: One\n\nSecond scene,\nin the wood\n\nCurtain.\nAda: Three\nand on",
    );
    expect(parts.map((part) => part.lines.map((l) => l.text))).toEqual([
      ["One"],
      ["Three and on"],
    ]);
    expect(nobody).toEqual(["Second scene, in the wood", "Curtain."]);
    expect(before).toBe("The Crown");
  });

  it("takes square brackets for notes too", () => {
    expect(lines("Ada [softly]: Yes. [bows]\n[Ada goes]")).toEqual([
      { actorId: "a", note: "softly", text: "Yes. [bows] [Ada goes]" },
    ]);
    expect(lines("Ada [to him: softly (very)]: Yes.")[0]!.note).toBe(
      "to him: softly (very)",
    );
    expect(lines("Ada: Yes.\n[Ada: goes]")[0]!.text).toBe("Yes. [Ada: goes]");
  });

  // Why this test matters: a chat puts the time before each message, and
  // without its name no line of the play would be found.
  it.each([
    "[12.03.24, 10:30:15] ",
    "[12.03.2024 10:30] ",
    "[3/12/24, 10:30:15\u202FPM] ",
    "[10:30, 12.3.2024] ",
    "[2024-03-12 10:30] ",
    "[10:30] ",
    "\u200E[12.03.24, 10:30:15] ",
    "12.03.24, 10:30 - ",
    "3/12/24, 10:30 PM - ",
    "3/12/24, 10:30\u202Fp.m. - ",
    "10:32 ",
    "10:32 - ",
    "> 10:32 ",
  ])("takes %j off a line", (stamp) => {
    for (const [name, who] of [
      ["Ada", { actorId: "a" }],
      ["**Ada**", { actorId: "a" }],
      ["Zed", { actorId: null, name: "Zed" }],
    ] as const) {
      const said = "Um 10:30 Uhr.";
      expect(lines(`Ada: So.\n${stamp}${name}: ${said}`)).toEqual([
        { actorId: "a", text: "So." },
        { ...who, text: said },
      ]);
    }
  });

  it("leaves a time within the words, and tells a message without a name", () => {
    for (const time of ["10:30 Uhr", "Um 10:30 Uhr", "10:30 Uhr: sofort"]) {
      expect(lines(`Ada: ${time}`)[0]!.text).toBe(time);
      expect(lines(`Ada: So.\n${time}`)[0]!.text).toBe(`So. ${time}`);
    }
    const note = "12.03.24, 10:30 - Messages are encrypted.";
    expect(read(`Ada: So.\n${note}\nmore`)).toMatchObject({
      parts: [{ lines: [{ text: "So." }] }],
      nobody: [`${note} more`],
    });
  });

  // Why this test matters: nobody can see them, and a name with one of them is
  // not found.
  it("takes out marks that nobody sees, but not from within emoji", () => {
    expect(lines("\u200EA\u200Bd\u2060a\u202C\u200D: H\uFEFFi\u2069")).toEqual([
      { actorId: "a", text: "Hi" },
    ]);
    const cast = [{ actorId: "a", name: "\u200EAda" }];
    expect(lines("Ada: Hi", cast)[0]!.actorId).toBe("a");
    const family = "\u{1F469}\u200D\u{1F467}";
    expect(lines(`Ada: ${family}`)[0]!.text).toBe(family);
  });

  it("knows a wide colon", () => {
    expect(lines("Ada： Hi：ho\nZed (softly)： Yes")).toEqual([
      { actorId: "a", text: "Hi：ho" },
      { actorId: null, name: "Zed", note: "softly", text: "Yes" },
    ]);
  });

  // Why this test matters: the old king would otherwise never say a line.
  it("prefers the longest name that somebody has", () => {
    const cast = [
      { actorId: "k", name: "King" },
      { actorId: "o", name: "King (old)" },
    ];
    expect(
      lines("King (old) (loud): A\nKing (old): B\nKing (loud): C", cast),
    ).toEqual([
      { actorId: "o", note: "loud", text: "A" },
      { actorId: "o", text: "B" },
      { actorId: "k", note: "loud", text: "C" },
    ]);
  });

  it("finds a name however it is written", () => {
    const decomposed = "JOSE\u0301";
    for (const name of [decomposed, "  josé ", "José", "jos\u00e9\t"]) {
      expect(lines(`${name}: Si.`)).toEqual([{ actorId: "j", text: "Si." }]);
    }
    expect(lines("the  OLD king : Yes.")[0]).toMatchObject({ actorId: "k" });
  });

  // Why this test matters: a chat puts all of these around a name.
  it.each([
    "**Ada:** Who?",
    "**Ada**: Who?",
    "__Ada__: Who?",
    "*Ada:* Who?",
    "- Ada: Who?",
    "• **Ada:** Who?",
    "3. Ada: Who?",
    "> Ada: Who?",
    "> > - Ada: Who?",
    '"Ada: Who?"',
    "“Ada: Who?”",
    '"Ada": Who?',
    '"1. Ada: Who?"',
    "**Ada: Who?**",
    "\tAda:\tWho?\r\n",
    "\uFEFFAda: Who?",
  ])("takes %j for a line of Ada", (text) => {
    expect(lines(text)).toEqual([{ actorId: "a", text: "Who?" }]);
  });

  // Why this test matters: a sign that is left at the end is read aloud by
  // nobody, but shown in every bubble and written back into the script.
  it.each([
    '**"Ada: Who?"**',
    '"**Ada: Who?**"',
    '"**Ada:** Who?"',
    '"**Ada**: Who?"',
    "**“Ada: Who?”**",
    "**_Ada: Who?_**",
    "**_Ada:_** Who?",
    '**"Ada (softly): Who?"**',
  ])("takes off all signs around a line: %s", (text) => {
    expect(lines(text)[0]).toMatchObject({ actorId: "a", text: "Who?" });
  });

  it("does not take the apostrophe of a name for the end of a quote", () => {
    const cast = [...CAST, { actorId: "o", name: "O'Brien" }];
    for (const text of [
      `"O'Brien: Yes"`,
      "“O’Brien: Yes”",
      "'O'Brien: Yes'",
      `'O'Brien': Yes`,
    ]) {
      expect(lines(text, [...cast, { actorId: "p", name: "O’Brien" }])).toEqual(
        [{ actorId: expect.stringMatching(/[op]/) as string, text: "Yes" }],
      );
    }
    // What is quoted within the words stays whole.
    expect(lines(`'Ada: He said "no"`)[0]!.text).toBe('He said "no"');
    expect(lines(`**Ada:** "Yes"`)[0]!.text).toBe('"Yes"');
    expect(lines(`**Ada: "Yes"**`)[0]!.text).toBe('"Yes"');
  });

  it("knows bold together with a note, and leaves bold words alone", () => {
    const expected = [{ actorId: "a", note: "softly", text: "**No** way" }];
    expect(lines("**Ada** (softly): **No** way")).toEqual(expected);
    expect(lines("**Ada (softly):** **No** way")).toEqual(expected);
    expect(lines('Ada: "Who?" he said')[0]!.text).toBe('"Who?" he said');
  });

  it("takes a line of dashes for the end of a part", () => {
    expect(
      read("Ada: One\n---\nAda: Two\n* * *\nAda: Three").parts,
    ).toHaveLength(3);
  });
});

describe("a name that nobody has", () => {
  // Why this test matters: it is a figure that is still missing, or a slip of
  // the pen. Both have to be told, and no word may be lost.
  it("is told once with its lines, and they stay", () => {
    const { parts, unknown } = read(
      "Zed: One\nAda: Two\nZED (softly): Three\nQueen Mum: Four",
    );
    expect(unknown).toEqual([
      { name: "Zed", lines: 2 },
      { name: "Queen Mum", lines: 1 },
    ]);
    expect(parts[0]!.lines[2]).toEqual({
      ...{ actorId: null, name: "ZED", note: "softly", text: "Three" },
    });
    expect(parts[0]!.lines).toHaveLength(4);
  });

  // Why this test matters: people write colons in sentences.
  it.each([
    "And then I said to him: no",
    "Supercalifragilisticexpialidocious-Supercalifragilistic: no",
    "Well, listen: no",
    "Really? Then: no",
    "at 10:30 again",
    "10:30 again",
    "https://example.org",
    ": no",
    "(to all: loudly) no",
  ])("is not found in %j", (sentence) => {
    expect(lines(`Ada: So.\n${sentence}`)).toEqual([
      { actorId: "a", text: `So. ${sentence}` },
    ]);
  });

  // Why this test matters: a figure that nobody has added yet is as likely as
  // a sentence, and whoever pastes the text has to hear of both.
  it("is told also when it is long, or more than one, or only may be one", () => {
    const { unknown, doubtful, parts } = read(
      "Ada: So.\nDie Frau des Bäckers: Guten Tag\nAda, José: Ja\nAda & José: Hm",
    );
    expect(unknown.map(({ name }) => name)).toEqual([
      ...["Die Frau des Bäckers", "Ada, José", "Ada & José"],
    ]);
    expect([doubtful, parts[0]!.lines.length]).toEqual([[], 4]);
    const more = read(
      "Ada: So.\nWell, listen: no\nAnd then I said to him: yes\nReally? Then: no",
    );
    expect(more.doubtful).toEqual([
      { name: "Well, listen", text: "no" },
      { name: "And then I said to him", text: "yes" },
    ]);
    expect(more.unknown).toEqual([]);
  });

  it("is one of at most 5 words; a known one may be anything", () => {
    expect(read("One Two Three Four Five: no").unknown).toHaveLength(1);
    expect(read("One Two Three Four Five Six: no").unknown).toEqual([]);
    const odd = "Why, who (me): the 4th of us?";
    expect(lines(`${odd}: no`, [{ actorId: "o", name: odd }])).toEqual([
      { actorId: "o", text: "no" },
    ]);
  });

  it("is not needed: what stands before the first name is told", () => {
    const { before, parts } = read("The Crown\nA play\n\nAda: Hi.");
    expect(before).toBe("The Crown A play");
    expect(parts).toHaveLength(1);
    expect(read("").parts).toEqual([]);
  });
});

describe("a script that is too long", () => {
  it("is refused with what is too much", () => {
    const rows = (n: number) => Array(n).fill("Ada: a").join("\n");
    expect(scriptIn(rows(MOST_LINES), CAST).kind).toBe("read");
    expect(scriptIn(rows(MOST_LINES + 1), CAST)).toEqual({
      ...{ kind: "refused", tooMany: "lines" },
      ...{ has: MOST_LINES + 1, most: MOST_LINES },
    });
    expect(scriptIn("a".repeat(MOST_CHARACTERS), CAST).kind).toBe("read");
    expect(scriptIn("a".repeat(MOST_CHARACTERS + 1), CAST)).toMatchObject({
      ...{ kind: "refused", tooMany: "characters" },
    });
  });
});

describe("a text at the limits", () => {
  // Why this test matters: a script is read again with every change, and one
  // that is pasted from anywhere must not freeze the page.
  const fill = (row: string, rows: number): string =>
    Array(rows)
      .fill(row.repeat((MOST_CHARACTERS - 9) / rows / row.length - 0.5))
      .join("\n");
  const half = (sign: string): string => fill(sign, 1).slice(0, 99_990);
  it.each([
    ["quotes before a name", `${fill('"', 1)}Ada: x`],
    ["quotes around a line", `${half('"')}Ada: x${half('"')}`],
    ["quotes around a name", `${half('"')}Ada${half('"')}: x`],
    ["bold around a line", `${half("*_")}Ada: x${half("_*")}`],
    ["bold around a name", `${half("*_")}Ada:${half("_*")} x`],
    ["bold before a long note", `${half("*_")}Ada (${half("n")}): x`],
    ["prose behind a line", `Ada: x\n${fill("wo ", MOST_LINES - 1)}`],
    ["prose without a name", fill("wo ", MOST_LINES)],
    ["signs in many rows", fill("*():", 200)],
    ["signs in short rows", fill("*():", MOST_LINES)],
    ["brackets", fill("(", 1)],
    ["brackets that end", fill("(a):", 100)],
    ["bullets", fill("> ", 1)],
    ["bullets in quotes", fill('"1. ', 1)],
    ["dashes", `${fill("- ", 1)}x`],
    ["stars", `${fill("*", 1)}Ada: x`],
    ["spaces", `Ada: x${fill(" ", 1)}y`],
    ["colons", fill("a:", 1)],
  ])("is gone through only a few times: %s", (_, text) => {
    // At most 49 for each character. A text that is read again with each of its
    // rows or signs has hundreds, and one whose words are cut anew for each sign around
    // them many thousands.
    const each = charactersRead(() => read(text)) / text.length;
    expect(each).toBeLessThan(60);
  });
});

describe("there and back", () => {
  it("writes what it reads", () => {
    const text = "Ada (a pause): Who?\nThe old King:\n\nZed: Me: I.";
    expect(textOf(read(text).parts, CAST)).toBe(text);
    const gone: ReadPart[] = [{ lines: [{ actorId: "x", text: "a\n b" }] }];
    expect(textOf([...gone, { lines: [] }], CAST)).toBe("x: a b");
  });

  // Why this test matters: a play whose text is only opened and closed again
  // must be the same, whatever its figures are called.
  describe("of any stored line", () => {
    const cast = [
      ...CAST,
      { actorId: "o", name: "The old King (old)" },
      { actorId: "e1", name: "" },
      { actorId: "e2", name: " \u200B" },
      { actorId: "l", name: "x".repeat(320) },
    ];
    const word = fc.constantFrom(
      ...["old", "old) (loud", "a", ":", "(", "x: (y) z", "Ada", "[b]", "\n"],
      ...["\u0085", "10:30", "Ada:", "一"],
    );
    const said = fc.array(word, { maxLength: 3 }).map((all) => all.join(" "));
    const ids = cast.map(({ actorId }) => actorId);
    const notes = ["", "old", "old) (loud", "to him: so", "[b]"];
    const long = "n".repeat(310);
    type Stored = { actorId: string; text: string; note: string };
    const again = (lines: readonly Stored[]) =>
      read(textOf([{ lines }], cast), cast).parts;
    const plain = (lines: readonly Stored[]) => [
      {
        lines: lines.map(({ actorId, text, note }) => ({
          ...{ actorId, text: oneLine(text) },
          ...(note !== "" && { note }),
        })),
      },
    ];

    it("reads what it wrote", () => {
      const line = fc.record({
        actorId: fc.constantFrom(...ids.filter((id) => id !== "l")),
        text: said,
        note: fc.constantFrom(...notes),
      });
      const lines = fc.array(line, { minLength: 1, maxLength: 3 });
      fc.assert(
        fc.property(lines, (all) => {
          expect(again(all)).toEqual(plain(all));
        }),
        { numRuns: 300 },
      );
    });

    // Long ones cost most of the time and need no chance.
    it("reads what it wrote, also long names, notes and words", () => {
      for (const actorId of ids) {
        for (const note of actorId === "l" ? [...notes, long] : [long]) {
          const all = [
            { actorId, note, text: `${long} (x: (y) z` },
            { actorId: "a", note: "", text: "Ada: old) (loud" },
          ];
          expect(again(all)).toEqual(plain(all));
        }
      }
    });
  });

  // Why this test matters: figures of an imported play may be called anything,
  // and a line must not go to one of them only because of its note.
  it("writes a note so that it makes the name of nobody else", () => {
    const all = ["King (old)", "King ( old )", "King [old]"];
    for (let n = 0; n <= all.length; n++) {
      const cast = ["King", ...all.slice(0, n)].map((name, i) => ({
        ...{ actorId: `${i}`, name },
      }));
      const parts = [{ lines: [{ actorId: "0", note: "old", text: "Hm." }] }];
      expect(read(textOf(parts, cast), cast).parts).toEqual(parts);
    }
  });

  // Why this test matters: a script is opened as text, changed in one place
  // and read again. Whatever is in the other places must not change with it.
  describe("is the same again", () => {
    const cast = [...CAST, { actorId: "o", name: "The old King (old)" }];
    const partsOf = (text: string) => read(text, cast).parts;
    const again = (text: string) => read(textOf(partsOf(text), cast), cast);
    const none = { before: "", nobody: [], doubtful: [] };

    const token = fc.oneof(
      fc.constantFrom(
        ...["Ada", "ada", "The old King", "Zed", "Queen Mum", ":", ": ", " "],
        ...["\n", "\n\n", "\r\n", "\t", "(", ")", "(softly)", "**", "*", "_"],
        ...['"', "“", "”", "- ", "> ", "1. ", "3", ".", ",", "---", "/", "yes"],
        ...["[", "]", "[12.03.24, 10:30] ", "10:32 ", "：", "\u200B", "\u200D"],
        ...["The old King (old)", " (old)"],
      ),
      fc.string({ unit: "grapheme", maxLength: 3 }),
    );

    it("for any text", () => {
      const tokens = fc.array(token, { maxLength: 30, size: "max" });
      fc.assert(
        fc.property(tokens, (all) => {
          const text = all.join("");
          expect(again(text)).toMatchObject({ parts: partsOf(text), ...none });
        }),
        { numRuns: 2000 },
      );
    });

    // Chance meets these only now and then.
    it.each([
      ["a name with a note, and bold behind it", "The old King (old)**: Yes."],
      [
        "two times before a name",
        "[12.03.24, 10:30] [12.03.24, 10:30] Ada: Yes.",
      ],
      [
        "two times before a sign and a name",
        "[12.03.24, 10:30] [12.03.24, 10:30] ,Ada： Yes.",
      ],
      ["two names that nobody has", "[12.03.24, 10:30] Mum, Dad: Yes."],
      [
        "more rows of one line",
        `**"Ada:** Yes,\r\n${"and (so: on) ".repeat(30)}\nno."`,
      ],
    ])("for %s", (_, row) => {
      const text = `${row}\nAda: No.`;
      expect(again(text)).toMatchObject({ parts: partsOf(text), ...none });
    });
  });

  // Why this test matters: no word may vanish between the page and the play.
  it("loses no word of any text", () => {
    const word = fc.constantFrom(
      "Ada:",
      "Zed:",
      "one",
      "two",
      "(x)",
      "\n",
      "\n\n",
    );
    fc.assert(
      fc.property(fc.array(word, { maxLength: 40, size: "max" }), (words) => {
        const { parts, before, nobody } = read(words.join(" "));
        const all = [before, textOf(parts, CAST), ...nobody].join(" ");
        // A note directly before a colon is none of these.
        expect(all.split(/\s+/).filter(Boolean).sort()).toEqual(
          words.filter((w) => w.trim() !== "").sort(),
        );
      }),
    );
  });
});
