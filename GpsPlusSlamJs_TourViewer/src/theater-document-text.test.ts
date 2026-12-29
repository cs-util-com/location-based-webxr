/**
 * Why these tests matter: a text is hours of somebody's work, and it hangs on
 * the same undo as the figures and the recordings. A step that forgets a part
 * of it, or that touches a take, loses what nobody can write again.
 */
import { describe, expect, it } from "vitest";
import {
  castInUse,
  MOST_ACTORS,
  NEW_SCENE,
  parseTheaterScene,
  theaterDocumentActions as doc,
  theaterDocumentReducer,
  type NewTake,
  type TheaterDocumentState,
} from "./theater-document";
import { contentMark } from "./theater/last-copy";
import { playIn, playText } from "./theater/play-file";
import {
  MOST_CHARACTERS,
  MOST_LINES,
  MOST_TYPED,
  type ScriptPart,
} from "./theater/play-script";
import { hasCastOrScript } from "./theater/scene-list";

type Action = Parameters<typeof theaterDocumentReducer>[1];
const after = (
  actions: readonly Action[],
  from: TheaterDocumentState | undefined = undefined,
): TheaterDocumentState =>
  actions.reduce(theaterDocumentReducer, from ?? start());
const start = (): TheaterDocumentState => ({
  ...{ scene: NEW_SCENE, draft: null, past: [], future: [] },
});
const line = (id: string, actorId: string, text = "Who is there?") => ({
  ...{ id, actorId, text },
});
const TEXT: readonly ScriptPart[] = [
  { lines: [line("1", "king"), line("2", "jester", "Me.")] },
];
const OTHER: readonly ScriptPart[] = [{ lines: [line("1", "king", "Oh.")] }];
const ada = { actorId: "ada", name: "Ada", libraryId: "none:name" };
const bob = { actorId: "bob", name: "Bob", libraryId: "none:name" };
const ADAS: readonly ScriptPart[] = [
  { lines: [line("1", "ada"), line("2", "bob", "Me.")] },
];
const take: NewTake = {
  ...{ takeId: "t1", actorId: "king", startS: 0, lengthS: 2, againId: null },
  lines: [{ lineId: "1", fromS: 0, toS: 1, words: "Who?", by: "tap" }],
};
const names = ({ scene }: TheaterDocumentState): string[] =>
  scene.actors.map((actor) => actor.name);

it("stores the name of nobody with a colon, however they come", () => {
  // Why this test matters: in the text of a play the colon ends a name, so the
  // words of "K: K" would be said by "K".
  const cast = [{ ...ada, name: "K: K" }, bob];
  const named = [
    doc.actorAdded({
      ...{ actorId: "eve", libraryId: "none:name", name: "E: E" },
    }),
    doc.actorRenamed({ actorId: "king", name: "Old: King" }),
    doc.textSet({ parts: ADAS, cast }),
  ];
  const all = names(after(named));
  expect(all).toEqual(expect.arrayContaining(["E E", "Old King", "K K"]));
});

