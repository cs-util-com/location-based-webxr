/**
 * Why these tests matter: a pasted text names people whom the play does not
 * have. What is made of them decides who stands on the stage and who says
 * what; a wrong guess gives somebody's words to another one without a word.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  cleanActorName,
  NEW_SCENE,
  theaterDocumentActions as doc,
  theaterDocumentReducer as reduce,
  type TheaterDocumentState,
  type TheaterScene,
} from "../theater-document";
import { MOST_CHARACTERS, MOST_LINES, partsIn } from "./play-script";
import { nameKey, renamedIn, scriptIn, type Speaker } from "./script-text";
import {
  NOBODY,
  readTyped,
  textOfScene,
  textWith,
  type Answer,
  type Answers,
} from "./text-speakers";

const STAGE: TheaterScene = { actors: NEW_SCENE.actors.slice(0, 2), takes: [] };
const from = (scene: TheaterScene): TheaterDocumentState => ({
  ...{ scene, draft: null, past: [], future: [] },
});
let n = 0;
const newId = (): string => `id-${++n}`;

/** The play after `text` with these answers. */
function used(scene: TheaterScene, text: string, answers: Answers = {}) {
  const read = readTyped(scene, text);
  if (read.kind === "refused") throw new Error("refused");
  const made = textWith(scene, read, answers, newId);
  if (made === null) return null;
  return reduce(from(scene), doc.textSet(made));
}
const named = (s: TheaterDocumentState | null) =>
  s?.scene.actors.map(({ name, libraryId }) => [name, libraryId]);

describe("the text of a play that is as long as one can be", () => {
  // Why this test matters: what a play may hold and what the page reads are the
  // same, or somebody could never change a text again that is in their play.
  const lines = (n: number, line: object) =>
    Array.from({ length: n }, (_, i) => ({
      ...{ id: `${i}`, actorId: "king", text: "Oh.", ...line },
    }));
  const half = "x".repeat(MOST_CHARACTERS / MOST_LINES / 2);
  const long = lines(MOST_LINES, { text: half, note: half });
  it.each([
    ["a part for each line", long.map((line) => ({ lines: [line] }))],
    ["one part", [{ lines: long }]],
  ])("can be changed: %s", (_, given) => {
    const parts = partsIn(given, () => true, String)!;
    expect(parts).toEqual(given);
    const read = readTyped(
      { ...STAGE, parts },
      textOfScene({ ...STAGE, parts }),
    );
    expect(read).toMatchObject({ kind: "read", lines: MOST_LINES });
    const more = `${textOfScene({ ...STAGE, parts })}\nKing:`;
    expect(readTyped(STAGE, more)).toEqual({
      ...{ kind: "refused", tooMany: "lines" },
      ...{ has: MOST_LINES + 1, most: MOST_LINES },
    });
    const wider = more.replace(/\nKing:$/, "x");
    expect(readTyped(STAGE, wider)).toEqual({
      ...{ kind: "refused", tooMany: "characters" },
      ...{ has: MOST_CHARACTERS + 1, most: MOST_CHARACTERS },
    });
  });

  it("counts what nobody says yet, since somebody may get it", () => {
    const rows = "King: Oh.\n".repeat(MOST_LINES - 1);
    expect(readTyped(STAGE, `Title\n${rows}`).kind).toBe("read");
    for (const text of [`Title\n${rows}\nEnd.`, `${rows}\nOne.\n\nTwo.`]) {
      expect(readTyped(STAGE, text)).toMatchObject({ has: MOST_LINES + 1 });
    }
  });
});

