/**
 * Why these tests matter: these are the blocks that a finger takes hold of. One
 * that is missing cannot be moved, and one that is there twice, or stands for
 * something else, moves the wrong words.
 */
import { assert, property, tuple, nat } from "fast-check";
import { describe, expect, it } from "vitest";
import { madePlays } from "../test-support/made-plays";
import { takesToEdit } from "../theater-document";
import {
  isCropped,
  lanesOf,
  pauseOf,
  type EditedTake,
  type Lane,
} from "./speech-lanes";

/** The prototype page, whose rule this is, run as it is. */
const prototype = (await import(
  /* @vite-ignore */ new URL(
    "../../public/prototypes/theater-timeline-2/edit.js",
    import.meta.url,
  ).href
)) as {
  pauseOf: (
    lanes: readonly Lane[],
    speech: { readonly lane: number; readonly index: number },
  ) => { readonly pauseS: number };
};

const take = (more: Partial<EditedTake> = {}): EditedTake => {
  const lengthS = more.lengthS ?? 10;
  const base = { takeId: "a", actorId: "king", startS: 0 };
  return { ...base, lengthS, shownS: lengthS, ...more };
};
const SAID = [
  { fromS: 1, toS: 3 },
  { fromS: 5, toS: 8 },
];

describe("the lanes of a play", () => {
  it("have the speeches of all takes of an actor in the order of the scene", () => {
    const later = take({ takeId: "b", startS: 20, fromS: 4, lengthS: 5 });
    const other = take({ takeId: "c", actorId: "jester", startS: 2 });
    const lanes = lanesOf([later, take(), other], { a: SAID, b: SAID, c: [] });
    expect(lanes.map((lane) => lane.actorId)).toEqual(["king", "jester"]);
    expect(lanes[0]!.speeches).toEqual([
      { takeId: "a", index: 0, at: 1, len: 2, from: 1, cutA: 0, cutB: 0 },
      { takeId: "a", index: 1, at: 5, len: 3, from: 5, cutA: 0, cutB: 0 },
      { takeId: "b", index: 0, at: 21, len: 3, from: 5, cutA: 0, cutB: 0 },
    ]);
    expect(lanes[1]!.speeches).toEqual([]);
    expect(lanes[1]!.takes).toEqual([
      { takeId: "c", at: 2, len: 10, isRead: true },
    ]);
  });

  it("say of a take that cannot be read that it is not", () => {
    for (const blocks of [{ a: null }, {}]) {
      const [lane] = lanesOf([take()], blocks);
      expect(lane!.speeches).toEqual([]);
      expect(lane!.takes[0]!.isRead).toBe(false);
    }
  });

  it("tell what a silent rest has taken from a speech", () => {
    const pauses = [
      { fromS: 0, toS: 1.5, lengthS: 1.5 },
      { fromS: 7, toS: 10, lengthS: 3 },
    ];
    const [lane] = lanesOf([take({ pauses })], { a: SAID });
    expect(lane!.speeches).toMatchObject([
      { at: 1.5, len: 1.5, from: 1.5, cutA: 0.5, cutB: 0 },
      { at: 5, len: 2, from: 5, cutA: 0, cutB: 1 },
    ]);
  });

  // Why this test matters: what is not heard now cannot be meant by a finger.
  it("leave out what the take that waits would cut or replace", () => {
    const blocks = { a: SAID, b: SAID, waits: SAID };
    const cut = take({ shownS: 6 });
    const gone = take({ takeId: "b", startS: 10, shownS: 0 });
    const waits = take({ takeId: "waits", startS: 6, waits: { cutsId: "a" } });
    const [lane] = lanesOf([cut, gone, waits], blocks);
    expect(lane!.speeches).toMatchObject([
      { takeId: "a", at: 1, len: 2 },
      // The cut is no crop: nothing of it can be brought back at this end.
      { takeId: "a", at: 5, len: 1, cutB: 0 },
      { takeId: "waits", at: 7 },
      { takeId: "waits", at: 11 },
    ]);
    expect(lane!.takes).toMatchObject([
      { takeId: "a", len: 6 },
      { takeId: "waits", len: 10 },
    ]);
  });

  // Why this test matters: every move adds up seconds anew. A speech that is
  // there after one sum and not after the other changes what a finger holds.
  it("have the same speeches where a cut leaves only the room of one, however the sum is rounded", () => {
    const blocks = { a: [{ fromS: 0.4, toS: 0.9 }] };
    for (const shownS of [0.5 - 1e-9, 0.5, 0.5 + 1e-9]) {
      const [lane] = lanesOf([take({ shownS })], blocks);
      expect(lane!.speeches).toEqual([]);
    }
  });
});