describe("the text of a play", () => {
  it("is put in, changed and taken out, each as one step", () => {
    // Why this test matters: an undo that skips one of them brings back the
    // wrong text, or none.
    const states = [
      after([]),
      after([doc.textSet({ parts: TEXT })]),
      after([doc.textSet({ parts: TEXT }), doc.textSet({ parts: OTHER })]),
      after([
        doc.textSet({ parts: TEXT }),
        doc.textSet({ parts: OTHER }),
        doc.textSet({ parts: [] }),
      ]),
    ];
    expect(states.map((s) => s.scene.parts)).toEqual([
      ...[undefined, TEXT, OTHER, undefined],
    ]);
    let s = states[3]!;
    expect(s.past.map((step) => step.kind)).toEqual(["text", "text", "text"]);
    for (const n of [2, 1, 0]) {
      s = after([doc.undone()], s);
      expect(s.scene).toEqual(states[n]!.scene);
    }
    for (const n of [1, 2, 3]) {
      s = after([doc.redone()], s);
      expect(s.scene).toEqual(states[n]!.scene);
    }
  });

  it("goes without a take, a figure or a recording", () => {
    const s = after([doc.takeRecorded(take), doc.takeKept({ takeId: "t1" })]);
    const out = after(
      [doc.textSet({ parts: TEXT }), doc.textSet({ parts: [] })],
      s,
    );
    expect(out.scene).toEqual(s.scene);
    expect(out.scene.takes[0]?.lines).toEqual(take.lines);
  });

  it("brings those who are new in it, all with one step", () => {
    // Why this test matters: a text without its figures, or figures that stay
    // when the text is gone, would be half of what the person had chosen.
    const s = after([doc.textSet({ parts: ADAS, cast: [ada, bob] })]);
    expect(names(s)).toEqual(["King", "Jester", "Squirrel", "Ada", "Bob"]);
    expect(s.past).toHaveLength(1);
    const back = after([doc.undone()], s);
    expect(names(back)).toEqual(["King", "Jester", "Squirrel"]);
    expect(back.scene.parts).toBeUndefined();
    expect(castInUse(back.scene)).toEqual(NEW_SCENE);
    expect(after([doc.redone()], back).scene).toEqual(s.scene);
  });

  it("brings back somebody who was taken out, to the same place", () => {
    const out = after([
      doc.textSet({ parts: TEXT }),
      doc.actorRemoved({ actorId: "king" }),
    ]);
    const [king] = NEW_SCENE.actors;
    const s = after([doc.textSet({ parts: OTHER, cast: [king!] })], out);
    expect(names(s)).toEqual(["King", "Jester", "Squirrel"]);
    expect(after([doc.undone()], s).scene).toEqual(out.scene);
  });

  it("refuses what the play cannot hold, and changes nothing then", () => {
    const many = (n: number, text = "") => [
      {
        lines: Array.from({ length: n }, (_, i) => line(`${i}`, "king", text)),
      },
    ];
    const crowd = Array.from({ length: MOST_ACTORS - 2 }, (_, i) => ({
      ...{ actorId: `a${i}`, name: `A${i}`, libraryId: "none:name" },
    }));
    const before = after([]);
    for (const payload of [
      { parts: many(MOST_LINES + 1) },
      { parts: many(3, "x".repeat(MOST_CHARACTERS / 2)) },
      {
        parts: [
          {
            lines: [
              { ...line("1", "king"), note: "x".repeat(MOST_CHARACTERS) },
            ],
          },
        ],
      },
      { parts: ADAS },
      { parts: ADAS, cast: [ada] },
      { parts: ADAS, cast: [ada, { ...bob, name: " " }] },
      { parts: ADAS, cast: [ada, { ...bob, actorId: "../x" }] },
      { parts: ADAS, cast: [ada, ada, bob] },
      // He plays already.
      { parts: TEXT, cast: [NEW_SCENE.actors[0]!] },
      { parts: [{ lines: [line("1", "king"), line("1", "king")] }] },
      { parts: TEXT, cast: crowd },
    ]) {
      expect(after([doc.textSet(payload)], before)).toBe(before);
    }
    expect(after([doc.textSet({ parts: many(MOST_LINES) })]).past).toHaveLength(
      1,
    );
    const full = { parts: TEXT, cast: crowd.slice(1) };
    expect(after([doc.textSet(full)]).scene.actors).toHaveLength(MOST_ACTORS);
  });

  it("is no step when it says the same", () => {
    const s = after([doc.textSet({ parts: TEXT })]);
    expect(after([doc.textSet({ parts: structuredClone(TEXT) })], s)).toBe(s);
    expect(after([doc.textSet({ parts: [] })])).toEqual(start());
  });

  it("keeps somebody whose take waits", () => {
    // Why this test matters: the undo would leave a take without anybody.
    const s = after([
      doc.textSet({ parts: ADAS, cast: [ada, bob] }),
      doc.takeRecorded({ ...take, actorId: "ada" }),
    ]);
    expect(after([doc.undone()], s)).toBe(s);
  });

  it("stays when recordings are deleted for good", () => {
    const s = after([
      doc.takeRecorded(take),
      doc.takeDropped(),
      doc.textSet({ parts: TEXT }),
      doc.takesPurged({ takeIds: ["t1"] }),
      doc.undone(),
    ]);
    expect(s.scene.parts).toBeUndefined();
    expect(s.future).toHaveLength(1);
  });
});

describe("somebody with lines", () => {
  it("who gets another name keeps them", () => {
    const s = after([
      doc.textSet({ parts: TEXT }),
      doc.actorRenamed({ actorId: "king", name: "Queen" }),
    ]);
    expect(s.scene.parts).toEqual(TEXT);
  });

  it("who is taken out leaves them in the text, also over a reload", () => {
    // Why this test matters: words that go with a figure are gone without a
    // word about it.
    const s = after([
      doc.textSet({ parts: TEXT }),
      doc.actorRemoved({ actorId: "king" }),
    ]);
    const facts = { playId: "p", recorded: new Map<string, number>() };
    const file: unknown = JSON.parse(playText(castInUse(s.scene), facts));
    const { scene, lost } = playIn(file, () => undefined);
    expect(lost).toEqual([]);
    expect(scene.parts).toEqual(TEXT);
    expect(scene.removed?.map((actor) => actor.name)).toEqual(["King"]);
    expect(after([doc.undone()], s).scene.actors).toEqual(NEW_SCENE.actors);
  });
});