describe("a typed text", () => {
  it("of those who play is used as it is", () => {
    const s = used(STAGE, "King: Who is there?\njester: Me.");
    expect(textOfScene(s!.scene)).toBe("King: Who is there?\nJester: Me.");
    expect(s!.scene.actors).toEqual(STAGE.actors);
  });

  it("brings those of the page by their names alone", () => {
    // Why this test matters: a name that the page knows is no question.
    const s = used(STAGE, "King: Who?\nsquirrel: Me.");
    expect(named(s)).toEqual([
      ["King", "builtin:king"],
      ["Jester", "builtin:jester"],
      ["Squirrel", "builtin:squirrel"],
    ]);
  });

  // Why this test matters: somebody with a take in the bin has kept their
  // place. On a full stage they come back as they do on any other.
  it("lets one of them come back who has a place already", () => {
    const actors = STAGE.actors.slice(1);
    const removed = [{ ...STAGE.actors[0]!, place: 0 }];
    const take = {
      ...{ takeId: "t", actorId: "king", startS: 0, lengthS: 1, againId: null },
      status: "dropped" as const,
    };
    const text = "Squirrel: One.\nKing: Two.";
    const scene = { actors, removed, takes: [take] };
    expect(readTyped(scene, text, 1)).toMatchObject({
      ...{ comes: ["Squirrel", "King"], asked: [] },
    });
    expect(readTyped(scene, text, 0)).toMatchObject({
      ...{ comes: ["King"], asked: [{ name: "Squirrel" }] },
    });
    expect(readTyped({ ...scene, takes: [] }, text, 1)).toMatchObject({
      ...{ comes: ["Squirrel"], asked: [{ name: "King" }] },
    });
  });

  it("asks for them too where nobody finds room any more", () => {
    // Why this test matters: a text that brings more than can play is refused
    // as a whole, and nobody could say why.
    const text = "Squirrel: Me.";
    expect(readTyped(STAGE, text, 0)).toMatchObject({
      ...{ comes: [], asked: [{ name: "Squirrel", isNeeded: true }] },
    });
  });

  it("asks once for each name that nobody has, with its lines", () => {
    const read = readTyped(STAGE, "Ada: One.\nBob: Two.\nADA: Three.");
    expect(read).toMatchObject({
      lines: 3,
      before: "",
      asked: [
        { name: "Ada", lines: 2, isNeeded: true },
        { name: "Bob", lines: 1, isNeeded: true },
      ],
    });
  });

  it("knows a name however its letters are stored", () => {
    // Why this test matters: a keyboard or a file may write the same letter in
    // another way. A second figure that nobody can tell from the first one
    // would come, and get half of the words.
    const cast = [...STAGE.actors, { ...STAGE.actors[0]!, actorId: "k" }];
    for (const [has, says] of [
      ["Karl\uff08old\uff09", "karl(OLD)"],
      ["Karl (2)", "\uff2barl \uff08\uff12\uff09"],
      ["\ufb01n", "Fin"],
    ] as const) {
      const actors = cast.map((one) =>
        one.actorId === "k" ? { ...one, name: has } : one,
      );
      const s = used({ ...STAGE, actors }, `${says}: One.\nKing: Two.`);
      expect(s?.scene.parts?.[0]?.lines.map((one) => one.actorId)).toEqual([
        ...["k", "king"],
      ]);
      expect(s?.scene.actors).toEqual(actors);
    }
    const s = used(STAGE, "Ada: One.\n\uff21da: Two.", { ada: "new" });
    expect(named(s)?.slice(2)).toEqual([["Ada", "none:name"]]);
    expect(textOfScene(s!.scene)).toBe("Ada: One.\nAda: Two.");
  });

  it("brings back the one of a name who has something in the play", () => {
    // Why this test matters: the other one would have the same name as somebody
    // with a recording in the bin, who could not be told from them any more.
    const ada = { name: "Ada", libraryId: "none:name", place: 2 };
    const removed = ["a1", "a2"].map((actorId) => ({ ...ada, actorId }));
    const take = {
      ...{ takeId: "t", actorId: "a2", startS: 0, lengthS: 1, againId: null },
      ...{ lines: [], status: "dropped" },
    };
    const scene = { ...STAGE, removed, takes: [take] } as TheaterScene;
    const s = used(scene, "Ada: One.", { ada: "new" });
    expect(s?.scene.actors.at(-1)?.actorId).toBe("a2");
  });

  it("is not used while somebody is not known", () => {
    expect(used(STAGE, "Ada: One.\nBob: Two.", { ada: "new" })).toBeNull();
    expect(used(STAGE, "Ada: One.", { ada: "actor:nobody" })).toBeNull();
  });

  it("brings somebody new without a picture", () => {
    const s = used(STAGE, "Ada: One.\nBob: Two.", { ada: "new", bob: "new" });
    expect(named(s)?.slice(2)).toEqual([
      ["Ada", "none:name"],
      ["Bob", "none:name"],
    ]);
    expect(textOfScene(s!.scene)).toBe("Ada: One.\nBob: Two.");
    expect(reduce(s!, doc.undone()).scene.actors).toEqual(STAGE.actors);
  });

  it("gives the lines to one of the cast", () => {
    const s = used(STAGE, "Ada: One.\nJester: Two.", { ada: "actor:king" });
    expect(textOfScene(s!.scene)).toBe("King: One.\nJester: Two.");
    expect(s!.scene.actors).toHaveLength(2);
  });

  it("asks who says what stands before the first name", () => {
    const text = "The crown\n\nKing: Who?";
    expect(readTyped(STAGE, text)).toMatchObject({ before: "The crown" });
    expect(used(STAGE, text)).toBeNull();
    const said = used(STAGE, text, { "": "actor:jester" });
    expect(textOfScene(said!.scene)).toBe("Jester: The crown\nKing: Who?");
    // A title is nobody's words.
    const out = used(STAGE, text, { "": "out" });
    expect(textOfScene(out!.scene)).toBe("King: Who?");
    const alone = used(STAGE, "To be or not.", { "": "actor:king" });
    expect(textOfScene(alone!.scene)).toBe("King: To be or not.");
  });

  it("asks who says what stands alone further down", () => {
    // Why this test matters: a heading, a stage direction and a line whose name
    // was forgotten look the same. Left out without a word, the last one is
    // lost and nobody notices.
    const text = "King: Who?\n\nThey fight.\n\nJester: Me.\n\nCurtain.";
    expect(readTyped(STAGE, text)).toMatchObject({
      ...{ before: "", asked: [], nobody: ["They fight.", "Curtain."] },
    });
    expect(used(STAGE, text)).toBeNull();
    const out = used(STAGE, text, { [NOBODY]: "out" });
    expect(textOfScene(out!.scene)).toBe("King: Who?\n\nJester: Me.");
    const said = used(STAGE, text, { [NOBODY]: "actor:jester" });
    expect(textOfScene(said!.scene)).toBe(
      "King: Who?\n\nJester: They fight.\nJester: Me.\n\nJester: Curtain.",
    );
  });

  it("has what a chat says of itself in its place among the lines", () => {
    const text = [
      ...["12.03.24, 10:30 - King: Hi", "12.03.24, 10:31 - Ada left"],
      ...["12.03.24, 10:32 - Ada is back", "12.03.24, 10:33 - Jester: Yes"],
    ].join("\n");
    const said = used(STAGE, text, { [NOBODY]: "actor:king" });
    expect(textOfScene(said!.scene)).toBe(
      [
        ...["King: Hi", "King: 12.03.24, 10:31 - Ada left"],
        ...["King: 12.03.24, 10:32 - Ada is back", "Jester: Yes"],
      ].join("\n"),
    );
  });

  it("comes back with the undo when words of it were left out", () => {
    // Why this test matters: the play has the other words only, so the undo is
    // the one way back to what was left out.
    const text = "A crown\n\nKing: Who?";
    const typed = { ...STAGE, typed: text };
    const s = used(typed, text, { "": "out" })!;
    expect(s.scene.typed).toBeUndefined();
    const back = reduce(s, doc.undone());
    expect(back.scene).toEqual(typed);
    expect(reduce(back, doc.redone()).scene).toEqual(s.scene);
    const all = used(typed, text, { "": "actor:king" })!;
    expect(reduce(all, doc.undone()).scene.typed).toBeUndefined();
  });

  it("without a word takes the text out", () => {
    const s = used(STAGE, "King: Who?")!;
    expect(used(s.scene, " \n ")!.scene.parts).toBeUndefined();
  });

  it("is refused when it is too long", () => {
    const many = "King: Oh.\n".repeat(2001);
    expect(readTyped(STAGE, many)).toMatchObject({ kind: "refused" });
  });

  it("keeps the ids of its lines over an edit", () => {
    // Why this test matters: a recording belongs to the id of its line.
    const first = used(STAGE, "King: One.\nJester: Two.")!;
    const next = used(first.scene, "King: New.\nKing: One.\nJester: Two!")!;
    const ids = (s: TheaterDocumentState) =>
      s.scene.parts!.flatMap(({ lines }) => lines.map(({ id }) => id));
    expect(ids(next).slice(1)).toEqual(ids(first));
  });
});

