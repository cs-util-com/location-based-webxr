/**
 * Why these tests matter: a script comes from outside, from a text somebody
 * wrote or from another program. What is wrong in it may cost a line and
 * never a voice that was recorded.
 */
import { expect, it } from "vitest";
import { partsIn, spokenLinesIn } from "./play-script";

const isActor = (actorId: string): boolean => ["king", "ada"].includes(actorId);
const line = { id: "talk/1", actorId: "king", text: "Who is there?" };
const spoken = {
  ...{ lineId: "talk/1", fromS: 1, toS: 2.5 },
  ...{ words: "Who's there?", by: "voice" },
};

/** What `read` gives, and what it says is left out. */
function reading<T>(
  read: (leftOut: (where: string) => void) => T,
): readonly [T, readonly string[]] {
  const left: string[] = [];
  return [read((where) => left.push(where)), left];
}

it("gives a script as it was written", () => {
  const parts = [
    { lines: [line, { ...line, id: "ä 2", to: "ada", note: "a pause" }] },
    { lines: [{ ...line, id: "3", actorId: "ada", pauseS: -0.4 }] },
    { lines: [] },
  ];
  const text = JSON.stringify(parts);
  const [read, left] = reading((leftOut) =>
    partsIn(JSON.parse(text), isActor, leftOut),
  );
  expect(read).toEqual(parts);
  expect(left).toEqual([]);
  for (const none of [undefined, null, []]) {
    expect(partsIn(none, isActor, () => undefined)).toBeNull();
  }
});

it("loses only the lines that are broken, and says which", () => {
  const good = { ...line, id: "good" };
  const [read, left] = reading((leftOut) =>
    partsIn(
      [
        "a part",
        {
          lines: [
            line,
            null,
            { ...line, id: "" },
            { ...line, id: 3 },
            { ...line, id: "a", text: null },
            { ...line, id: "b", actorId: "" },
            // Nobody could say which of the two was spoken.
            { ...line, text: "Again?" },
            { ...good, to: "nobody", note: 4, pauseS: "1" },
          ],
        },
      ],
      isActor,
      leftOut,
    ),
  );
  expect(read).toEqual([{ lines: [line, good] }]);
  expect(left).toEqual([
    "part 1 of the script",
    ...[2, 3, 4, 5, 6, 7].map((n) => `line ${n} of part 2 of the script`),
  ]);
  const [none, why] = reading((leftOut) => partsIn("hi", isActor, leftOut));
  expect(none).toBeNull();
  expect(why).toEqual(["script"]);
});

it("keeps the words of somebody whom the play does not know", () => {
  // Why this test matters: a line that is left out because its figure is gone
  // is lost without anybody having taken it out.
  const orphan = { ...line, actorId: "nobody", to: "nobody" };
  const { to: _to, ...kept } = orphan;
  const [read, left] = reading((leftOut) =>
    partsIn([{ lines: [orphan] }], isActor, leftOut),
  );
  expect(read).toEqual([{ lines: [kept] }]);
  expect(left).toEqual([]);
});

it("knows when each line was spoken, and loses only broken ones", () => {
  const all = [spoken, { ...spoken, lineId: "2", fromS: 4, toS: 4, by: "tap" }];
  const [read, left] = reading((leftOut) =>
    spokenLinesIn(JSON.parse(JSON.stringify(all)), "t", leftOut),
  );
  expect(read).toEqual(all);
  expect(left).toEqual([]);
  const [some, why] = reading((leftOut) =>
    spokenLinesIn(
      [
        7,
        { ...spoken, lineId: "" },
        { ...spoken, toS: 0.5 },
        { ...spoken, fromS: null },
        { ...spoken, words: 1 },
        { ...spoken, by: "ear" },
        spoken,
      ],
      "t",
      leftOut,
    ),
  );
  expect(some).toEqual([spoken]);
  expect(why).toEqual([1, 2, 3, 4, 5, 6].map((n) => `line ${n} of take t`));
  expect(reading((leftOut) => spokenLinesIn({}, "t", leftOut))).toEqual([
    [],
    ["lines of take t"],
  ]);
});
