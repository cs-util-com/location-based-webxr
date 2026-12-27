/**
 * Why these tests matter: a recording belongs to the id of its line. An edit
 * that gives a line another id loses a voice, and one that gives an id to
 * another line plays the wrong one.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { lookUps } from "../test-support/counted-work";
import type { ScriptPart } from "./play-script";
import { withIds } from "./script-ids";
import { scriptIn, textOf } from "./script-text";

const CAST = [
  { actorId: "a", name: "Ada" },
  { actorId: "k", name: "King" },
];

/** Gives `new1`, `new2` and so on. */
function counter(): () => string {
  let n = 0;
  return () => `new${++n}`;
}
function edit(
  old: readonly ScriptPart[],
  text: string,
  cast = CAST,
  newId = counter(),
) {
  const reading = scriptIn(text, cast);
  if (reading.kind !== "read") throw new Error(reading.tooMany);
  return withIds(old, reading.parts, cast, newId);
}
const idsOf = (parts: readonly ScriptPart[]) =>
  parts.flatMap(({ lines }) => lines.map(({ id }) => id));

const OLD: readonly ScriptPart[] = [
  {
    lines: [
      { id: "1", actorId: "a", text: "One.", to: "k", pauseS: -0.2 },
      { id: "2", actorId: "k", text: "Two.", note: "softly" },
      { id: "3", actorId: "a", text: "Three." },
    ],
  },
  { lines: [{ id: "4", actorId: "k", text: "Four." }] },
];