it("is said by the same people once one of them has another name", () => {
  // Why this test matters: the text of a play waits for days, and the name that
  // it begins a line with is all that says whose words those are.
  const name = fc
    .oneof(
      fc.constantFrom(
        "Ada",
        "ADA B",
        "a",
        "King (old)",
        "K: K",
        "\u00c5sa",
        ".",
      ),
      fc
        .string({ minLength: 1, maxLength: 8 })
        .filter((one) => /\p{L}/u.test(one)),
    )
    // As a name is stored: a colon would end it in the text.
    .map((one) => cleanActorName(one)!);
  const row = fc.oneof(
    fc.constantFrom("", "ada: Yes.", "**Ada** (low): No", "10:30 - Ada: Ada!"),
    fc.string({ maxLength: 14 }),
    fc.tuple(name, fc.string({ maxLength: 9 })).map((all) => all.join(": ")),
  );
  const read = (text: string, cast: readonly Speaker[]) => {
    const reading = scriptIn(text, cast);
    if (reading.kind === "refused") throw new Error("refused");
    return reading.parts.flatMap(({ lines }) => lines);
  };
  fc.assert(
    fc.property(
      ...[name, name, name],
      fc.array(fc.tuple(fc.constantFrom(0, 1, 2), row)),
      (own, other, next, rows) => {
        const names = new Set([own, other, next].map(nameKey));
        fc.pre(names.size === 3 && !names.has(""));
        const cast = [
          { actorId: "1", name: own },
          { actorId: "2", name: other },
        ];
        const text = rows
          .map(([by, words]) =>
            by === 0 ? words : `${by === 1 ? own : other}: ${words}`,
          )
          .join("\n");
        const renamed = renamedIn(text, cast, "1", next);
        const now = [{ ...cast[0]!, name: next }, cast[1]!];
        const own1 = (all: ReturnType<typeof read>) =>
          all.filter((line) => line.actorId === "1");
        const [was, is] = [own1(read(text, cast)), own1(read(renamed, now))];
        // A row that nobody said before may begin with the new name.
        expect(is.length).toBeGreaterThanOrEqual(was.length);
        expect(is.length === was.length ? is : was).toEqual(was);
      },
    ),
  );
});

