/**
 * Why these tests matter: a recording belongs to the id of its line. An edit
 * that gives a line another id loses a voice, and one that gives an id to
 * another line plays the wrong one.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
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
