import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { bordersOf, moveBorder, planOf } from "./playback.js";

const own = (index, fromS, toS) => ({ index, role: "own", fromS, toS });
const other = (index, fromS, toS, role = "voiced") => ({ index, role, fromS, toS });
const LINES = [{}, {}, {}, { cutsIn: true }];
const TAKE = [own(0, 10, 13), other(1, 14, 16), own(2, 17, 20), other(3, 19.3, 21)];

describe("playing the scene from the recording", () => {
  // Why this test matters: the waits, the taps and the dropped tries of the
  // recording must not be in the scene that is heard.
  it("puts the lines one after the other, without the waits between them", () => {
    const { blocks, lengthS } = planOf(TAKE, LINES);
    expect(blocks.map((b) => b.index)).toEqual([0, 1, 2, 3]);
    expect(blocks[0]).toMatchObject({ atS: 0, lengthS: 3, fromS: 10 });
    expect(blocks[1].atS - 3).toBeGreaterThan(0);
    expect(blocks[1].atS - 3).toBeLessThan(0.6);
    expect(lengthS).toBeCloseTo(blocks[3].atS + blocks[3].lengthS);
  });

  it("keeps a line that falls into another one falling into it", () => {
    const { blocks } = planOf(TAKE, LINES);
    expect(blocks[3].atS).toBeLessThan(blocks[2].atS + blocks[2].lengthS);
  });
});

describe("dragging a border", () => {
  it("moves the start or the end of one own line", () => {
    expect(moveBorder(TAKE, 0, "toS", 12.2, 30)[0]).toMatchObject({ fromS: 10, toS: 12.2 });
    expect(moveBorder(TAKE, 2, "fromS", 16.5, 30)[2]).toMatchObject({ fromS: 16.5, toS: 20 });
  });

  // Why this test matters: a finger slides past the end; the line must stay
  // one that can be heard, inside the recording and out of its neighbours.
  it("keeps every line in order, whatever the finger does", () => {
    const edge = fc.constantFrom("fromS", "toS");
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.constantFrom(0, 2), edge, fc.double({ min: -5, max: 50, noNaN: true }))), (drags) => {
        const take = drags.reduce((t, [index, which, toS]) => moveBorder(t, index, which, toS, 30), TAKE);
        const [a, b] = [take[0], take[2]];
        for (const line of [a, b]) expect(line.toS - line.fromS).toBeGreaterThan(0.25);
        expect(a.fromS).toBeGreaterThanOrEqual(0);
        expect(b.fromS).toBeGreaterThanOrEqual(a.toS);
        expect(b.toS).toBeLessThanOrEqual(30);
        expect(take[1]).toEqual(TAKE[1]);
      }),
    );
  });

  it("says how far each border may go", () => {
    expect(bordersOf(TAKE, 2, 30)).toEqual({ least: 13, most: 30 });
    expect(bordersOf(TAKE, 0, 30)).toEqual({ least: 0, most: 17 });
  });
});