describe("a line that a take has spoken", () => {
  const ids = (s: TheaterDocumentState) =>
    s.scene.parts!.flatMap(({ lines }) => lines.map(({ id }) => id));
  const spoken = (words: string, lineId: string, actorId = "king") => ({
    ...{ takeId: `t-${lineId}`, actorId, startS: 0, lengthS: 1, againId: null },
    status: "kept" as const,
    lines: [{ lineId, fromS: 0, toS: 1, words, by: "tap" as const }],
  });

  it("gets its id back when it is in the text again", () => {
    // Why this test matters: a text that was taken out for a while comes back
    // from another app. With new ids no recording belongs to a line any more.
    const takes = [
      ...[spoken("Who took it?", "a"), spoken("Oh.", "b")],
      ...[spoken("Oh.", "c"), spoken("Me.", "d", "jester")],
    ];
    const text =
      "King: who took it\nJester: Oh.\nKing: Oh.\nJester: Me.\nKing: Oh!";
    const [a, jesters, b, d, c] = ids(used({ ...STAGE, takes }, text)!);
    expect([a, b, c, d]).toEqual(["a", "b", "c", "d"]);
    expect(jesters).toMatch(/^id-/);
  });

  it("is found by the words of each take that has spoken it", () => {
    // Why this test matters: a line that was said again with better words is
    // in the text with those. The first take alone knows only the old ones.
    const takes = [spoken("Hi.", "a"), spoken("Hello.", "a")];
    expect(ids(used({ ...STAGE, takes }, "King: Hello.")!)).toEqual(["a"]);
    const both = ids(used({ ...STAGE, takes }, "King: Hi.\nKing: Hello.")!);
    expect(both[0]).toBe("a");
    expect(both[1]).toMatch(/^id-/);
  });

  it("is not another one with other words, nor one that is there twice", () => {
    const takes = [spoken("Who took it?", "a")];
    const s = used({ ...STAGE, takes }, "King: Who has it?")!;
    expect(ids(s)[0]).toMatch(/^id-/);
    const parts = [
      { lines: [{ id: "a", actorId: "king", text: "Who took my crown?" }] },
    ];
    const both = used(
      { ...STAGE, takes, parts },
      "King: Who took it?\nKing: Who took my crown?",
    )!;
    expect(new Set(ids(both)).size).toBe(2);
    expect(ids(both)[1]).toBe("a");
  });
});