// Why this test matters: whoever hands a play on has to know that a word they
// took out is still in the file, and must not be told so for a mere rest.
describe("whether words were cropped", () => {
  const rest = { fromS: 3, toS: 5, lengthS: 6 };
  it.each([
    ["nothing was changed", [], false, false],
    ["a rest lasts longer", [rest], false, false],
    ["a word was cropped", [{ fromS: 2, toS: 5, lengthS: 3 }], true, true],
    // Only what is said tells then.
    ["and the rest, too", [{ fromS: 2, toS: 5, lengthS: 6 }], true, false],
  ])("is known once %s", (_, pauses, isKnown, isGuessed) => {
    const one = take({ pauses });
    expect(isCropped(one, SAID)).toBe(isKnown);
    expect(isCropped(one, undefined)).toBe(isGuessed);
  });

  it("is not said of a take that was cut within a word", () => {
    expect(isCropped(take({ fromS: 2, lengthS: 4 }), SAID)).toBe(false);
  });
});

describe("the rest before a speech", () => {
  it("is from voice to voice, and below 0 where two talk at once", () => {
    const jester = take({ takeId: "j", actorId: "jester", startS: 2 });
    const blocks = { a: [{ fromS: 1, toS: 4 }], j: SAID };
    const lanes = lanesOf([take(), jester], blocks);
    const pause = pauseOf(lanes, { takeId: "j", index: 0 })!;
    expect(pause.pauseS).toBeCloseTo(-0.8, 9);
    expect(pause.after).toEqual({ takeId: "a", index: 0 });
    const first = pauseOf(lanes, { takeId: "a", index: 0 });
    expect(first).toEqual({ pauseS: 1.1, from: 0, to: 1.1, after: null });
    expect(pauseOf(lanes, { takeId: "a", index: 7 })).toBeNull();
  });

  // Why this test matters: a move adds up seconds, and leaves two that begin
  // at once a rounding apart. Their pause would jump to the other actor.
  it("stays with the same one of two that begin at once, however it is rounded", () => {
    const said = { a: [{ fromS: 5, toS: 8 }], j: [{ fromS: 5, toS: 7 }] };
    for (const off of [0, 1e-15, -1e-15]) {
      const jester = take({ takeId: "j", actorId: "jester", startS: off });
      const lanes = lanesOf([take(), jester], said);
      expect(pauseOf(lanes, { takeId: "a", index: 0 })!.after).toBeNull();
      expect(pauseOf(lanes, { takeId: "j", index: 0 })!.after).toEqual({
        ...{ takeId: "a", index: 0 },
      });
    }
  });

  // Why this test matters: three that begin almost at once could each wait for
  // another one. Then the pause before them is nobody's, and is never tidied.
  it("belongs to one of three that begin almost at once", () => {
    const lanes = lanesOf(
      ["c", "b", "a"].map((takeId) => take({ takeId, actorId: takeId })),
      {
        c: [{ fromS: 5.0000015, toS: 7 }],
        b: [{ fromS: 5.00000075, toS: 7 }],
        a: [
          { fromS: 1, toS: 2 },
          { fromS: 5, toS: 7 },
        ],
      },
    );
    const rests = lanes
      .flatMap((lane) => lane.speeches)
      .filter(({ at }) => at > 3)
      .map((one) => pauseOf(lanes, one)!.pauseS);
    expect(rests.filter((pauseS) => pauseS > 0)).toHaveLength(1);
  });

  it("is the same as on the prototype page", () => {
    assert(
      property(tuple(madePlays({ drafts: true }), nat(40)), ([play, nth]) => {
        const lanes = lanesOf(takesToEdit(play.state), play.blocks);
        const all = lanes.flatMap((lane) => lane.speeches);
        const speech = all[nth % (all.length || 1)];
        if (!speech) return;
        // The page tells apart what only the rounding does.
        const isRounded = all.some(({ at }) => {
          const offS = Math.abs(at - speech.at);
          return offS > 0 && offS < 1e-6;
        });
        if (isRounded) return;
        const lane = lanes.findIndex((one) => one.speeches.includes(speech));
        const index = lanes[lane]!.speeches.indexOf(speech);
        const { pauseS } = prototype.pauseOf(lanes, { lane, index });
        expect(pauseOf(lanes, speech)!.pauseS).toBeCloseTo(pauseS, 9);
      }),
    );
  });
});
