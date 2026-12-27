/**
 * What is said here is all a person knows before they act for minutes. A take
 * that ends in the middle of the play, or a partner who says nothing, must not
 * be a surprise.
 */

import { describe, expect, it } from "vitest";
import {
  NEW_SCENE,
  type NewTake,
  type TheaterScene,
} from "../theater-document";
import { textMatch, textReady } from "./script-ready";

const LONGEST_S = 180;
/** A line that takes about `s` seconds. */
const lasting = (s: number) =>
  Array.from({ length: 2 * s }, () => "la la").join(" ");
const sceneOf = (
  lines: readonly (readonly [string, string])[],
  takes: readonly Partial<NewTake>[] = [],
): TheaterScene => ({
  ...NEW_SCENE,
  parts: [
    {
      lines: lines.map(([actorId, text], i) => ({
        id: `l${i}`,
        actorId,
        text,
      })),
    },
  ],
  takes: takes.map((take, i) => ({
    ...{ takeId: `t${i}`, actorId: "king", startS: 2, lengthS: 9 },
    ...{ againId: null, status: "kept" as const, ...take },
  })),
});
const TALK = [
  ["king", "Who is there?"],
  ["jester", "Me."],
  ["king", "Oh."],
] as const;
const said = (...spans: [number, number][]) => ({
  t0: spans.map(([fromS, toS]) => ({ fromS, toS })),
});

describe("what is said before a take with the text", () => {
  // Why this test matters: without a text nothing may be said of one.
  it("is nothing for somebody without a line", () => {
    expect(textReady(NEW_SCENE, "king", {}, LONGEST_S)).toBeNull();
    expect(textReady(sceneOf(TALK), "squirrel", {}, LONGEST_S)).toBeNull();
  });

  // Why this test matters: the longest take is no secret that ends the play.
  it("tells when the text will not fit, and where the take will end", () => {
    const scene = sceneOf([
      ["king", "The first of all the lines that I have"],
      ["jester", lasting(200)],
      ["king", "Too late."],
    ]);
    const ready = textReady(scene, "king", {}, LONGEST_S)!;
    expect(ready.text).toMatch(
      /^The text takes about \d:\d\d, and a take is 3 minutes at most\./,
    );
    expect(ready.text).toContain("“The first of all the lines…”");
    expect(ready.lengthS).toBe(LONGEST_S);
    const none = textReady(scene, "jester", {}, LONGEST_S)!;
    expect(none.text).toContain("Probably none of your lines fits in it.");
    expect(textReady(sceneOf(TALK), "king", {}, LONGEST_S)!.text).toMatch(
      /^The text runs along, about 0:0\d\.$/,
    );
  });

  // Why this test matters: a partner who was acted without the text cannot
  // answer. The person would wait for a voice that never comes.
  it("names who stays silent, and offers to look at their lines", () => {
    const scene = sceneOf(TALK, [{}]);
    const two = textReady(scene, "jester", said([1, 2], [4, 5]), LONGEST_S)!;
    expect(two.text).toContain(
      "The King was recorded without the text and stays silent in this take.",
    );
    expect(two.matchId).toBe("king");
    // One speech for two lines: nobody knows which it is.
    const one = textReady(scene, "jester", said([1, 2]), LONGEST_S)!;
    expect(one.text).toContain("stays silent");
    expect(one.matchId).toBeNull();
  });
});

describe("a recording beside the lines it could be", () => {
  // Why this test matters: whoever checks it hears each speech where the row
  // says it is.
  it("gives each line with its second of the scene", () => {
    const scene = sceneOf(TALK, [{}]);
    const match = textMatch(scene, "jester", "king", said([1, 2], [4, 5]))!;
    expect(match).toMatchObject({ takeId: "t0", name: "The King" });
    expect(match.rows).toEqual([
      { atS: 3, at: "0:03", words: "Who is there?" },
      { atS: 6, at: "0:06", words: "Oh." },
    ]);
    expect(textMatch(scene, "jester", "king", said([1, 2]))).toBeNull();
    expect(textMatch(scene, "jester", "squirrel", {})).toBeNull();
  });
});