describe("a line of an edited script", () => {
  it("is the very same when nothing changed", () => {
    expect(edit(OLD, textOf(OLD, CAST))).toBe(OLD);
    expect(edit(OLD, `\n${textOf(OLD, CAST)}\r\n\r\n`)).toBe(OLD);
  });

  it("keeps its id when others are put in, taken out or parted", () => {
    const text =
      "King: Zero.\nAda: One.\n\nKing (softly): Two.\nKing: More.\nKing: Four.";
    const now = edit(OLD, text);
    expect(idsOf(now)).toEqual(["new1", "1", "2", "new2", "4"]);
    // What the text does not say stays with the line.
    expect(now[0]!.lines[1]).toEqual(OLD[0]!.lines[0]);
  });

  it("keeps its id when it was moved", () => {
    expect(
      idsOf(edit(OLD, "King: Two.\nAda: One.\nAda: Three.\nKing: Four.")),
    ).toEqual(["2", "1", "3", "4"]);
  });

  // Why this test matters: "No." is said many times in a play. Each has a
  // voice of its own.
  it("is told from another one with the same words by its place", () => {
    const no = (id: string) => ({ id, actorId: "a", text: "No." });
    const old = [{ lines: [no("1"), OLD[0]!.lines[1]!, no("3")] }];
    expect(idsOf(edit(old, "King: Two.\nAda: No."))).toEqual(["2", "3"]);
    expect(idsOf(edit(old, "Ada: No.\nKing: Two."))).toEqual(["1", "2"]);
    // Of two that were moved the nearer one.
    const both = [{ lines: [no("1"), no("2"), ...OLD[0]!.lines] }];
    const text = "Ada: One.\nKing: Two.\nAda: Three.\nAda: No.";
    const old2 = both.map(({ lines }) => ({
      lines: lines.map((one, i) => ({ ...one, id: `${i}` })),
    }));
    expect(idsOf(edit(old2, text))).toEqual(["2", "3", "4", "1"]);
  });

  it("keeps its id with other words between the same neighbours", () => {
    const now = edit(
      OLD,
      "Ada: One!\nKing: Two, or so.\nAda (loud): Three.\n\nKing: Fourth.",
    );
    expect(idsOf(now)).toEqual(["1", "2", "3", "4"]);
    expect(now[0]!.lines[0]).toEqual({
      ...{ id: "1", actorId: "a", text: "One!", to: "k", pauseS: -0.2 },
    });
    // A note that was taken away is gone.
    expect(now[0]!.lines[1]).toEqual({
      ...{ id: "2", actorId: "k", text: "Two, or so." },
    });
  });

  it("is a new one for another speaker, or with a new neighbour", () => {
    expect(
      idsOf(edit(OLD, "Ada: One.\nAda: Two.\nAda: Three.\nKing: Four.")),
    ).toEqual(["1", "new1", "3", "4"]);
    expect(
      idsOf(
        edit(OLD, "Ada: One.\nKing: 2.\nKing: 2b.\nAda: Three.\nKing: Four."),
      ),
    ).toEqual(["1", "new1", "new2", "3", "4"]);
  });

  // Why this test matters: whoever edits a script changes words and order at
  // once. The voice has to stay with the words that it says, or with none.
  it.each([
    [
      "changed signs and another order",
      ["Ada: Hello there.", "Ada: Go away.", "King: Hm."],
      ["Ada: Go away!", "Ada: Hello there!", "King: Hm."],
      ["2", "1", "3"],
    ],
    [
      "one taken out and one put in behind",
      ["Ada: I love you.", "Ada: The dog is out."],
      ["Ada: The dog is out!", "Ada: And the cat."],
      ["2", "new1"],
    ],
    [
      "one put in before",
      ["Ada: The dog is out.", "Ada: I love you."],
      ["Ada: And the cat.", "Ada: The DOG is out"],
      ["new1", "1"],
    ],
    [
      "a new neighbour",
      ["King: Who are you?"],
      ["King: Who are you??", "Ada: A new line."],
      ["1", "new1"],
    ],
    [
      "other words, far from where it was",
      [
        "Ada: Where did you leave the key?",
        "King: Hm.",
        "Ada: No.",
        "King: So.",
      ],
      ["King: Hm.", "Ada: No.", "King: So.", "Ada: Where is the key you left?"],
      ["2", "3", "4", "1"],
    ],
    [
      "the more alike one of two",
      ["Ada: Come here now, Tom.", "Ada: Come here."],
      ["Ada: Come here, Tom.", "Ada: Come."],
      ["1", "2"],
    ],
    [
      "a slip of the pen in one word",
      ["Ada: Helo.", "Ada: Yes.", "King: Hm."],
      ["Ada: Sure.", "Ada: Hello.", "King: Hm."],
      ["new1", "1", "3"],
    ],
    [
      "nothing alike, and two that it may have been",
      ["Ada: Red.", "Ada: Blue.", "King: Hm."],
      ["Ada: Seven.", "King: Hm."],
      ["new1", "3"],
    ],
    [
      "the same signs without a word",
      ["Ada: ...", "Ada: ?!", "King: Hm."],
      ["Ada: ?!", "Ada: One.", "King: Hm."],
      ["2", "new1", "3"],
    ],
  ])("stays with its words: %s", (_, was, is, ids) => {
    const old = [
      {
        lines: was.map((row, i) => {
          const [name, text] = row.split(": ") as [string, string];
          return { id: `${i + 1}`, actorId: name === "Ada" ? "a" : "k", text };
        }),
      },
    ];
    expect(idsOf(edit(old, is.join("\n")))).toEqual(ids);
  });

  // Why this test matters: these are edits that nobody could take for others.
  it("is found again after any order and any signs", () => {
    const words = [
      ...["the dog is out", "i love you so", "who are you", "come in at last"],
      ...["nobody was here", "give me that key", "it rains again", "yes"],
    ];
    const old = [
      {
        lines: words.map((text, i) => ({
          ...{ id: text, actorId: i % 2 ? "a" : "k", text: `${text}.` },
        })),
      },
    ];
    const one = fc.record({
      sign: fc.constantFrom("", "!", "...", "?!"),
      isLoud: fc.boolean(),
      more: fc.constantFrom("", " too"),
    });
    const all = fc.tuple(
      fc.shuffledSubarray(words, { minLength: 1 }),
      fc.array(one, { minLength: 8, maxLength: 8 }),
    );
    fc.assert(
      fc.property(all, ([order, how]) => {
        const rows = order.map((text, i) => {
          const { sign, isLoud, more } = how[i]!;
          const said = isLoud ? text.toUpperCase() : text;
          const name = words.indexOf(text) % 2 ? "Ada" : "King";
          return `${name}: ${said}${text === "yes" ? "" : more}${sign}`;
        });
        expect(idsOf(edit(old, rows.join("\n")))).toEqual(order);
      }),
      { numRuns: 500 },
    );
  });

  // Why this test matters: a line is not to be tied to words it has nothing of
  // when another line has them.
  it("never goes to unlike words when like ones are free", () => {
    const text = fc
      .array(fc.constantFrom("red", "blue", "one", "two", "sun"), {
        minLength: 1,
        maxLength: 4,
      })
      .map((all) => all.join(" "));
    const script = fc.array(
      fc.record({ actorId: fc.constantFrom("a", "k"), text }),
      { maxLength: 8 },
    );
    const wordsOf = (said: string) => said.split(" ").sort().join(" ");
    fc.assert(
      fc.property(script, script, (one, two) => {
        const old = [{ lines: one.map((l, i) => ({ ...l, id: `${i}` })) }];
        const now = edit(old, textOf([{ lines: two }], CAST));
        const lines = now.flatMap((part) => part.lines);
        const kept = new Set(lines.map(({ id }) => id));
        for (const { id, actorId, text: said } of lines) {
          const was = old[0]!.lines.find((l) => l.id === id);
          expect(was === undefined || was.actorId === actorId).toBe(true);
          if (
            was &&
            was.text.split(" ").some((w) => said.split(" ").includes(w))
          )
            continue;
          const better = old[0]!.lines.filter(
            (l) =>
              was !== undefined &&
              l.actorId === actorId &&
              !kept.has(l.id) &&
              wordsOf(l.text) === wordsOf(said),
          );
          expect(better).toEqual([]);
        }
      }),
      { numRuns: 1000 },
    );
  });

  // Why this test matters: a script is compared again with every change. Were
  // each line compared with all others, the page would stand still.
  it("is compared with few others in the longest scripts", () => {
    const rows = (word: (i: number) => string) =>
      Array.from({ length: 2000 }, (_, i) => ({
        ...{ id: `${i}`, actorId: i % 2 ? "a" : "k" },
        text: `${word(i)} said the ${i % 40} to the ${i % 7}`,
      }));
    const old = [{ lines: rows((i) => `a${i}`) }];
    const now = [{ lines: rows((i) => `b${i}`) }];
    let all: ReturnType<typeof withIds> = [];
    const found = lookUps(() => {
      all = withIds(old, now, CAST, counter());
    });
    // 64 others for each line, by 7 words at most, and a little around that.
    // All pairs are more than ten times as many.
    expect(found).toBeLessThan(2000 * 64 * 8);
    expect(new Set(idsOf(all)).size).toBe(2000);
  });

  it("stays with a figure without a name", () => {
    const cast = [
      { actorId: "x", name: "" },
      { actorId: "y", name: " " },
    ];
    const old = [{ lines: [{ id: "1", actorId: "y", text: "Hm." }] }];
    const now = edit(old, "y: Hm.\nx: Hm.", cast)[0]!.lines;
    expect(now.map((l) => [l.id, l.actorId])).toEqual([
      ["1", "y"],
      ["new1", "x"],
    ]);
  });

  // Why this test matters: two figures may have one name, and a text cannot
  // tell them apart.
  it("stays with its figure when another one has the same name", () => {
    const cast = [...CAST, { actorId: "k2", name: "king" }];
    const old = [{ lines: [{ id: "1", actorId: "k2", text: "Hm." }] }];
    expect(edit(old, "King: Hm.\nAda: Hi.", cast)[0]!.lines[0]).toEqual(
      old[0]!.lines[0],
    );
  });

  it("needs a speaker, and an id that is free", () => {
    expect(() => edit(OLD, "Zed: Hi.")).toThrow("no speaker");
    expect(() => edit(OLD, "Ada: Hi.\nAda: Ho.", CAST, () => "2")).toThrow(
      "no new id",
    );
    const ids = ["1", "", "4", "5"];
    const now = edit(OLD, `${textOf(OLD, CAST)}\nAda: Hi.`, CAST, () =>
      ids.shift()!,
    );
    expect(idsOf(now)).toEqual(["1", "2", "3", "4", "5"]);
  });

  // Why this test matters: a figure without a name stands in the text with its
  // id. Read without that figure the same text has a line that nobody says.
  it("has to have a speaker, also where the text is the same", () => {
    const old = [{ lines: [{ id: "1", actorId: "Zed", text: "Hi." }] }];
    expect(() => edit(old, textOf(old, []), [])).toThrow("no speaker");
  });

  it("never shares its id, whatever is edited", () => {
    const row = fc.record({
      actorId: fc.constantFrom("a", "k"),
      text: fc.constantFrom("One.", "Two.", "Three.", "Four.", ""),
    });
    const script = fc.array(fc.array(row, { minLength: 1, maxLength: 5 }), {
      maxLength: 4,
    });
    fc.assert(
      fc.property(script, script, (one, two) => {
        const newId = counter();
        const written = (parts: typeof one) =>
          textOf(
            parts.map((lines) => ({ lines })),
            CAST,
          );
        const old = edit([], written(one), CAST, newId);
        const now = edit(old, written(two), CAST, newId);
        expect(new Set(idsOf(now)).size).toBe(two.flat().length);
        // The words are those of the new text, whoever keeps an id.
        expect(textOf(now, CAST)).toBe(written(two));
        expect(edit(now, written(two), CAST, newId)).toBe(now);
        // As many words as possible keep their id.
        const count = (parts: typeof one) => {
          const all = new Map<string, number>();
          for (const { actorId, text } of parts.flat()) {
            const key = `${actorId} ${text}`;
            all.set(key, (all.get(key) ?? 0) + 1);
          }
          return all;
        };
        const before = new Map(
          old.flatMap(({ lines }) => lines).map((l) => [l.id, l]),
        );
        const kept = now
          .flatMap(({ lines }) => lines)
          .filter(({ id, text }) => before.get(id)?.text === text).length;
        const [was, is] = [count(one), count(two)];
        let most = 0;
        for (const [key, all] of is) {
          most += Math.min(all, was.get(key) ?? 0);
        }
        expect(kept).toBe(most);
      }),
      { numRuns: 1000 },
    );
  });
});
