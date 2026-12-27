/**
 * Why these tests matter: people write a play in a chat or a document and
 * paste it. A line that goes to the wrong figure, or that vanishes without a
 * word, is found only when somebody stands in the room and acts.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  MOST_CHARACTERS,
  MOST_LINES,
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
    // Also behind an empty line; the new part begins with the next name.
    const { parts } = read("Ada: One\n\ntwo\nAda: Three");
    expect(parts.map((part) => part.lines.map((l) => l.text))).toEqual([
      ["One two"],
      ["Three"],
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

  it("is one of at most 3 words; a known one may be anything", () => {
    expect(read("One Two Three: no").unknown).toHaveLength(1);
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

/** The time of the quickest of three tries: the machine may be busy. */
const quickestMs = (run: () => unknown): number =>
  Math.min(
    ...[1, 2, 3].map(() => {
      const beganMs = performance.now();
      run();
      return performance.now() - beganMs;
    }),
  );

describe("a text at the limits", () => {
  // Why this test matters: a script is read again with every change, and one
  // that is pasted from anywhere must not freeze the page.
  const fill = (row: string, rows: number): string =>
    Array(rows)
      .fill(row.repeat((MOST_CHARACTERS - 9) / rows / row.length - 0.5))
      .join("\n");
  it.each([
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
  ])("is read in no time: %s", (_, text) => {
    expect(quickestMs(() => read(text))).toBeLessThan(400);
  });
});

describe("there and back", () => {
  it("writes what it reads", () => {
    const text = "Ada (a pause): Who?\nThe old King:\n\nZed: Me: I.";
    expect(textOf(read(text).parts, CAST)).toBe(text);
    const gone: ReadPart[] = [{ lines: [{ actorId: "x", text: "a\n b" }] }];
    expect(textOf([...gone, { lines: [] }], CAST)).toBe("x: a b");
  });

  // Why this test matters: a script is opened as text, changed in one place
  // and read again. Whatever is in the other places must not change with it.
  it("is the same for any text", () => {
    const token = fc.oneof(
      fc.constantFrom(
        ...["Ada", "ada", "The old King", "Zed", "Queen Mum", ":", ": ", " "],
        ...["\n", "\n\n", "\r\n", "\t", "(", ")", "(softly)", "**", "*", "_"],
        ...['"', "“", "”", "- ", "> ", "1. ", "3", ".", ",", "---", "/", "yes"],
      ),
      fc.string({ unit: "grapheme", maxLength: 3 }),
    );
    fc.assert(
      fc.property(fc.array(token, { maxLength: 40, size: "max" }), (tokens) => {
        const { parts } = read(tokens.join(""));
        const again = read(textOf(parts, CAST));
        expect(again.parts).toEqual(parts);
        expect(again.before).toBe("");
      }),
      { numRuns: 3000 },
    );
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
        const { parts, before } = read(words.join(" "));
        const all = `${before} ${textOf(parts, CAST)}`;
        // A note directly before a colon is none of these.
        expect(all.split(/\s+/).filter(Boolean)).toEqual(
          words.filter((w) => w.trim() !== ""),
        );
      }),
    );
  });
});
