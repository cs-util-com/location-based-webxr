/**
 * Why these tests matter: after a change the person hears one place, and
 * reads what it is. The wrong place, or a number of another gap, and they
 * correct what was right.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { madePlays } from "../test-support/made-plays";
import {
  takesToEdit,
  theaterDocumentActions as act,
  theaterDocumentReducer as reduce,
  type TheaterDocumentState,
} from "../theater-document";
import {
  lanesOf,
  ROOM_S,
  type EditedTake,
  type SpeechBlocks,
} from "./speech-lanes";
import {
  changedSpot,
  LEAD_S,
  replayOf,
  spotWords,
  type SpeechSpot,
} from "./speech-spots";

const take = (takeId: string, actorId: string, startS: number): EditedTake => ({
  ...{ takeId, actorId, startS, lengthS: 6, shownS: 6 },
});
/** Both speak from 1 to 2 and from 3 to 5 of their takes. */
const said = [
  { fromS: 1, toS: 2 },
  { fromS: 3, toS: 5 },
];
const BLOCKS: SpeechBlocks = { k: said, j: said };
const TAKES = [take("k", "king", 0), take("j", "jester", 5)];
const LANES = lanesOf(TAKES, BLOCKS);
const nameOf = (id: string) => ({ king: "King", jester: "Jester" })[id] ?? "";
const words = (spot: SpeechSpot, lanes = LANES) =>
  spotWords(lanes, spot, nameOf);

describe("where one listens again", () => {
  it("is from 2 s before the gap up to its end", () => {
    // The king says his last word at 4.9, the jester his first at 6.1.
    const heard = replayOf(LANES, { takeId: "j", index: 0 })!;
    expect(heard.from).toBeCloseTo(4.9 - LEAD_S, 9);
    expect(heard.to).toBeCloseTo(6.1, 9);
  });

  it("begins with the scene where there are no 2 s before it", () => {
    expect(replayOf(LANES, { takeId: "k", index: 0 })!.from).toBe(0);
  });

  it("is the end of the speech once that was cropped", () => {
    const heard = replayOf(LANES, { takeId: "j", index: 0, end: "end" })!;
    expect(heard.from).toBeCloseTo(6.9 - LEAD_S, 9);
    expect(heard.to).toBeCloseTo(7, 9);
  });

  // Why this test matters: a change that is played from behind its gap, or
  // from before the scene, is one that nobody hears.
  it("begins before the gap and ends with it, in any play", () => {
    const end = fc.constantFrom("start" as const, "end" as const, undefined);
    fc.assert(
      fc.property(madePlays(), end, ({ state, blocks }, which) => {
        const lanes = lanesOf(takesToEdit(state), blocks);
        for (const speech of lanes.flatMap((lane) => lane.speeches)) {
          const { takeId, index, at, len } = speech;
          const spot = { takeId, index, ...(which && { end: which }) };
          const { from, to } = replayOf(lanes, spot)!;
          expect(from).toBeGreaterThanOrEqual(0);
          expect(from).toBeLessThanOrEqual(to + 1e-9);
          const [due, off] = which === "end" ? [at + len, 0] : [at, ROOM_S];
          expect(Math.abs(to - due)).toBeLessThanOrEqual(off + 1e-9);
        }
      }),
    );
  });

  it("is nowhere for a speech that is gone", () => {
    expect(replayOf(LANES, { takeId: "x", index: 0 })).toBeNull();
    expect(words({ takeId: "x", index: 0 })).toBeNull();
  });
});

describe("what is said of a place", () => {
  it("names the voices around the gap", () => {
    expect(words({ takeId: "j", index: 0 })).toEqual({
      ...{ number: "1.2\u00a0s", words: "King, then Jester", isAtOnce: false },
    });
    expect(words({ takeId: "k", index: 1 })!.words).toBe("King pauses");
    expect(words({ takeId: "k", index: 0 })!.words).toBe(
      "before the King begins",
    );
  });

  it("says that two talk at once, and for how long", () => {
    const early = lanesOf([TAKES[0]!, take("j", "jester", 3)], BLOCKS);
    expect(words({ takeId: "j", index: 0 }, early)).toEqual({
      number: "0.8\u00a0s",
      words: "King and Jester at once",
      isAtOnce: true,
    });
  });

  it("says who stops a pull", () => {
    const spot = { takeId: "j", index: 0 };
    const stopped = (passes: boolean, name = nameOf) =>
      spotWords(LANES, spot, name, { by: "king", passes })!.words;
    expect(stopped(true)).toBe("The King began first and stays first");
    expect(stopped(false)).toBe("The King has no pause left here");
    expect(stopped(false, () => "Ada")).toBe("Ada has no pause left here");
  });

  it("says how much is left of a speech that is cropped", () => {
    const pauses = [{ fromS: 4, toS: 5.5, lengthS: 1.5 }];
    const cropped = lanesOf([{ ...TAKES[0]!, pauses }], BLOCKS);
    const spot = { takeId: "k", index: 1, end: "end" } as const;
    expect(words(spot, cropped)!.words).toBe("King, of 2.0\u00a0s");
    expect(words(spot, cropped)!.number).toBe("1.0\u00a0s");
    expect(words(spot)!.words).toBe("King, all that was said");
  });
});

// Why this test matters: the history does not say which speech a step was
// about. An undo that plays another place hides what it did.
it("finds the speech that a step changed, from the lanes alone", () => {
  let found = 0;
  const edit = fc.record({
    nth: fc.nat(40),
    byS: fc.integer({ min: -400, max: 400 }).map((n) => n / 100),
    end: fc.constantFrom("start" as const, "end" as const, null),
  });
  const lanesIn = (s: TheaterDocumentState, blocks: SpeechBlocks) =>
    lanesOf(takesToEdit(s), blocks);
  fc.assert(
    fc.property(madePlays(), edit, ({ state, blocks }, { nth, byS, end }) => {
      const before = lanesIn(state, blocks);
      const all = before.flatMap((lane) => lane.speeches);
      if (all.length === 0) return;
      const { takeId, index } = all[nth % all.length]!;
      const by = { speech: { takeId, index }, byS, blocks };
      const next = reduce(
        state,
        end ? act.speechCropped({ ...by, end }) : act.speechMoved(by),
      );
      const after = lanesIn(next, blocks);
      const spot = { takeId, index, ...(end && { end }) };
      const { actorId } = before.find((lane) =>
        lane.takes.some((one) => one.takeId === takeId),
      )!;
      const [was, is] = [before, after].map((lanes) =>
        lanes
          .flatMap((l) => l.speeches)
          .find((o) => o.takeId === takeId && o.index === index)!,
      );
      const isSmall =
        Math.abs(was!.at - is!.at) + Math.abs(was!.len - is!.len) < 0.001;
      if (isSmall) return;
      found += 1;
      expect(changedSpot(before, after, actorId)).toEqual(spot);
      // The way back changes the same place.
      expect(changedSpot(after, before, actorId)).toEqual(spot);
    }),
    { numRuns: 300 },
  );
  expect(found).toBeGreaterThan(50);
});

it("finds nothing where nothing has changed", () => {
  expect(changedSpot(LANES, LANES, "king")).toBeNull();
});
