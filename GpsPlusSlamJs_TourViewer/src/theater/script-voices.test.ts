/**
 * Which recording is the voice of a line. A wrong one would let a figure say
 * something else than the text shows, or nothing at all.
 */

import { describe, expect, it } from "vitest";
import type { SpokenLine } from "./play-script";
import { secondsByLine, voicesOf, type TakeOfLines } from "./script-voices";

const said = (lineId: string, fromS: number, toS: number): SpokenLine => ({
  ...{ lineId, fromS, toS, words: "Hm.", by: "tap" },
});
const take = (
  takeId: string,
  startS: number,
  lengthS: number,
  lines?: readonly SpokenLine[],
): TakeOfLines => ({
  ...{ takeId, actorId: "v", startS, lengthS },
  ...(lines && { lines }),
});

describe("the voice of a line", () => {
  // Why this test matters: the page waits for so long, and a length of the
  // recording instead of the scene would let a rest inside a line be missing.
  it("lies where its take plays it, with the rests in it", () => {
    const one = {
      ...take("a", 10, 9, [said("1", 3, 6)]),
      ...{ fromS: 1, pauses: [{ fromS: 4, toS: 5, lengthS: 3 }] },
    };
    const voices = voicesOf([one]);
    expect(voices.get("1")).toEqual({
      ...{ take: one, fromS: 3, toS: 6, atS: 12, lengthS: 5 },
    });
    expect(secondsByLine(voices)).toEqual({ "1": 5 });
  });

  // Why this test matters: a take that another one cut does not say the lines
  // behind the cut any more. They would be waited for and nobody would speak.
  it("ends where its take is cut", () => {
    const lines = [said("1", 0, 2), said("2", 3, 6), said("3", 7, 9)];
    const voices = voicesOf([take("a", 0, 4, lines)]);
    expect([...voices.keys()]).toEqual(["1", "2"]);
    expect(voices.get("2")).toMatchObject({ fromS: 3, toS: 4, lengthS: 1 });
  });

  // Why this test matters: two recordings of one line would both be placed at
  // the moment of the line, one over the other.
  it("is the last one in the play, whatever the order of the takes", () => {
    const early = take("a", 0, 3, [said("1", 0, 2)]);
    const late = take("b", 5, 3, [said("1", 1, 2)]);
    for (const takes of [
      [early, late],
      [late, early],
    ]) {
      expect(voicesOf(takes).get("1")?.take).toBe(late);
    }
  });

  // Why this test matters: an improvised take has no lines and says none.
  it("is none in a take without lines", () => {
    expect(voicesOf([take("a", 0, 3)]).size).toBe(0);
  });
});
