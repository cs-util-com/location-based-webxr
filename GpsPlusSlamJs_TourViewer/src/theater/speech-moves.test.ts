/**
 * Why these tests matter: here a play gets other times by hand. Each case is
 * one that a person notices at once: an answer that comes too early, a figure
 * that talks over itself, a word that is gone.
 */
import { describe, expect, it } from "vitest";
import { takeSecond } from "./clip-time";
import {
  lanesOf,
  type EditedTake,
  type LaneSpeech,
  type SpeechBlocks,
} from "./speech-lanes";
import { cropOf, moveOf, type Retimed } from "./speech-moves";

const take = (
  takeId: string,
  actorId: string,
  startS: number,
  lengthS: number,
  more: Partial<EditedTake> = {},
): EditedTake => ({
  ...{ takeId, actorId, startS, lengthS, shownS: lengthS },
  ...more,
});

/** The king asks, the jester answers, and the king, who ran all the time, says
 *  a second thing. Then the squirrel comes. */
const TAKES = [
  take("k", "king", 0, 14),
  take("j", "jester", 4, 6),
  take("s", "squirrel", 15, 4),
];
const BLOCKS: SpeechBlocks = {
  k: [
    { fromS: 1, toS: 4 },
    { fromS: 9, toS: 12 },
  ],
  j: [{ fromS: 1, toS: 3 }],
  s: [{ fromS: 1, toS: 3 }],
};

/** `takes` with other times for some of them. */
const withTimes = (
  takes: readonly EditedTake[],
  times: readonly Retimed[],
): EditedTake[] =>
  takes.map((take) => {
    const one = times.find(({ takeId }) => takeId === take.takeId);
    if (!one) return take;
    const { pauses: _pauses, ...rest } = take;
    return { ...rest, ...one.to, shownS: one.to.lengthS };
  });

const speechesOf = (takes: readonly EditedTake[]): LaneSpeech[] =>
  lanesOf(takes, BLOCKS).flatMap((lane) => lane.speeches);
const startsOf = (times: readonly Retimed[]): Record<string, number> =>
  Object.fromEntries(
    speechesOf(withTimes(TAKES, times)).map((s) => [
      `${s.takeId}${s.index}`,
      Math.round(s.at * 1e6) / 1e6,
    ]),
  );
const j0 = { takeId: "j", index: 0 };
const k1 = { takeId: "k", index: 1 };

describe("moving a speech", () => {
  // Why this test matters: this is what the moving is for. The jester falls in
  // while the king still talks, and all that comes later stays an answer.
  it("pulls an answer into the end of what the other one says", () => {
    const { byS, times } = moveOf(TAKES, BLOCKS, { speech: j0, byS: -1.5 });
    expect(byS).toBe(-1.5);
    expect(startsOf(times)).toEqual({ k0: 1, k1: 7.5, j0: 3.5, s0: 14.5 });
    // A take that had not begun begins sooner; one that ran waits less long.
    expect(times).toEqual([
      {
        takeId: "k",
        from: { startS: 0, lengthS: 14 },
        to: {
          ...{ startS: 0, lengthS: 12.5 },
          pauses: [{ fromS: 4, toS: 9, lengthS: 3.5 }],
        },
      },
      {
        takeId: "j",
        from: { startS: 4, lengthS: 6 },
        to: { startS: 2.5, lengthS: 6 },
      },
      {
        takeId: "s",
        from: { startS: 15, lengthS: 4 },
        to: { startS: 13.5, lengthS: 4 },
      },
    ]);
  });

  it("goes back to the takes as they were", () => {
    const there = moveOf(TAKES, BLOCKS, { speech: j0, byS: 2 });
    const takes = withTimes(TAKES, there.times);
    const back = moveOf(takes, BLOCKS, { speech: j0, byS: -2 });
    expect(withTimes(takes, back.times)).toEqual(TAKES);
  });

  it("stops before one that began earlier would no longer be the first", () => {
    const moved = moveOf(TAKES, BLOCKS, { speech: j0, byS: -9 });
    expect(moved).toMatchObject({ stoppedBy: "king", passes: true });
    expect(startsOf(moved.times)["j0"]).toBeCloseTo(1.301, 9);
  });

  it("stops before an actor talks over itself", () => {
    const moved = moveOf(TAKES, BLOCKS, { speech: k1, byS: -9 });
    expect(moved).toMatchObject({ stoppedBy: "jester", passes: true });
    const alone = moveOf(TAKES.slice(0, 1), BLOCKS, { speech: k1, byS: -9 });
    expect(alone).toMatchObject({ stoppedBy: "king", passes: false });
    expect(startsOf(alone.times)["k1"]).toBeCloseTo(4.1, 9);
  });

  it("is drawn to the rest that sounds like an answer", () => {
    // From voice to voice it is 1.2 s now.
    const near = { speech: j0, byS: -0.75, nearS: 0.1 };
    const moved = moveOf(TAKES, BLOCKS, near);
    expect(moved.isNatural).toBe(true);
    expect(moved.byS).toBeCloseTo(-0.8, 9);
    const far = moveOf(TAKES, BLOCKS, { ...near, byS: -0.6 });
    expect(far).toMatchObject({ isNatural: false, byS: -0.6 });
  });

  // Why this test matters: a take that ends in quiet touches the one after it.
  // Both would be there at once, and such a play is refused when it is read.
  it("lets the quiet between two takes of one actor give way alike", () => {
    const takes = [take("k", "king", 0, 14), take("l", "king", 14, 5)];
    const blocks = { ...BLOCKS, l: [{ fromS: 1, toS: 3 }] };
    const speech = { takeId: "l", index: 0 };
    const { times } = moveOf(takes, blocks, { speech, byS: -1.5 });
    const [first, second] = withTimes(takes, times);
    // There were 2 s and 1 s of quiet, and half of that is left.
    expect(first!.lengthS).toBeCloseTo(13, 9);
    expect(second!.startS).toBeCloseTo(13, 9);
    expect(second!.pauses).toEqual([{ fromS: 0, toS: 1, lengthS: 0.5 }]);
    const after = withTimes(takes, times);
    const back = moveOf(after, blocks, { speech, byS: 1.5 });
    expect(withTimes(after, back.times)).toEqual(takes);
  });

  // Why this test matters: nobody knows what is said in it, so nothing of it
  // may be moved against the rest of it.
  it("moves a take that cannot be read as a whole", () => {
    const blocks = { ...BLOCKS, s: null };
    const { times } = moveOf(TAKES, blocks, { speech: j0, byS: 1 });
    expect(times.find((one) => one.takeId === "s")).toEqual({
      takeId: "s",
      from: { startS: 15, lengthS: 4 },
      to: { startS: 16, lengthS: 4 },
    });
    const none = moveOf(TAKES, blocks, {
      ...{ speech: { takeId: "s", index: 0 }, byS: 1 },
    });
    expect(none).toMatchObject({ byS: 0, times: [] });
  });

  it.each([NaN, Infinity])("does nothing by %s", (byS) => {
    expect(moveOf(TAKES, BLOCKS, { speech: j0, byS }).times).toEqual([]);
    const crop = { speech: j0, end: "end" as const, byS };
    expect(cropOf(TAKES, BLOCKS, crop).times).toEqual([]);
  });

  it("leaves no take behind the longest scene", () => {
    const moved = moveOf(TAKES, BLOCKS, { speech: j0, byS: 1e6 });
    expect(moved.byS).toBe(3600 - 19);
  });
});

