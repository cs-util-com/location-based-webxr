/**
 * Why these tests matter: a script is written by anybody, by hand or by some
 * program, and a play with its recordings hangs on the same file. Whatever
 * is in its place, the play has to open, and a line that is right must not go
 * with one that is not.
 */
import fc from "fast-check";
import { expect, it } from "vitest";
import {
  partsIn,
  spokenLinesIn,
  type ScriptPart,
  type SpokenLine,
} from "./play-script";

const CAST = ["king", "ada"];
const isActor = (actorId: string): boolean => CAST.includes(actorId);

/** What `read` gives, and what it says is left out. */
function reading<T>(
  read: (leftOut: (where: string) => void) => T,
): readonly [T, readonly string[]] {
  const left: string[] = [];
  return [read((where) => left.push(where)), left];
}
const partsOf = (value: unknown) =>
  reading((leftOut) => partsIn(value, isActor, leftOut));
const spokenOf = (value: unknown) =>
  reading((leftOut) => spokenLinesIn(value, "t", leftOut));

const id = fc.string({ minLength: 1 });
/** One that the play does not know has lines as well. */
const speaker = fc.constantFrom(...CAST, "nobody");
const actorId = fc.constantFrom(...CAST);
const seconds = fc.double({ noNaN: true, noDefaultInfinity: true });

type ScriptLine = ScriptPart["lines"][number];
const line: fc.Arbitrary<ScriptLine> = fc.record(
  {
    ...{ id, actorId: speaker, text: fc.string(), to: actorId },
    ...{ note: fc.string({ minLength: 1 }), pauseS: seconds },
  },
  { requiredKeys: ["id", "actorId", "text"] },
);
const spoken: fc.Arbitrary<SpokenLine> = fc
  .record({
    ...{ lineId: id, from: seconds, to: seconds, words: fc.string() },
    by: fc.constantFrom("voice" as const, "tap" as const, "hand" as const),
  })
  .map(({ from, to, ...more }) => ({
    ...more,
    fromS: Math.min(from, to),
    toS: Math.max(from, to),
  }));

/** `one` with any JSON in some of its fields, or without them: what is nearly
 *  right gets further than what is not at all. */
const nearly = (one: fc.Arbitrary<object>): fc.Arbitrary<unknown> =>
  fc.oneof(
    fc.jsonValue(),
    one,
    one.chain((whole) =>
      fc
        .dictionary(
          fc.constantFrom(...Object.keys(whole)),
          fc.option(fc.jsonValue(), { nil: undefined }),
        )
        .map((over) => ({ ...whole, ...over })),
    ),
  );
const listOf = (one: fc.Arbitrary<unknown>): fc.Arbitrary<unknown> =>
  fc.oneof(fc.jsonValue(), fc.array(one));

it("reads any value as a script, and finds nothing wrong in what it gave", () => {
  const part = fc.record({ lines: listOf(nearly(line)) });
  const script = listOf(fc.oneof(fc.jsonValue(), part));
  fc.assert(
    fc.property(script, (value) => {
      const [parts] = partsOf(value);
      expect(partsOf(parts)).toEqual([parts, []]);
    }),
    { numRuns: 500 },
  );
});

it("reads any value as spoken lines, and finds nothing wrong in what it gave", () => {
  fc.assert(
    fc.property(listOf(nearly(spoken)), (value) => {
      const [lines] = spokenOf(value);
      expect(spokenOf(lines)).toEqual([lines, []]);
    }),
    { numRuns: 500 },
  );
});

/** What makes `one` none: a value in the place of a field that it needs. */
const broken = <T extends object>(
  one: fc.Arbitrary<T>,
  wrong: readonly (readonly [keyof T, readonly unknown[]])[],
): fc.Arbitrary<unknown> =>
  fc.oneof(
    fc.constantFrom<unknown>(null, 7, "a line", [], {}),
    fc
      .tuple(
        one,
        fc.constantFrom(
          ...wrong.flatMap(([key, values]) =>
            values.map((value) => ({ [key]: value })),
          ),
        ),
      )
      .map(([whole, over]) => ({ ...whole, ...over })),
  );

it("keeps exactly the good lines of a script, in their order", () => {
  const bad = broken(line, [
    ["id", [undefined, "", 3, null]],
    ["actorId", [undefined, "", 1, null]],
    ["text", [undefined, 4, null, ["Hm"]]],
  ]);
  const entry = fc.oneof(
    fc.record({ good: line }),
    fc.record({ bad }),
    // The line before it once more, with other words.
    fc.record({ text: fc.string() }),
  );
  const script = fc.array(fc.array(entry), { minLength: 1 });
  fc.assert(
    fc.property(script, (parts) => {
      const known: string[] = [];
      const wanted: ScriptPart[] = [];
      const wrong: string[] = [];
      const value = parts.map((entries, i) => {
        const lines: ScriptLine[] = [];
        const written = entries.map((one, n) => {
          if ("good" in one) {
            // Another name for each: a second one is none.
            const good = { ...one.good, id: `${one.good.id}/${i}/${n}` };
            known.push(good.id);
            lines.push(good);
            return good;
          }
          wrong.push(`line ${n + 1} of part ${i + 1} of the script`);
          if ("bad" in one) return one.bad;
          return { id: known.at(-1), actorId: "king", text: one.text };
        });
        wanted.push({ lines });
        return { lines: written };
      });
      expect(partsOf(value)).toEqual([wanted, wrong]);
    }),
  );
});

it("keeps exactly the good ones of the spoken lines, in their order", () => {
  const bad = broken(spoken, [
    ["lineId", [undefined, "", 3, null]],
    ["fromS", [undefined, "1", null, NaN, Infinity]],
    ["toS", [undefined, "1", null, NaN, Infinity]],
    ["words", [undefined, 4, null]],
    ["by", [undefined, "ear", 1, null]],
  ]);
  // It ends before it begins.
  const turned = spoken
    .filter(({ fromS, toS }) => toS > fromS)
    .map((one) => ({ ...one, fromS: one.toS, toS: one.fromS }));
  const entry = fc.oneof(
    fc.record({ good: spoken }),
    fc.record({ bad: fc.oneof(bad, turned) }),
  );
  fc.assert(
    fc.property(fc.array(entry), (entries) => {
      const wanted = entries.flatMap((one) =>
        "good" in one ? [one.good] : [],
      );
      const wrong = entries.flatMap((one, i) =>
        "good" in one ? [] : [`line ${i + 1} of take t`],
      );
      const value = entries.map((one) => ("good" in one ? one.good : one.bad));
      expect(spokenOf(value)).toEqual([wanted, wrong]);
    }),
  );
});