it("loses no word of any text once all is answered", () => {
  // Why this test matters: whatever is pasted, each word has to be in the
  // play, and the text has to be one that asks nothing any more.
  const row = fc.oneof(
    fc.constantFrom("", "---", "King: Oh.", "ada (low): Yes.", "- **Bob:** No"),
    fc.string({ maxLength: 12 }),
    fc
      .tuple(fc.constantFrom("Ada", "Eva", "Jester"), fc.string())
      .map(([name, words]) => `${name}: ${words.replaceAll(/[\r\n]/g, " ")}`),
  );
  const wordsOf = (text: string) => text.match(/[a-z]+/gi) ?? [];
  fc.assert(
    fc.property(fc.array(row), (rows) => {
      const text = rows.join("\n");
      const read = readTyped(STAGE, text);
      if (read.kind === "refused") throw new Error("refused");
      const answers: Record<string, Answer> = {
        ...{ "": "actor:king", [NOBODY]: "actor:king" },
      };
      for (const { key } of read.asked) answers[key] = "new";
      const { scene } = used(STAGE, text, answers)!;
      const shown = textOfScene(scene);
      expect(readTyped(scene, shown)).toMatchObject({
        ...{ asked: [], before: "", nobody: [] },
      });
      const count = (all: readonly string[]) => all.join("").length;
      const [was, is] = [wordsOf(text), wordsOf(shown)];
      const loose = read.nobody.length + (read.before === "" ? 0 : 1);
      const added = loose * "King".length;
      expect(count(is)).toBe(count(was) + added);
    }),
  );
});

describe("the lines of somebody who was taken out", () => {
  const withText = used(STAGE, "King: One.\nJester: Two.\nKing: Three.")!;
  const { scene } = reduce(withText, doc.actorRemoved({ actorId: "king" }));

  it("are in the text by the name, and wait for nothing", () => {
    // Why this test matters: another line must stay usable meanwhile, and an
    // undo has to find those lines with their figure.
    const text = textOfScene(scene);
    expect(text).toBe("King: One.\nJester: Two.\nKing: Three.");
    expect(readTyped(scene, text)).toMatchObject({
      asked: [{ name: "King", lines: 2, isNeeded: false, outId: "king" }],
    });
    const s = used(scene, `${text}\nJester: Four.`)!;
    expect(s.scene.parts![0]!.lines.map((line) => line.actorId)).toEqual([
      ...["king", "jester", "king", "jester"],
    ]);
    expect(s.scene.actors).toHaveLength(1);
  });

  it("go back to them, or to another one", () => {
    const text = textOfScene(scene);
    const back = used(scene, text, { king: "new" })!;
    expect(back.scene.actors).toEqual(STAGE.actors);
    expect(back.scene.parts).toEqual(withText.scene.parts);
    const other = used(scene, text, { king: "actor:jester" })!;
    expect(textOfScene(other.scene)).toBe(
      "Jester: One.\nJester: Two.\nJester: Three.",
    );
  });

  it("go to a new one of that name", () => {
    // Why this test matters: the text shows a name that stands on the stage,
    // and the lines would still be nobody's.
    const again = { actorId: "k2", name: "King", libraryId: "builtin:king" };
    const s = reduce(from(scene), doc.actorAdded(again));
    const next = used(s.scene, textOfScene(s.scene))!;
    expect(next.scene.parts![0]!.lines.map((line) => line.actorId)).toEqual([
      "k2",
      "jester",
      "k2",
    ]);
  });

  it("of whom the play never knew are asked for", () => {
    const parts = [{ lines: [{ id: "1", actorId: "wolf", text: "Grr." }] }];
    const strange = { ...STAGE, parts };
    expect(readTyped(strange, textOfScene(strange))).toMatchObject({
      asked: [{ name: "wolf", isNeeded: true }],
    });
  });
});
