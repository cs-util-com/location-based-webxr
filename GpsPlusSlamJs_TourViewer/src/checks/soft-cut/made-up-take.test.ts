/**
 * Why these tests matter: the page is there to judge a cut by eye. A cut that
 * falls into a word, a take of another length or one that jumps by itself
 * would be found for the wrong reason.
 */
import { describe, expect, it } from "vitest";
import { measure } from "../../test-support/cut-measure";
import { characterOf } from "../../theater/characters";
import {
  AMOUNTS,
  oneTake,
  playedS,
  recordedSecond,
  takeWithRepeats,
  type MadeUpTake,
} from "./made-up-take";

const sizes = ["builtin:king", "builtin:squirrel"].map(
  (id) => characterOf(id).size,
);
const all = sizes.flatMap((size) =>
  AMOUNTS.map((amount) => takeWithRepeats(size, amount)),
);

/** How many sentences are heard. */
function sentences({ cuts, loudnessAt }: MadeUpTake, lengthS: number): number {
  let [count, silentS] = [0, 1];
  for (let s = 0; s < lengthS; s += 0.01) {
    const isLoud = loudnessAt(recordedSecond(cuts, s).takeS) > 0;
    if (isLoud && silentS > 0.1) count += 1;
    silentS = isLoud ? 0 : silentS + 0.01;
  }
  return count;
}

describe("the made-up recordings", () => {
  it("last about as long with three cuts as without any", () => {
    for (const size of sizes) expect(playedS(oneTake(size))).toBe(12);
    for (const take of all) {
      expect(take.cuts).toHaveLength(3);
      expect(playedS(take)).toBeGreaterThan(11.5);
      expect(playedS(take)).toBeLessThan(12.6);
    }
  });

  it("say four whole sentences each, and nothing at a cut", () => {
    for (const take of [...sizes.map(oneTake), ...all]) {
      expect(sentences(take, playedS(take))).toBe(4);
      for (const { fromS, toS } of take.cuts) {
        expect(take.loudnessAt(fromS)).toBe(0);
        expect(take.loudnessAt(toS)).toBe(0);
      }
    }
  });

  // Whoever finds a cut in the one take must be wrong.
  // The fastest that is made up is the way back by 150 degrees within a
  // second, which is cut out: slower than a fast nod (374 degrees a second).
  it("do not jump by themselves", () => {
    for (const take of [...sizes.map(oneTake), ...all]) {
      const { placedAt, lengthS } = take;
      const { speed, turnSpeed } = measure(placedAt, placedAt, 0, lengthS);
      expect(speed).toBeLessThan(1);
      expect(turnSpeed).toBeLessThan(374);
    }
  });
});

describe("recordedSecond", () => {
  it("leaves out what was cut", () => {
    const cuts = [
      { fromS: 2, toS: 5 },
      { fromS: 6, toS: 8 },
    ];
    const at = (s: number) => recordedSecond(cuts, s);
    expect(at(1)).toEqual({ takeS: 1, cutsBefore: 0 });
    expect(at(2)).toEqual({ takeS: 5, cutsBefore: 1 });
    expect(at(2.5)).toEqual({ takeS: 5.5, cutsBefore: 1 });
    expect(at(3.5)).toEqual({ takeS: 8.5, cutsBefore: 2 });
  });
});
