/**
 * Why these tests matter: a take that was acted with the text and the moments
 * at which the others spoke in it are one thing. Kept apart, a figure answers
 * before it was asked, and an undo leaves a play that nobody ever acted.
 */
import { describe, expect, it } from "vitest";
import {
  NEW_SCENE,
  parseTheaterScene,
  sceneToStore,
  takesBeside,
  takesToEdit,
  theaterDocumentActions as doc,
  theaterDocumentReducer,
  type NewTake,
  type TheaterDocumentState,
} from "./theater-document";
import type { SpokenLine } from "./theater/play-script";

type Action = Parameters<typeof theaterDocumentReducer>[1];
const after = (
  actions: readonly Action[],
  from: TheaterDocumentState = {
    ...{ scene: NEW_SCENE, draft: null, past: [], future: [] },
  },
): TheaterDocumentState => actions.reduce(theaterDocumentReducer, from);
const said = (lineId: string, fromS: number, toS: number): SpokenLine => ({
  ...{ lineId, fromS, toS, words: "Hm.", by: "tap" },
});
const TEXT = [
  {
    lines: ["king", "jester", "king", "jester"].map((actorId, i) => ({
      ...{ id: `${i}`, actorId, text: "Hm." },
    })),
  },
];
const jesters: NewTake = {
  ...{ takeId: "j", actorId: "jester", startS: 1, lengthS: 5, againId: null },
  lines: [said("1", 0, 2), said("3", 3, 5)],
};
const kings: NewTake = {
  ...{ takeId: "k", actorId: "king", startS: 0, lengthS: 9, againId: null },
  ...{ fromS: 0.5, pauses: [{ fromS: 2, toS: 7, lengthS: 0.4 }] },
  lines: [said("0", 0.5, 2), said("2", 12.5, 14.1)],
};
const HEARD: TheaterDocumentState = after([
  doc.textSet({ parts: TEXT }),
  doc.takeRecorded(jesters),
  doc.takeKept({ takeId: "j" }),
]);
const waiting = after([doc.takeRecorded(kings)], HEARD);
const kept = after([doc.takeKept({ takeId: "k" })], waiting);
const timesOf = (s: TheaterDocumentState) =>
  s.scene.takes
    .filter((take) => take.status === "kept")
    .map(({ takeId, startS, lengthS, pauses }) => ({
      ...{ takeId, startS, lengthS, pauses },
    }));

describe("a take that was acted with the text", () => {
  // Why this test matters: the point of one step is that nothing is ever half
  // done, neither by an undo nor by a redo.
  it("comes with the new times of the others, and goes with them", () => {
    const jester = timesOf(kept).find(({ takeId }) => takeId === "j")!;
    expect(jester.startS).toBeCloseTo(1.9, 6);
    expect(kept.past).toHaveLength(HEARD.past.length + 1);
    expect(kept.past.at(-1)).toMatchObject({
      ...{ kind: "keep", times: [{ takeId: "j" }] },
    });
    const undone = after([doc.undone()], kept);
    expect(timesOf(undone)).toEqual(timesOf(HEARD));
    expect(timesOf(after([doc.redone()], undone))).toEqual(timesOf(kept));
  });

  // Why this test matters: a crash while the take waits must not leave the
  // others moved beside a take that is not there.
  it("moves nobody in what is stored while it waits", () => {
    expect(sceneToStore(waiting).takes).toEqual(HEARD.scene.takes);
    expect(waiting.scene).toEqual(HEARD.scene);
    const dropped = after([doc.takeDropped()], waiting);
    expect(timesOf(dropped)).toEqual(timesOf(HEARD));
  });

  // Why this test matters: somebody decides by what is played then. It has to
  // be the play that is kept.
  it("is seen among the others as it will be kept", () => {
    const seen = takesBeside(waiting);
    expect(seen).toMatchObject(
      timesOf(kept).filter(({ takeId }) => takeId === "j"),
    );
    expect(takesBeside(waiting)).toBe(seen);
    expect(takesToEdit(waiting).map(({ startS }) => startS)).toEqual([
      seen[0]!.startS,
      0,
    ]);
  });

  // Why this test matters: the scene is read from the disk with the next
  // visit, and one that cannot be read is lost.
  it("can be read again with the times of the others", () => {
    const stored = JSON.parse(JSON.stringify(kept.scene)) as unknown;
    expect(parseTheaterScene(stored)).toMatchObject({
      takes: kept.scene.takes,
    });
  });

  // Why this test matters: without a text nothing of this may happen, or every
  // play that was improvised changes with its next take.
  it("moves nobody when it has no lines", () => {
    const { lines: _none, ...improvised } = kings;
    const s = after(
      [doc.takeRecorded(improvised), doc.takeKept({ takeId: "k" })],
      HEARD,
    );
    expect(s.past.at(-1)).not.toHaveProperty("times");
    expect(timesOf(s)).toContainEqual(timesOf(HEARD)[0]);
  });
});

describe("the lines of an improvised take", () => {
  const { lines, ...improvised } = jesters;
  const before = after([
    doc.textSet({ parts: TEXT }),
    doc.takeRecorded(improvised),
    doc.takeKept({ takeId: "j" }),
  ]);
  const matched = after(
    [doc.linesMatched({ takeId: "j", lines: lines! })],
    before,
  );

  // Why this test matters: somebody says yes to pairs that are a guess. It has
  // to go back in one step, and the take must play as it was acted.
  it("are given in one step that changes nothing else of it", () => {
    expect(matched.scene.takes).toEqual([
      { ...before.scene.takes[0], lines: jesters.lines },
    ]);
    expect(matched.past.at(-1)?.kind).toBe("lines");
    const undone = after([doc.undone()], matched);
    expect(undone.scene).toEqual(before.scene);
    expect(after([doc.redone()], undone).scene).toEqual(matched.scene);
  });

  // Why this test matters: lines that were said by the text are the truth, and
  // a guess must not replace them.
  it("are not given to a take that has some, or that is not there", () => {
    for (const takeId of ["j", "nobody"]) {
      const again = doc.linesMatched({ takeId, lines: [said("3", 0, 1)] });
      expect(after([again], matched)).toBe(matched);
    }
  });

  // Why this test matters: an undo of a step whose take is gone for good would
  // fail, and with it every undo before it.
  it("leave no step behind when the files of the take are deleted", () => {
    const gone = after(
      [doc.takeDeleted({ takeId: "j" }), doc.takesPurged({ takeIds: ["j"] })],
      matched,
    );
    expect(gone.scene.takes).toEqual([]);
    let s = gone;
    while (s.past.length > 0) s = after([doc.undone()], s);
    expect(s.scene.takes).toEqual([]);
  });
});
