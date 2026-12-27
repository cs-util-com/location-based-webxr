// Tests for the slate's takes per section and character.
import { describe, expect, it } from "vitest";

import { createBoard } from "./board.js";

const take = (id, lengthS = 4) => ({ id, lengthS, startS: 0 });

describe("the takes on the slate", () => {
  it("never gives a number twice, also after a drop", () => {
    // Why this test matters: "take 2" said aloud must mean one take only.
    const board = createBoard();
    board.add(1, "king", take("a"), { struck: true });
    expect(board.best(1, "king")).toBeNull();
    expect(board.add(1, "king", take("b"))).toBe(2);
    expect(board.nextNumber(1, "king")).toBe(3);
    expect(board.nextNumber(2, "king")).toBe(1);
  });

  it("undoes a deletion completely, unless another take was chosen since", () => {
    // Why this test matters: an undo that leaves another take in use loses the
    // person's choice, one that overrides a later choice loses that one.
    const board = createBoard();
    for (const id of ["a", "b", "c"]) board.add(1, "king", take(id));
    board.use(1, "king", 1);
    board.remove(1, "king", 1);
    expect(board.best(1, "king")).toBe(3);
    board.restore(1, "king", 1);
    expect(board.best(1, "king")).toBe(1);
    board.remove(1, "king", 1);
    board.use(1, "king", 2);
    board.restore(1, "king", 1);
    expect(board.best(1, "king")).toBe(2);
  });

  it("uses a first take that was struck at once, when it is brought back", () => {
    // Why this test matters: it was never in use before, and without this the
    // person sees their only take back on the slate but not in the play.
    const board = createBoard();
    board.add(1, "king", take("a"), { struck: true });
    board.restore(1, "king", 1);
    expect(board.best(1, "king")).toBe(1);
  });

  it("has nobody to play along once the only take is struck, and brings it back", () => {
    // Why this test matters: a struck take must not act, nor be exported.
    const board = createBoard();
    board.add(1, "king", take("a"));
    board.remove(1, "king", 1);
    expect(board.cut(1)).toEqual([]);
    expect(board.roles()).toEqual([]);
    expect(() => board.use(1, "king", 1)).toThrow("struck");
    board.restore(1, "king", 1);
    expect(board.cut(1).map((c) => c.role)).toEqual(["king"]);
    expect(board.cut(1, "king")).toEqual([]);
  });

  it("plays the used takes section after section, past an empty one", () => {
    // Why this test matters: a section starts when the longest take before it
    // has ended; an empty section must not leave a gap.
    const board = createBoard();
    board.add(1, "king", take("a", 9));
    board.add(1, "king", take("a2", 5));
    board.add(1, "jester", take("b", 7));
    board.add(3, "jester", take("c", 4));
    const { takes, lengthS } = board.play();
    expect(takes.map((t) => [t.id, t.startS, t.untilS])).toEqual([
      ["a2", 0, 7],
      ["b", 0, 7],
      ["c", 7, 11],
    ]);
    expect(lengthS).toBe(11);
  });
});
