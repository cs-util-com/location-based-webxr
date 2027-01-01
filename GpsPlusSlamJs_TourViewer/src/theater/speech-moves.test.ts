/**
 * Why these tests matter: here a play gets other times by hand. Each case is
 * one that a person notices at once: an answer that comes too early, a figure
 * that talks over itself, a word that is gone.
 */
import { describe, expect, it } from "vitest";
import { pausesIn, takeSecond } from "./clip-time";
import {
  lanesOf,
  type EditedTake,
  type LaneSpeech,
  type SpeechBlock,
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

  describe("alone", () => {
    const only = true as const;
    // Why this test matters: one voice that came too late is put right without
    // the whole play behind it. It may fall in before others who began first.
    it("takes along only what the same actor says later", () => {
      const more = [...TAKES, take("l", "king", 16, 4)];
      const blocks = { ...BLOCKS, l: [{ fromS: 1, toS: 3 }] };
      const alone = moveOf(more, blocks, { speech: k1, byS: -4.5, only });
      expect(alone).toMatchObject({ byS: -4.5, stoppedBy: null });
      const after = lanesOf(withTimes(more, alone.times), blocks);
      const starts = after.map(({ speeches }) => speeches.map(({ at }) => at));
      // The king is before the jester now, who began at 5.
      expect(starts).toEqual([[1, 4.5, 12.5], [5], [16]]);
      // Only with all others he stays behind him.
      const all = moveOf(more, blocks, { speech: k1, byS: -4.5 });
      expect(all).toMatchObject({ stoppedBy: "jester", passes: true });
    });

    it("begins its take sooner than others who began before it", () => {
      const late = { speech: { takeId: "s", index: 0 }, byS: -14, only };
      const { byS, times } = moveOf(TAKES, BLOCKS, late);
      expect(byS).toBe(-14);
      expect(times).toEqual([
        {
          takeId: "s",
          from: { startS: 15, lengthS: 4 },
          to: { startS: 1, lengthS: 4 },
        },
      ]);
    });

    it("still stops before it talks over itself", () => {
      const moved = moveOf(TAKES, BLOCKS, { speech: k1, byS: -9, only });
      expect(moved).toMatchObject({ stoppedBy: "king", passes: false });
      expect(startsOf(moved.times)).toEqual({ k0: 1, k1: 4.1, j0: 5, s0: 16 });
    });

    it("is drawn to the natural rest behind whoever speaks last", () => {
      const near = { speech: j0, byS: -0.75, nearS: 0.1, only };
      const moved = moveOf(TAKES, BLOCKS, near);
      expect(moved.isNatural).toBe(true);
      expect(startsOf(moved.times)).toMatchObject({ j0: 4.2, k1: 9, s0: 16 });
    });
  });

  it.each([NaN, Infinity])("does nothing by %s", (byS) => {
    expect(moveOf(TAKES, BLOCKS, { speech: j0, byS }).times).toEqual([]);
    const crop = { speech: j0, end: "end" as const, byS };
    expect(cropOf(TAKES, BLOCKS, crop).times).toEqual([]);
  });

  // Why these tests matter: a take that is over before it begins is refused
  // when the play is read again, and is gone from the scene.
  it.each<[string, readonly SpeechBlock[] | null]>([
    ["is silent", []],
    ["cannot be read", null],
  ])("lets a take begin before its first word where another %s", (_, none) => {
    const takes = [
      take("k", "king", 9, 5),
      take("j", "jester", 9.74, 5),
      take("s", "squirrel", 9.9, 5),
    ];
    const blocks = {
      ...{ k: [{ fromS: 1, toS: 3 }], j: [{ fromS: 0.06, toS: 2 }], s: none },
    };
    const speech = { takeId: "k", index: 0 };
    const { byS, times, stoppedBy } = moveOf(takes, blocks, {
      ...{ speech, byS: -1 },
    });
    expect(byS).toBeCloseTo(-0.059, 9);
    expect(stoppedBy).toBe("jester");
    const jester = times.find((one) => one.takeId === "j")!.to;
    expect(jester.startS).toBe(9.74);
    expect(jester.pauses![0]!.lengthS).toBeCloseTo(0.001, 9);
  });

  it("lets a take begin before its first word where one that was short stays", () => {
    const takes = [take("k", "king", 0, 8), take("j", "jester", 4.8, 3)];
    const blocks = {
      k: [
        { fromS: 4.8, toS: 4.98 },
        { fromS: 5.18, toS: 7 },
      ],
      j: [{ fromS: 0.08, toS: 2 }],
    };
    const { byS, times } = moveOf(takes, blocks, { speech: k1, byS: -1 });
    expect(byS).toBeCloseTo(-0.079, 9);
    for (const { to } of times) {
      expect(pausesIn(to.pauses ?? [])).not.toBeNull();
    }
  });

  // Why this test matters: a speech that was moved a little stayed where it
  // was, for the sake of words that nobody sees or hears.
  it("goes back over takes that the waiting one hides, where one is seen behind it", () => {
    const takes = [
      take("k0", "king", 0, 0.3, { shownS: 0 }),
      take("k1", "king", 0.3, 0.3012, { shownS: 0 }),
      take("k2", "king", 0.6012, 0.3),
      take("w", "king", 0, 0.4001, { waits: { cutsId: null } }),
    ];
    const blocks: SpeechBlocks = {
      ...{ k0: null, k2: null },
      k1: [
        { fromS: 0, toS: 0.1 },
        { fromS: 0.2011, toS: 0.3012 },
      ],
      w: [
        { fromS: 0, toS: 0.1001 },
        { fromS: 0.3, toS: 0.4001 },
      ],
    };
    const speech = { takeId: "w", index: 1 };
    const there = moveOf(takes, blocks, { speech, byS: 0.191 });
    const moved = takes.map((one) => {
      const to = there.times.find(({ takeId }) => takeId === one.takeId)?.to;
      const shownS = one.shownS === 0 ? 0 : (to ?? one).lengthS;
      return { ...one, ...to, shownS };
    });
    const back = moveOf(moved, blocks, { speech, byS: -0.191 });
    expect(back).toMatchObject({ byS: -0.191, stoppedBy: null });
    for (const { takeId, to } of back.times) {
      const was = takes.find((one) => one.takeId === takeId)!;
      expect(to.startS).toBeCloseTo(was.startS, 9);
      expect(to.lengthS).toBeCloseTo(was.lengthS, 9);
    }
    // Before it was moved it has room too: up to its own first words.
    const { byS } = moveOf(takes, blocks, { speech, byS: -1 });
    expect(byS).toBeCloseTo(-0.0999, 9);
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

  // Why this test matters: a word that was cropped by mistake stays gone.
  it("comes back beside a take that cannot be read and is cut before it", () => {
    const takes = [
      take("k", "king", 0, 10, { shownS: 4 }),
      take("w", "king", 4, 8, { waits: { cutsId: "k" } }),
    ];
    const blocks = { k: null, w: [{ fromS: 2, toS: 7 }] };
    const crop = { speech: { takeId: "w", index: 0 }, end: "start" as const };
    const { times } = cropOf(takes, blocks, { ...crop, byS: 4.5 });
    const cropped = withTimes(takes, times);
    const shown = [takes[0]!, cropped[1]!];
    expect(cropOf(shown, blocks, { ...crop, byS: -4.5 }).byS).toBe(-4.5);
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

// Why this test matters: a take that waits cuts the one it goes on from. Pulled
// too near to its start, or past it, it cuts nothing any more: words that
// nobody heard are back, and the actor says them over the new ones.
describe("a take that waits and goes on from another", () => {
  /** Where the waiting take begins then, and how much is left of the other. */
  const pulled = (startS: number, wordS: number, kingSays: SpeechBlock[]) => {
    const takes = [
      take("k", "king", startS, 4, { shownS: 0.5 }),
      take("w", "king", startS + 0.5, 1, { waits: { cutsId: "k" } }),
    ];
    const blocks = { k: kingSays, w: [{ fromS: wordS, toS: 1 }] };
    const move = { speech: { takeId: "w", index: 0 }, byS: -9 };
    const { stoppedBy, times } = moveOf(takes, blocks, move);
    expect(stoppedBy).toBe("king");
    const startOf = (takeId: string) =>
      times.find((one) => one.takeId === takeId)?.to.startS;
    const beginsS = startOf("w")!;
    return { beginsS, leftS: beginsS - (startOf("k") ?? startS) };
  };

  // Why this test matters: a play has many takes of one actor. The last word
  // before the waiting take is then one of an earlier take, and the limit of
  // the take that is cut must hold all the same. That one comes along here, up
  // to the earlier one, which ends at 2.
  it.each([0, 0.15])(
    "leaves enough of that one also after an earlier take, first word at %s s",
    (wordS) => {
      const takes = [
        take("a", "king", 0, 2),
        take("k", "king", 3, 4, { shownS: 0.5 }),
        take("w", "king", 3.5, 1, { waits: { cutsId: "k" } }),
      ];
      const blocks = {
        a: [{ fromS: 0, toS: 2 }],
        k: [{ fromS: 1, toS: 3 }],
        w: [{ fromS: wordS, toS: 1 }],
      };
      const move = { speech: { takeId: "w", index: 0 }, byS: -9 };
      const { times } = moveOf(takes, blocks, move);
      const startOf = (takeId: string, startS: number) =>
        times.find((one) => one.takeId === takeId)?.to.startS ?? startS;
      expect(startOf("k", 3)).toBeCloseTo(2, 6);
      expect(startOf("w", 3.5)).toBeCloseTo(2.3, 6);
      expect(startOf("w", 3.5) - startOf("k", 3)).toBeGreaterThan(0.3 - 1e-6);
    },
  );

  // Why this test matters: a pull that is tried out and taken back has to leave
  // the play as it was. The take that is cut comes along both ways, so where
  // it began before the move back is no limit for the way back.
  it.each<[string, EditedTake[], SpeechBlock[]]>([
    ["is the first one", [], [{ fromS: 0.5, toS: 2.5 }]],
    [
      "shares its quiet with an earlier one",
      [take("a", "king", 0, 9)],
      [{ fromS: 1, toS: 2.5 }],
    ],
  ])(
    "comes back all the way where the one that is cut %s",
    (_, earlier, kingSays) => {
      const takes = [
        ...earlier,
        take("k", "king", 9, 3, { shownS: 0.3011 }),
        take("w", "king", 9.3011, 1, { waits: { cutsId: "k" } }),
      ];
      const blocks = {
        a: [{ fromS: 1, toS: 7 }],
        k: kingSays,
        w: [{ fromS: 0, toS: 1 }],
      };
      const speech = { takeId: "w", index: 0 };
      const there = moveOf(takes, blocks, { speech, byS: 3 });
      const moved = withTimes(takes, there.times);
      const [cut, waits] = moved.slice(-2) as [EditedTake, EditedTake];
      const shownS = waits.startS - cut.startS;
      const after = [...moved.slice(0, -2), { ...cut, shownS }, waits];
      const back = moveOf(after, blocks, { speech, byS: -3 });
      expect(back).toMatchObject({ byS: -3, stoppedBy: null });
      withTimes(after, back.times).forEach((one, i) => {
        expect(one.startS).toBeCloseTo(takes[i]!.startS, 9);
        expect(one.lengthS).toBeCloseTo(takes[i]!.lengthS, 9);
      });
    },
  );

  // Why this matters: at its stop exactly the least is left of the one that is
  // cut. After a pull to the right a rounding is missing from that, and the way
  // back to the stop was shut.
  it("goes back to its stop when a rounding is missing", () => {
    const fromS = 8.2358;
    const missingS = 1e-13;
    const takes = [
      take("k", "king", fromS, 3.7, { shownS: 0.3 - missingS }),
      take("w", "king", fromS + 0.3 - missingS, 3, { waits: { cutsId: "k" } }),
    ];
    expect(takes[1]!.startS - fromS).toBeLessThan(0.3);
    const blocks = {
      k: [{ fromS: 1.5, toS: 3 }],
      w: [{ fromS: 0, toS: 2.5 }],
    };
    const speech = { takeId: "w", index: 0 };
    const back = moveOf(takes, blocks, { speech, byS: -2 });
    expect(back).toMatchObject({ byS: -2, stoppedBy: null });
    const [cut, waits] = withTimes(takes, back.times);
    expect(waits!.startS - cut!.startS).toBeCloseTo(0.3, 9);
  });

  // Why this matters: a key that is held down pulls thirty times a second. Each
  // pull at the stop took a nanosecond more, was a step to undo, and after a
  // thousand of them the first take counted as replaced, its word with it.
  it("takes no more of the cut one with each pull at the stop", () => {
    const blocks = {
      k: [{ fromS: 0, toS: 0.15 }],
      w: [{ fromS: 0, toS: 2.5 }],
    };
    let takes = [
      take("k", "king", 2, 3.7, { shownS: 0.7 }),
      take("w", "king", 2.7, 3, { waits: { cutsId: "k" } }),
    ];
    let moves = 0;
    for (let n = 0; n < 100; n++) {
      const speech = { takeId: "w", index: 0 };
      const { byS, times } = moveOf(takes, blocks, { speech, byS: -0.1 });
      if (byS !== 0) moves++;
      takes = withTimes(takes, times);
    }
    expect(moves).toBeLessThan(8);
    expect(takes[1]!.startS - takes[0]!.startS).toBeGreaterThan(0.3 - 5e-9);
  });

  // One that is cut before its first word comes along when it begins after the
  // start of the scene, and stays a tenth of a millisecond behind that.
  it.each([
    ["its first word is short", [{ fromS: 0, toS: 0.11 }], 3.3],
    ["it is cut before its first word", [{ fromS: 1, toS: 3 }], 0.3001],
  ])(
    "leaves enough of that one to be cut where %s",
    (_, kingSays, fromLateS) => {
      for (const startS of [0, 3]) {
        // The first word at once, and after a quiet that gives way.
        for (const wordS of [0, 0.15]) {
          const { beginsS, leftS } = pulled(startS, wordS, kingSays);
          expect(beginsS).toBeCloseTo(startS === 0 ? 0.3 : fromLateS, 6);
          expect(leftS).toBeGreaterThan(0.3 - 1e-6);
        }
      }
    },
  );
});
