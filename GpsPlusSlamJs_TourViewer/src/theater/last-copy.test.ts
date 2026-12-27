/**
 * Why these tests matter: a person deletes a scene because the page says that
 * there is a copy of it. A change after that copy must not be hidden, and a
 * scene that is only read again must not look changed.
 */
import { describe, expect, it } from "vitest";
import { withTake } from "../test-support/theater-bed";
import { NEW_SCENE, type NewTake, type Pin } from "../theater-document";
import { contentMark, lastCopyIn } from "./last-copy";

const TAKE: NewTake = {
  ...{ takeId: "a", actorId: "king", startS: 0, lengthS: 3 },
  againId: null,
};
const SCENE = withTake(NEW_SCENE, TAKE);
const OTHER: NewTake = { ...TAKE, takeId: "b" };

describe("the mark of what a copy holds", () => {
  it("is another one after every change that a copy would hold", () => {
    const [king, ...others] = SCENE.actors;
    const louder = { ...king!, base: { shift: [1, 0, 0], turn: 0, size: 2 } };
    const marks = [
      contentMark(NEW_SCENE, []),
      contentMark(SCENE, []),
      contentMark(SCENE, [OTHER]),
      contentMark(SCENE, [{ ...OTHER, startS: 1 }]),
      contentMark(SCENE, [{ ...OTHER, fromS: 1 }]),
      contentMark(SCENE, [
        { ...OTHER, pauses: [{ fromS: 1, toS: 2, lengthS: 0.5 }] },
      ]),
      contentMark({ ...SCENE, name: "The nut" }, []),
      contentMark(withTake(NEW_SCENE, { ...TAKE, lengthS: 2 }), []),
      contentMark(withTake(SCENE, { ...TAKE, takeId: "b" }), []),
      contentMark({ ...SCENE, parts: [{ lines: [] }] }, []),
      contentMark(
        { ...SCENE, actors: [louder, ...others] } as typeof SCENE,
        [],
      ),
    ];
    expect(new Set(marks).size).toBe(marks.length);
  });

  // Why this test matters: a copy shows the figure as it was drawn then. One
  // that only an undo could bring back is in none.
  it("is another one after a change of a figure that somebody is drawn as", () => {
    const drawn = {
      ...{ figureId: "ada", heightM: 1.2, crownTop: 0.1, neck: 0.3 },
    };
    const king = { ...SCENE.actors[0]!, libraryId: "own:ada" };
    const actors = [king, ...SCENE.actors.slice(1)];
    const marks = [
      contentMark({ ...SCENE, actors }, []),
      contentMark({ ...SCENE, actors, figures: [drawn] }, []),
      contentMark(
        { ...SCENE, actors, figures: [{ ...drawn, heightM: 2 }] },
        [],
      ),
    ];
    expect(new Set(marks).size).toBe(marks.length);
    expect(contentMark({ ...SCENE, figures: [drawn] }, [])).toBe(
      contentMark(SCENE, []),
    );
  });

  // Why this test matters: a take that was kept, pinned, deleted and brought
  // back waits with its pins. A copy from before the pins does not have them.
  it("is another one after a change of what a take that waits holds", () => {
    const pin: Pin = {
      ...{ atS: 1, shift: [0, 0, 0], turn: 0, size: 1, nod: 0, roll: 0 },
      lookAt: null,
    };
    const line = { lineId: "one", fromS: 1, toS: 2, words: "A nut" };
    const held: Partial<NewTake>[] = [
      {},
      { pins: [pin] },
      { pins: [{ ...pin, atS: 2 }] },
      { lines: [{ ...line, by: "tap" }] },
    ];
    const marks = held.map((it) => contentMark(SCENE, [{ ...OTHER, ...it }]));
    expect(new Set(marks).size).toBe(marks.length);
  });

  it("does not hear of the bin, nor of the order in which a file has it", () => {
    const binned = withTake(SCENE, { ...TAKE, takeId: "b" }, "deleted");
    expect(contentMark(binned, [])).toBe(contentMark(SCENE, []));
    const turned = {
      ...SCENE,
      takes: SCENE.takes.map((take) =>
        Object.fromEntries(Object.entries(take).reverse()),
      ),
    } as unknown as typeof SCENE;
    const third = { ...OTHER, takeId: "c" };
    expect(contentMark(turned, [third, OTHER])).toBe(
      contentMark(SCENE, [{ ...OTHER, fromS: 0 }, third]),
    );
  });

  // Why this test matters: a second that was stored as the end of a clip comes
  // back with another last digit. That is no change after the copy.
  it("does not hear of the last digits of a sum", () => {
    const at = (lengthS: number) => ({ ...TAKE, lengthS });
    expect(0.1 + 0.2).not.toBe(0.3);
    expect(
      contentMark(withTake(NEW_SCENE, at(0.1 + 0.2)), [at(0.1 + 0.2)]),
    ).toBe(contentMark(withTake(NEW_SCENE, at(0.3)), [at(0.3)]));
  });
});

describe("a note about a copy", () => {
  it("is read as it was written, and is none when it says nothing", () => {
    const note = { atMs: 5, of: "x" };
    expect(lastCopyIn(JSON.stringify(note))).toEqual(note);
    const nonsense = ["", "null", "7", "{", `{"atMs":"5","of":"x"}`];
    for (const text of [...nonsense, `{"atMs":1e99,"of":"x"}`, `{"atMs":5}`]) {
      expect(lastCopyIn(text)).toBeNull();
    }
  });
});