describe("cropping a speech", () => {
  // Why this test matters: a crop that moved the rest of the play would undo
  // every pull that was made before it.
  it("is a silent rest that reaches into it, and moves nobody", () => {
    const start = { speech: k1, end: "start" as const, byS: 1 };
    const { byS, times } = cropOf(TAKES, BLOCKS, start);
    expect(byS).toBe(1);
    expect(times).toEqual([
      {
        takeId: "k",
        from: { startS: 0, lengthS: 14 },
        to: {
          ...{ startS: 0, lengthS: 14 },
          pauses: [{ fromS: 4, toS: 10, lengthS: 6 }],
        },
      },
    ]);
    const takes = withTimes(TAKES, times);
    // What is left is heard when it was heard before.
    expect(takeSecond(takes[0]!, 10.5)).toBe(10.5);
    const back = cropOf(takes, BLOCKS, { ...start, byS: -5 });
    expect(back.byS).toBe(-1);
    expect(withTimes(takes, back.times)).toEqual(TAKES);
  });

  it("silences the end up to the end of the take", () => {
    const crop = { speech: k1, end: "end" as const, byS: -1.25 };
    const { times } = cropOf(TAKES, BLOCKS, crop);
    expect(times[0]!.to).toEqual({
      ...{ startS: 0, lengthS: 14 },
      pauses: [{ fromS: 10.75, toS: 14, lengthS: 3.25 }],
    });
  });

  it("leaves a third of a second", () => {
    const crop = { speech: j0, end: "end" as const, byS: -9 };
    expect(cropOf(TAKES, BLOCKS, crop).byS).toBeCloseTo(-1.7, 9);
    expect(cropOf(TAKES, BLOCKS, { ...crop, byS: 9 }).times).toEqual([]);
  });

  it("comes back only as far as the next speech of the actor leaves room", () => {
    const k0 = { takeId: "k", index: 0 };
    const crop = { speech: k0, end: "end" as const, byS: -2 };
    const cropped = withTimes(TAKES, cropOf(TAKES, BLOCKS, crop).times);
    const only = cropped.slice(0, 1);
    const pulled = withTimes(
      only,
      moveOf(only, BLOCKS, { speech: k1, byS: -6 }).times,
    );
    // It ends at 2, and the next one begins at 3 now.
    const { byS } = cropOf(pulled, BLOCKS, { ...crop, byS: 2 });
    expect(byS).toBeCloseTo(0.9, 9);
  });

  it("keeps a crop when the rest around it is moved there and back", () => {
    const crop = { speech: k1, end: "start" as const, byS: 1 };
    const cropped = withTimes(TAKES, cropOf(TAKES, BLOCKS, crop).times);
    const moved = moveOf(cropped, BLOCKS, { speech: k1, byS: 2 });
    const takes = withTimes(cropped, moved.times);
    const back = moveOf(takes, BLOCKS, { speech: k1, byS: -2 });
    expect(withTimes(takes, back.times)).toEqual(cropped);
  });
});
