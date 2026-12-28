/**
 * Why these tests matter: a line that was changed after it was spoken is heard
 * with the old words. A mark that is missing hides that, and one for a comma
 * sends somebody to say a line again that sounds the same.
 */
import { expect, it } from "vitest";
import type { TheaterScene } from "../theater-document";
import { spokenOtherwise } from "./script-changes";

const spoken = (lineId: string, words: string) => ({
  ...{ lineId, words, fromS: 0, toS: 1, by: "tap" as const },
});
const take = (
  takeId: string,
  status: "kept" | "deleted",
  ...lines: ReturnType<typeof spoken>[]
) => ({
  ...{ takeId, actorId: "king", startS: 0, lengthS: 2, againId: null },
  ...{ status, lines },
});
const scene = (...takes: TheaterScene["takes"]): TheaterScene => ({
  actors: [],
  takes,
  parts: [
    {
      lines: ["Who is there?", "It’s me!", "Go."].map((text, i) => ({
        ...{ id: `${i}`, actorId: "king", text },
      })),
    },
  ],
});

it("names the lines whose words are others now", () => {
  const { lines } = take("a", "kept", spoken("0", "Who's there?"));
  expect([...spokenOtherwise(scene(take("a", "kept", ...lines)))]).toEqual([
    "0",
  ]);
});

it("hears no difference in signs, capitals and spaces", () => {
  const one = take(
    ...(["a", "kept"] as const),
    ...[spoken("0", "who  is there"), spoken("1", "It's me")],
  );
  expect(spokenOtherwise(scene(one)).size).toBe(0);
});

it("looks only at takes that play, and at lines that are there", () => {
  const one = take("a", "deleted", spoken("0", "Hm."));
  const two = take("b", "kept", spoken("gone", "Hm."));
  expect(spokenOtherwise(scene(one, two)).size).toBe(0);
});
