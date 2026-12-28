/**
 * Why these tests matter: a play that one person acted alone is full of rests
 * in which nobody speaks. Taking them out in one go is only of use when what
 * was meant stays: an answer that falls in, and a rest that somebody made.
 */
import { describe, expect, it } from "vitest";
import {
  NEW_SCENE,
  takesToEdit,
  theaterDocumentActions as act,
  theaterDocumentReducer as reduce,
  type TheaterDocumentState,
} from "../theater-document";
import { tidyOf } from "./pause-tidy";
import { lanesOf, type SpeechBlock, type SpeechBlocks } from "./speech-lanes";

/** The room at both ends of a block is quiet. */
const said = (fromS: number, toS: number): SpeechBlock => ({
  fromS: fromS - 0.1,
  toS: toS + 0.1,
});

/** The king speaks at 2 to 3, 6 to 7 and 12 to 13 of a take from 0 on; the
 *  jester at 4 to 5 and, falling in, 6.5 to 8 of another one. */
const BLOCKS: SpeechBlocks = {
  k: [said(2, 3), said(6, 7), said(12, 13)],
  j: [said(4, 5), said(6.5, 8)],
};
const PLAY = opened([
  ["k", "king", 0, 16],
  ["j", "jester", 0, 16],
]);

function opened(
  takes: readonly (readonly [string, string, number, number])[],
): TheaterDocumentState {
  const kept = takes.map(([takeId, actorId, startS, lengthS]) => ({
    ...{ takeId, actorId, startS, lengthS, againId: null },
    status: "kept" as const,
  }));
  return reduce(undefined, act.sceneOpened({ ...NEW_SCENE, takes: kept }));
}
const tidied = (state: TheaterDocumentState, blocks = BLOCKS) =>
  reduce(state, act.pausesTidied({ blocks }));
const found = (state: TheaterDocumentState, blocks = BLOCKS) =>
  tidyOf(takesToEdit(state), blocks).pauses.map(
    ({ speech: { takeId, index }, fromS, toS }) =>
      `${takeId}${index} ${fromS.toFixed(2)} ${toS.toFixed(2)}`,
  );
/** When each voice begins, in the order of the lanes. */
const voices = (state: TheaterDocumentState, blocks = BLOCKS) =>
  lanesOf(takesToEdit(state), blocks).map((lane) =>
    lane.speeches.map(({ at }) => Number((at + 0.1).toFixed(6))),
  );
const move = (takeId: string, index: number, byS: number, blocks = BLOCKS) =>
  act.speechMoved({ speech: { takeId, index }, byS, blocks });

