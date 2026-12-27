/**
 * Why these tests matter: a recording hangs on which line is which. What an
 * edit does to the ids is tested in `script-ids.test.ts`; this is the pairing
 * alone.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { pairsOf } from "./script-pairs";

const ada = (text: string) => ({ who: "a", text });

describe("the pairs of two lists of lines", () => {
  it("go by words before places", () => {
    const old = [ada("Hello."), ada("Go away.")];
    expect(pairsOf(old, [ada("Go away!"), ada("Hello!")])).toEqual([1, 0]);
    expect(pairsOf(old, [ada("Hello."), ada("Seven.")])).toEqual([0, 1]);
    expect(pairsOf(old, [ada("Six."), ada("Seven.")])).toEqual([-1, -1]);
  });

  it("know the words of a script without spaces", () => {
    const old = [ada("我的钥匙在哪里？"), ada("外面下雨了。")];
    const now = [ada("外面下大雨了！"), ada("你的钥匙在哪里？")];
    expect(pairsOf(old, now)).toEqual([1, 0]);
  });

  // Why this test matters: the long vowel belongs to no script, and a number
  // stands right before a sign. Neither may make one word of all that follows:
  // the moved line would lose its recording for one changed ending.
  it.each([
    ["コーヒーです。", "コーヒーだよ。"],
    ["ｺｰﾋｰﾃﾞｽ", "ｺｰﾋｰﾀﾞﾖ"],
    ["3人いました。", "3人いますよ。"],
    ["Adaさんです。", "Adaさんだよ。"],
  ])("know a moved line without spaces: %s", (was, is) => {
    const yes = { who: "b", text: "はい。" };
    expect(pairsOf([ada(was), yes], [yes, ada(is)])).toEqual([1, 0]);
  });

  // Why this test matters: a pair that is there twice would play one voice in
  // two lines, or a voice of somebody else.
  it("have no place twice and never two speakers", () => {
    const list = fc.array(
      fc.record({
        who: fc.constantFrom("a", "b"),
        text: fc.oneof(
          fc.constantFrom("yes", "yes!", "no way", "no way, sir", "", "?"),
          fc.string({ unit: "grapheme", maxLength: 5 }),
        ),
      }),
      { maxLength: 12 },
    );
    fc.assert(
      fc.property(list, list, (old, now) => {
        const found = pairsOf(old, now);
        const kept = found.filter((i) => i >= 0);
        expect(found).toHaveLength(now.length);
        expect(new Set(kept).size).toBe(kept.length);
        expect(
          found.every((i, n) => i < 0 || old[i]!.who === now[n]!.who),
        ).toBe(true);
      }),
      { numRuns: 1000 },
    );
  });
});