describe("what is typed and is no text of the play yet", () => {
  it("is kept beside the text and is no step", () => {
    const s = after([
      doc.textSet({ parts: TEXT }),
      doc.textTyped("King: Who?\nAda: Me."),
    ]);
    expect(s.scene).toMatchObject({
      parts: TEXT,
      typed: "King: Who?\nAda: Me.",
    });
    expect(s.past).toHaveLength(1);
    expect(after([doc.textTyped(null)], s).scene).toEqual({
      ...NEW_SCENE,
      parts: TEXT,
    });
  });

  it("goes when it becomes the text, and an undo leads to the text before", () => {
    const s = after([
      doc.textSet({ parts: TEXT }),
      doc.textTyped("King: Oh."),
      doc.textSet({ parts: OTHER }),
    ]);
    expect(s.scene.typed).toBeUndefined();
    const back = after([doc.undone()], s).scene;
    expect(back).toEqual({ ...NEW_SCENE, parts: TEXT });
  });

  it("comes back with the text that was taken out", () => {
    // Why this test matters: nothing is asked before a text is taken out, so
    // the undo has to bring all of it.
    const s = after([
      ...[doc.textSet({ parts: TEXT }), doc.textTyped("Ada: Me.")],
      doc.textSet({ parts: [] }),
    ]);
    expect(s.scene).toEqual(NEW_SCENE);
    const back = after([doc.undone()], s);
    expect(back.scene).toMatchObject({ parts: TEXT, typed: "Ada: Me." });
    expect(after([doc.redone()], back).scene).toEqual(NEW_SCENE);
    // Without a text of the play it is all there is.
    const alone = after([
      doc.textTyped("Ada: Me."),
      doc.textSet({ parts: [] }),
    ]);
    expect(alone.scene).toEqual(NEW_SCENE);
    expect(after([doc.undone()], alone).scene.typed).toBe("Ada: Me.");
  });

  it("outlives an undo of what was done before it was typed", () => {
    const s = after([
      doc.textSet({ parts: TEXT }),
      doc.textTyped("Ada: Later."),
      doc.undone(),
    ]);
    expect(s.scene.typed).toBe("Ada: Later.");
    expect(after([doc.redone()], s).scene.typed).toBe("Ada: Later.");
  });

  it("has the new name of whoever is called otherwise meanwhile", () => {
    // Why this test matters: the lines of the old name would be nobody's, or a
    // second king would come for them.
    const typed =
      "- **King** (low): Who?\nkIng : king: me.\nKing Karl: No.\nThe King: No.\nAda: King!";
    const s = after([
      doc.textTyped(typed),
      doc.actorRenamed({ actorId: "king", name: "Old  Karl" }),
    ]);
    const renamed =
      "- **Old Karl** (low): Who?\nOld Karl : king: me.\nKing Karl: No.\nThe King: No.\nAda: King!";
    expect(s.scene.typed).toBe(renamed);
    expect(s.past).toHaveLength(1);
    const back = after([doc.undone()], s);
    expect(back.scene).toEqual({ ...NEW_SCENE, typed });
    expect(after([doc.redone()], back).scene).toEqual(s.scene);
    // One writing is one step, whatever it was called on the way.
    const goesOn = true as const;
    const on = after(
      [
        doc.actorRenamed({ actorId: "king", name: "Ada", goesOn }),
        doc.actorRenamed({ actorId: "king", name: "Karl", goesOn }),
      ],
      s,
    );
    expect(on.scene.typed).toBe(renamed.replaceAll("Old Karl", "Karl"));
    expect(after([doc.undone()], on).scene.typed).toBe(typed);
  });

  it("keeps the old name where the new one makes it too long to be stored", () => {
    // Why this test matters: a file with a longer one is read without it, and
    // all that was typed is gone.
    const typed = "King:\n".repeat(MOST_TYPED / 6);
    const s = after([
      doc.textTyped(typed),
      doc.actorRenamed({ actorId: "king", name: "Old Karl" }),
    ]);
    expect(names(s)[0]).toBe("Old Karl");
    expect(s.scene.typed === typed).toBe(true);
  });

  it("gets the old name back with an undo, also when it was typed on", () => {
    const s = after([
      doc.textTyped("King: Who?"),
      doc.actorRenamed({ actorId: "king", name: "Karl" }),
      doc.textTyped("Karl: Who are you?"),
      doc.undone(),
    ]);
    expect(names(s)[0]).toBe("King");
    expect(s.scene.typed).toBe("King: Who are you?");
  });

  it("is in the file, and makes a play one that is not new", () => {
    const { scene } = after([doc.textTyped("Ada: Me.")]);
    const facts = { playId: "p", recorded: new Map<string, number>() };
    const file: unknown = JSON.parse(playText(scene, facts));
    expect(playIn(file, () => undefined).scene).toEqual(scene);
    const s = after([doc.textTyped("Ada: Me.")]);
    expect(after([doc.castEmptied()], s)).toBe(s);
  });

  it("counts as something in the play, and as a change since the last copy", () => {
    // Why this test matters: a play that seems empty is deleted unasked, and
    // one that seems copied is deleted without a warning.
    const { scene } = after([doc.textTyped("Ada: Me.")]);
    expect(hasCastOrScript(scene)).toBe(true);
    expect(contentMark(scene, [])).not.toBe(contentMark(NEW_SCENE, []));
  });

  it("is left out of a file when it is none, and that is told", () => {
    const left: string[] = [];
    const scene = parseTheaterScene({ ...NEW_SCENE, typed: 7 }, (where) =>
      left.push(where),
    );
    expect(scene).toEqual(NEW_SCENE);
    expect(left).toEqual(["typed text"]);
  });
});