describe("tidying up the pauses", () => {
  it("makes each long one short, keeps what overlaps, and is one step", () => {
    expect(found(PLAY)).toEqual([
      "j0 1.00 0.40",
      "k1 1.00 0.40",
      "k2 4.00 0.40",
    ]);
    const after = tidied(PLAY);
    // The first word stays where it is, and the jester falls in as he did.
    expect(voices(after)).toEqual([
      [2, 4.8, 7.2],
      [3.4, 5.3],
    ]);
    expect(after.past.map((step) => step.kind)).toEqual(["tidy"]);
    // What follows the last word is as long as it was.
    expect(takesToEdit(after)[0]!.lengthS).toBeCloseTo(8.2 + 3, 6);
    const undone = reduce(after, act.undone());
    expect(undone.scene).toEqual(PLAY.scene);
    expect(reduce(undone, act.redone()).scene).toEqual(after.scene);
  });

  // Why this test matters: a rest that sounds like an answer is no mistake,
  // and a button that is always there would promise something.
  it("leaves a pause of 0.7 s, and is no step when all are like that", () => {
    const blocks = { k: [said(1, 2), said(2.7, 4)], j: [said(4.69, 6)] };
    expect(found(PLAY, blocks)).toEqual([]);
    expect(tidied(PLAY, blocks)).toBe(PLAY);
    const longer = { ...blocks, j: [said(4.71, 6)] };
    expect(found(PLAY, longer)).toEqual(["j0 0.71 0.40"]);
  });

  // Why this test matters: a rest that a person made for the play would be
  // gone with all the others, and found again only by ear.
  it("leaves the pause that was made by hand, and no other", () => {
    const pulled = reduce(PLAY, move("j", 0, 1));
    expect(found(pulled)).toEqual(["k1 1.00 0.40", "k2 4.00 0.40"]);
    expect(voices(tidied(pulled))[1]![0]).toBe(5);
    // Not even the rest of the king that this made longer counts as made.
    expect(found(reduce(pulled, act.undone()))).toHaveLength(3);
  });

  // Why this test matters: whoever acts on from the middle of a speech cuts
  // its take there, and what they had pulled before it would be taken back.
  it("still knows it when its speech is cut short by a take that goes on", () => {
    const pulled = reduce(PLAY, move("j", 1, 2));
    // The jester's second speech plays from 8.5 to 10.
    const more = { takeId: "m", actorId: "jester", startS: 8.8, lengthS: 9 };
    const waits = reduce(
      pulled,
      act.takeRecorded({ ...more, againId: null, continuesId: "j" }),
    );
    const kept = reduce(waits, act.takeKept({ takeId: "m" }));
    const blocks = { ...BLOCKS, m: [said(3, 4)] };
    expect(found(kept, blocks).filter((one) => one.startsWith("j1"))).toEqual(
      [],
    );
    expect(kept.scene.takes[1]).toMatchObject({ lengthS: 8.8 });
  });

  it("knows a pause that was made by moving where a take begins", () => {
    const play = opened([
      ["k", "king", 0, 4],
      ["j", "jester", 5, 4],
    ]);
    const blocks = { k: [said(1, 3)], j: [said(1, 2)] };
    expect(found(play, blocks)).toEqual(["j0 3.00 0.40"]);
    expect(found(reduce(play, move("j", 0, -1, blocks)), blocks)).toEqual([]);
  });

  it("knows it by the one that was pulled where two begin together", () => {
    const blocks = { k: [said(1, 2), said(5, 6)], j: [said(5.2, 7)] };
    const pulled = reduce(PLAY, move("j", 0, 1, blocks));
    expect(found(pulled, blocks)).toEqual([]);
  });

  // Why this test matters: the pause belongs to the first lane of two that
  // begin at once, and the pulled one may be a rounding before it.
  it("knows it also when the two are only a rounding apart", () => {
    const blocks = { k: [said(1, 2), said(10, 11)], j: [said(10, 12)] };
    const pulled = { pulledAtS: [10.1] };
    // The last one is a whole rounding, which a difference has a hair below it.
    for (const startS of [-1e-9, 1e-9, -1e-6]) {
      const takes = takesToEdit(PLAY).map((take) =>
        take.takeId === "j" ? { ...take, ...pulled, startS } : take,
      );
      expect(tidyOf(takes, blocks).pauses).toEqual([]);
    }
  });

  // Why this test matters: who coughs is cropped, and that leaves a hole
  // nobody wanted.
  it("takes the hole that a crop left", () => {
    const speech = { takeId: "k", index: 1 };
    const crop = { speech, end: "end" as const, byS: -0.6, blocks: BLOCKS };
    const blocks = { ...BLOCKS, j: [said(4, 5)] };
    const cropped = reduce(PLAY, act.speechCropped({ ...crop, blocks }));
    // Of the room that was cropped with it nothing is left.
    expect(found(cropped, blocks)[2]).toBe("k2 5.50 0.40");
  });

  it("says what it reaches where a silent take is in the way", () => {
    const play = opened([
      ["k", "king", 0, 8],
      ["s", "squirrel", 4, 2],
    ]);
    const blocks = { k: [said(1, 2), said(7, 8)], s: [] };
    // Nobody comes on before a figure that came on earlier.
    expect(found(play, blocks)).toEqual(["k1 5.00 2.10"]);
    expect(found(tidied(play, blocks), blocks)).toEqual([]);
  });

  // Why this test matters: nobody hears here that somebody speaks in it, and
  // where the sound can be read the others would talk into it.
  it("leaves a pause in which a take plays whose sound cannot be read", () => {
    const play = opened([
      ["k", "king", 0, 24],
      ["s", "squirrel", 3, 4],
    ]);
    const k = [said(1, 2), said(8, 9), said(14, 15)];
    expect(found(play, { k, s: null })).toEqual(["k2 5.00 0.40"]);
    expect(found(play, { k })).toEqual(["k2 5.00 0.40"]);
  });

  it("does nothing while a take waits for its decision", () => {
    const take = { takeId: "w", actorId: "squirrel", startS: 1, lengthS: 3 };
    const waits = reduce(PLAY, act.takeRecorded({ ...take, againId: null }));
    expect(tidied(waits)).toBe(waits);
  });
});
