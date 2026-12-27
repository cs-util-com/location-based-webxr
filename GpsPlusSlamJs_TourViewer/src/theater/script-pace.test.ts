/**
 * Why these tests matter: a line that nobody has recorded passes with the time
 * that is worked out here, and the words of a page fill by it. A wrong count
 * hurries the person who waits for the own turn, or lets them stand about.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { charactersRead } from "../test-support/counted-work";
import { piecesOf, secondsOf, SYLLABLES_PER_S } from "./script-pace";

const prototype = async <T>(path: string): Promise<T> => {
  const url = new URL(`../../public/prototypes/${path}`, import.meta.url);
  return (await import(/* @vite-ignore */ url.href)) as T;
};

describe("the time of a line", () => {
  it("counts groups of vowels, and a word without any as one", () => {
    expect(secondsOf("Who has taken my crown?")).toBe(6 / SYLLABLES_PER_S);
    expect(secondsOf("Hmm. - Pst!", 2)).toBe(1);
    expect(secondsOf("")).toBe(0);
  });

  // Why this test matters: a note that takes time makes the figure stand mute.
  it("gives a note no time and a written pause its own", () => {
    expect(secondsOf("(bows to both) No. (a pause)", 1)).toBe(1);
    expect(secondsOf("One. (pause) No. (Pause 2.5) No. (pause 0,5)", 1)).toBe(
      8,
    );
  });

  it("takes square brackets for notes too", () => {
    expect(secondsOf("[bows to both] No. [pause 2]", 1)).toBe(3);
    expect(piecesOf("No[a (b)] (c] [d").map((one) => one.text)).toEqual([
      ...["No", "[a (b)]", "(", "c]", "[", "d"],
    ]);
  });

  // Why this test matters: one wrong number in a text must not stop a play for
  // good.
  it("never waits for ever", () => {
    expect(secondsOf("(pause 99999999)")).toBe(60);
    expect(secondsOf(`(pause ${"9".repeat(400)})`)).toBe(60);
    expect(secondsOf("(pause 1.2.3)")).toBe(0);
  });

  it("shows all of a line, a bracket without an end too", () => {
    const texts = (text: string) => piecesOf(text).map((one) => one.text);
    expect(texts("(bows to both) A king (never ends")).toEqual([
      "(bows to both)",
      "A",
      "king",
      "(",
      "never",
      "ends",
    ]);
    expect(piecesOf("(bows) A")[0]).toMatchObject({ isNote: true, toS: 0 });
  });

  // Why this test matters: every word of a page is timed, and a text may hold
  // anything.
  it("looks only once for the end of brackets that never end", () => {
    const open = "(".repeat(100_000);
    expect(piecesOf(open)).toHaveLength(100_000);
    expect(piecesOf(`${open})`)).toHaveLength(1);
    // At most 7 for each character; one search for each bracket makes 50 000.
    for (const text of [open, `${open})`, `)${open}`]) {
      const each = charactersRead(() => piecesOf(text)) / text.length;
      expect(each).toBeLessThan(20);
    }
    expect(piecesOf("a(b)c)d (e").map((one) => one.text)).toEqual([
      ...["a", "(b)", "c)d", "(", "e"],
    ]);
  });

  // The prototype pages are the measure.
  it("says the same as the prototype", async () => {
    const pace = await prototype<{
      wordsOf: (
        text: string,
        rate: number,
      ) => { text: string; fromS: number; toS: number }[];
    }>("theater-prompter/pace.js");
    const page = await prototype<{
      piecesOf: (
        text: string,
      ) => { text: string; isNote: boolean; isTimed: boolean }[];
    }>("theater-script-page/script-text.js");
    const word = fc.constantFrom(
      ...["crown", "a", "hmm", "nut.", "-", "über", "(pause)", "(pause 0.5)"],
      ...["(bows to both)", "(aside)", "squirrel,"],
    );
    fc.assert(
      fc.property(
        fc.array(word),
        fc.double({ min: 1, max: 9, noNaN: true }),
        (words, rate) => {
          const text = words.join(" ");
          const here = piecesOf(text, rate);
          expect(
            here.map((one) => [one.text, one.isNote, one.toS > one.fromS]),
          ).toEqual(
            page.piecesOf(text).map((p) => [p.text, p.isNote, p.isTimed]),
          );
          const said = text.replaceAll(/\((?!pause)[^)]*\)\s*/g, "");
          const timed = here.filter((one) => one.toS > one.fromS);
          pace.wordsOf(said, rate).forEach((was, i) => {
            expect(timed[i]!.fromS).toBeCloseTo(was.fromS, 9);
            expect(timed[i]!.toS).toBeCloseTo(was.toS, 9);
          });
        },
      ),
    );
  });
});
