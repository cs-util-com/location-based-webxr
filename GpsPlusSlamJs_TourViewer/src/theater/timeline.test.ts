/** Why these tests matter: the strip is the only place that tells where in
 *  the scene a take will start. */
import { describe, expect, it } from "vitest";
import { clock, sceneLengthS, snap, stripLengthS } from "./timeline";

const TAKES = [
  { startS: 0, lengthS: 12 },
  { startS: 15, lengthS: 4 },
];

describe("the scene's time", () => {
  it("ends with the take that ends last", () => {
    expect(sceneLengthS(TAKES)).toBe(19);
    expect(sceneLengthS([])).toBe(0);
  });

  it.each([
    [0, "0:00"],
    [9.99, "0:09"],
    [65, "1:05"],
    [180, "3:00"],
  ])("reads %d as %s", (s, text) => expect(clock(s)).toBe(text));

  it.each([
    [0, 20],
    [16, 20],
    [16.1, 30],
    [180, 190],
  ])("has room behind second %d", (lastS, shown) =>
    expect(stripLengthS(lastS)).toBe(shown),
  );

  it("stays at the edges of takes for a finger that is near", () => {
    expect(snap(TAKES, 12.3, 0.5)).toBe(12);
    expect(snap(TAKES, 14.8, 0.5)).toBe(15);
    expect(snap(TAKES, 13.4, 0.5)).toBe(13.4);
    expect(snap(TAKES, 0.2, 0.5)).toBe(0);
    expect(snap([], -3, 0.5)).toBe(0);
  });

  it("stays at a pin exactly, for that is where it can be changed", () => {
    const pin = 7.123456789;
    expect(snap(TAKES, 7, 0.5, [pin, 7.4])).toBe(pin);
    expect(snap(TAKES, 12.1, 0.5, [11.7])).toBe(12);
  });
});
