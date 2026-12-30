import { describe, expect, it } from "vitest";

import { bottomSizesOf } from "./character-record.js";
import { bottomToSave } from "./maker-bottom.js";
import { blankImage } from "./rgba-image.js";

const row = () => {
  const frames = [1, 2, 3, 4].map((n) => {
    const frame = blankImage(2, 2);
    frame.data.fill(n);
    return frame;
  });
  return { frames, sizes: [1, 1, 0.8, 1] };
};

// Why these tests matter: a drawing that the author threw out and that is
// saved all the same turns up in a play, where nobody can take it away.
describe("what is saved of a lower row", () => {
  it("is every drawing but those that were left out", () => {
    const bottom = row();
    const saved = bottomToSave(bottom, [0, 3])!;
    expect(saved.sizes).toEqual([null, 1, 0.8, null]);
    expect(saved.frames[1]).toBe(bottom.frames[1]);
    expect(saved.frames[0]!.data.every((n) => n === 0)).toBe(true);
    expect(bottomSizesOf(saved.sizes)).toEqual(saved.sizes);
  });

  // Why this test matters: the author may leave out as many of the eight
  // drawings below as the row has, and the back must not go with them.
  it("is the whole row when only drawings below it were left out", () => {
    const bottom = row();
    expect(bottomToSave(bottom, [4, 5, 6, 7])).toEqual(bottom);
  });

  it("is nothing without a row, or with nothing of it", () => {
    expect(bottomToSave(undefined, [])).toBeNull();
    expect(bottomToSave(row(), [2, 1, 0, 3])).toBeNull();
  });
});
