/**
 * Why these tests matter: a person deletes a scene because the page says that
 * there is a copy of it. A change after that copy must not be hidden, and a
 * scene that is only read again must not look changed.
 */
import { describe, expect, it } from "vitest";
import { withTake } from "../test-support/theater-bed";
import { NEW_SCENE, type NewTake } from "../theater-document";
import { contentMark, lastCopyIn } from "./last-copy";

const TAKE: NewTake = {
  ...{ takeId: "a", actorId: "king", startS: 0, lengthS: 3 },
  againId: null,
};
const SCENE = withTake(NEW_SCENE, TAKE);

describe("the mark of what a copy holds", () => {
  it("is another one after every change that a copy would hold", () => {
    const [king, ...others] = SCENE.actors;
    const louder = { ...king!, base: { shift: [1, 0, 0], turn: 0, size: 2 } };
    const marks = [
      contentMark(NEW_SCENE, []),
      contentMark(SCENE, []),
      contentMark(SCENE, ["b"]),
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

  it("does not hear of the bin, nor of the order in which a file has it", () => {
    const binned = withTake(SCENE, { ...TAKE, takeId: "b" }, "deleted");
    expect(contentMark(binned, [])).toBe(contentMark(SCENE, []));
    const turned = {
      ...SCENE,
      takes: SCENE.takes.map((take) =>
        Object.fromEntries(Object.entries(take).reverse()),
      ),
    } as unknown as typeof SCENE;
    expect(contentMark(turned, ["c", "b"])).toBe(
      contentMark(SCENE, ["b", "c"]),
    );
  });

  // Why this test matters: after a page that is new was loaded, every copy
  // that was saved before would look as if it lacked something.
  it("is the one that a page of before gave to the same scene", () => {
    const next = { ...TAKE, takeId: "b", startS: 3, continuesId: "a" };
    const old = withTake(SCENE, next);
    const mark = contentMark(old, ["c"]);
    expect(mark).toBe("b835b7c8e1397c98-404");
    const takenOver = withTake(SCENE, { ...next, leftAtS: 3 });
    expect(contentMark(takenOver, ["c"])).toBe(mark);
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
