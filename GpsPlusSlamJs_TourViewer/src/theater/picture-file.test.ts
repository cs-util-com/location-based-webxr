/**
 * Why these tests matter: a play can come from anybody, and its pictures with
 * it. One that says it is as large as a wall makes a phone run out of memory
 * when it is decoded, so it has to be told before.
 */
import { describe, expect, it } from "vitest";
import { pngBlob } from "../test-support/png-blob";
import {
  LARGEST_PICTURE,
  MOST_DOTS,
  picturesIn,
  whyNoPicture,
} from "./picture-file";

const ONE = {};
const THREE = { hasMouths: true } as const;
const FOUR = { hasMouths: true, hasBack: true } as const;

describe("the picture file of a figure", () => {
  it("is one picture, or up to four side by side", async () => {
    expect([ONE, THREE, FOUR, { hasBack: true }].map(picturesIn)).toEqual([
      ...[1, 3, 4, 2],
    ]);
    for (const [figure, width, height] of [
      [ONE, MOST_DOTS, MOST_DOTS],
      [ONE, 1, 1],
      [THREE, 3 * MOST_DOTS, MOST_DOTS],
      [THREE, 3, 1],
      [FOUR, 4 * MOST_DOTS, MOST_DOTS],
    ] as const) {
      expect(await whyNoPicture(pngBlob(width, height), figure)).toBeNull();
    }
  });

  it.each([
    ["wider than one picture", pngBlob(MOST_DOTS + 1, 1), ONE],
    ["higher than one", pngBlob(1, MOST_DOTS + 1), ONE],
    ["wider than three", pngBlob(3 * MOST_DOTS + 3, 1), THREE],
    ["as large as a wall", pngBlob(60_000, 60_000), THREE],
  ])("is none when it is %s", async (_, file, figure) => {
    expect(await whyNoPicture(file, figure)).toBe("too many dots");
  });

  it("is none when it would be cut through a figure", async () => {
    const why = await whyNoPicture(pngBlob(4, 4), THREE);
    expect(why).toMatch(/not as many/);
    // Four pictures that are said to be three.
    const four = await whyNoPicture(pngBlob(4 * 512, 1024), THREE);
    expect(four).toMatch(/not as many/);
  });

  it("is none when it is too heavy, or something else", async () => {
    const whole = pngBlob(4, 4);
    const heavy = new Blob([whole, new Uint8Array(LARGEST_PICTURE)]);
    expect(await whyNoPicture(heavy, ONE)).toBe("too large");
    const jpeg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])]);
    for (const other of [new Blob([]), new Blob(["<svg/>"]), jpeg]) {
      expect(await whyNoPicture(other, ONE)).toBe("no PNG");
    }
    // Its beginning is what the size is read from.
    expect(await whyNoPicture(whole.slice(0, 20), ONE)).toBe("no PNG");
  });
});
