// Tests for the pure parts of the split-sheet rig: where a figure's
// silhouette is cut into head and body, how far a card is shown turned, and
// what the back of a front picture looks like.
import { describe, expect, it } from "vitest";

import { backOf, findNeck, shownTurn } from "./rig.js";

const RAD = Math.PI / 180;

/** An RGBA picture whose row `y` is opaque on every `[from, to)` that
 *  `runs(y)` lists, in the colour `colour(x, y)`. */
function picture(width, height, runs, colour = () => [200, 100, 50]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (const [from, to] of runs(y)) {
      for (let x = from; x < to; x++) data.set([...colour(x, y), 255], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

/** Head to row 60, neck to row 70, body to row 200, around column `x`. */
const person = (x) => (y) => {
  if (y < 5) return [];
  if (y < 60) return [[x - 20, x + 20]];
  if (y < 70) return [[x - 6, x + 6]];
  return [[x - 35, x + 35]];
};

describe("findNeck", () => {
  // Why this test matters: a cut above the neck leaves a chin on the body,
  // and neck left on the head swings out as a second one beside the body's.
  it("cuts inside the neck, in its upper half", () => {
    const neck = findNeck(picture(100, 200, person(50)));
    expect(neck.found).toBe(true);
    expect(neck.row).toBeGreaterThan(60);
    expect(neck.row).toBeLessThan(65);
    expect([neck.left, neck.right]).toEqual([44, 56]);
  });

  // Why this test matters: nothing says that a figure stands in the middle
  // of its cell or fills it, and the head must turn about its own neck.
  it("finds the neck of a small figure away from the middle", () => {
    const neck = findNeck(picture(200, 400, (y) => (y < 200 ? [] : person(140)(y - 200))));
    expect(neck.found).toBe(true);
    expect(neck.row).toBeGreaterThan(260);
    expect(neck.row).toBeLessThan(265);
    expect((neck.left + neck.right) / 2).toBe(140);
  });

  // Why this test matters: a raised hand beside the neck widens the whole
  // row, so only the part that belongs to the head may be measured.
  it("is not misled by a raised hand beside the head", () => {
    const hand = (y) => (y >= 40 && y < 70 ? [[90, 100]] : []);
    const neck = findNeck(picture(100, 200, (y) => [...person(50)(y), ...hand(y)]));
    expect([neck.found, neck.left, neck.right]).toEqual([true, 44, 56]);
  });

  // Why this test matters: the runs of a row come from left to right, so a
  // hand on the left is the first one, and the head's must still be chosen.
  it("is not misled by a raised hand on the left either", () => {
    const hand = (y) => (y >= 40 && y < 70 ? [[0, 10]] : []);
    const neck = findNeck(picture(100, 200, (y) => [...hand(y), ...person(50)(y)]));
    expect([neck.found, neck.left, neck.right]).toEqual([true, 44, 56]);
  });

  // Why this test matters: a figure without a neck still needs a head that
  // moves, and a page can only say so when it is told.
  it("falls back to a third of the figure, and says so, without a neck", () => {
    const neck = findNeck(picture(100, 300, () => [[20, 80]]));
    expect(neck.found).toBe(false);
    expect(neck.row).toBe(100);
  });

  // Why this test matters: an empty cell must not crash the stage.
  it("reports an empty picture as not found", () => {
    expect(findNeck(picture(10, 10, () => [])).found).toBe(false);
  });
});

describe("shownTurn", () => {
  // Why this test matters: from the front and from behind the card has to
  // stand square to the viewer, and left must stay left.
  it("keeps front and back, and is odd", () => {
    expect(shownTurn(0)).toBe(0);
    expect(shownTurn(Math.PI)).toBeCloseTo(Math.PI, 9);
    for (let d = 5; d < 180; d += 5) {
      expect(shownTurn(-d * RAD)).toBeCloseTo(-shownTurn(d * RAD), 9);
    }
  });

  // Why this test matters: edge-on is where a flat figure vanishes. Seen
  // from the side it must stay wide, and only a short way round may be thin.
  it("never goes backwards and is thin for less than 20 degrees of turn", () => {
    let last = 0;
    let thin = 0;
    for (let d = 1; d <= 180; d++) {
      const shown = shownTurn(d * RAD);
      expect(shown).toBeGreaterThan(last);
      last = shown;
      if (Math.abs(Math.cos(shown)) < 0.6) thin++;
    }
    expect(thin).toBeLessThan(20);
    expect(Math.cos(shownTurn(90 * RAD))).toBeGreaterThan(0.7);
  });
});

describe("backOf", () => {
  // Why this test matters: the back must not show the face, and must keep the
  // colours of the hair or robe at the outline, mirrored to the other side.
  it("paints the outline's colours over what is inside", () => {
    const face = (x) => (x >= 40 && x < 60 ? [255, 0, 0] : x < 50 ? [10, 20, 30] : [90, 80, 70]);
    const back = backOf(picture(100, 100, () => [[10, 90]], face));
    const at = (x) => [...back.data.slice((50 * 100 + x) * 4, (50 * 100 + x) * 4 + 4)];
    expect(at(88)).toEqual([10, 20, 30, 255]);
    expect(at(11)).toEqual([90, 80, 70, 255]);
    expect(at(50)[0]).toBeLessThan(100);
    expect(at(5)[3]).toBe(0);
  });

  // Why this test matters: a hand or a moustache that meets the outline would
  // run across the whole back as a bar, but shoes belong on the back too.
  it("leaves out what interrupts one colour, and keeps the colour at an end", () => {
    const lined = (_, y) => (y >= 40 && y < 55 ? [0, 0, 0] : y < 85 ? [200, 150, 100] : [20, 30, 90]);
    const back = backOf(picture(200, 100, () => [[10, 190]], lined));
    const at = (y) => [...back.data.slice((y * 200 + 100) * 4, (y * 200 + 100) * 4 + 3)];
    expect(at(48)).toEqual([200, 150, 100]);
    expect(at(95)).toEqual([20, 30, 90]);
  });
});
