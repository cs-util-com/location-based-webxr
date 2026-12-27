/**
 * Why these tests matter: a speech is moved and cut where these blocks say.
 * A block that ends too early cuts off a word, one that swallows a rest takes
 * the rest from whoever wants to pull it, and one where nobody speaks lets
 * silence be moved about.
 */
import { mulberry32 } from "gps-plus-slam-app-framework/utils/mulberry32";
import { describe, expect, it } from "vitest";
import { makeTalk, type MadeTalk } from "../test-support/made-talk";
import { speechBlocks, type SpeechLimits } from "./speech-blocks";
import { ROOM_S, type SpeechBlock } from "./speech-lanes";
import { measureVoice, STEP_S } from "./voice-loudness";

const blocksOf = (talk: MadeTalk, limits?: SpeechLimits) =>
  speechBlocks(measureVoice(talk.sound), talk.recordedS, limits);

/** How many seconds of what is said lie in no block, at the worst place. */
const worstCutS = (talk: MadeTalk, blocks: readonly SpeechBlock[]): number =>
  Math.max(
    ...talk.sounds.map(({ fromS, toS }) => {
      const heardS = blocks.reduce(
        (sum, b) =>
          sum + Math.max(0, Math.min(b.toS, toS) - Math.max(b.fromS, fromS)),
        0,
      );
      return toS - fromS - heardS;
    }),
  );

describe("the speeches of a take", () => {
  it("are what is said between two rests, with a little room", () => {
    const talk = makeTalk({ rests: [1, 0.8, 2] });
    const blocks = blocksOf(talk);
    expect(blocks).toHaveLength(3);
    blocks.forEach(({ fromS, toS }, i) => {
      const said = talk.phrases[i]!;
      // A step of the loudness is the most that they can be off.
      expect(Math.abs(fromS - (said.fromS - ROOM_S))).toBeLessThan(
        1.5 * STEP_S,
      );
      expect(Math.abs(toS - (said.toS + ROOM_S))).toBeLessThan(1.5 * STEP_S);
    });
    expect(worstCutS(talk, blocks)).toBe(0);
  });

  it("are whole milliseconds and lie apart, within the recording", () => {
    const talk = makeTalk({ rests: [0.02, 0.33, 0.5], endS: 0.01 });
    const blocks = blocksOf(talk);
    let last = 0;
    for (const { fromS, toS } of blocks) {
      expect(fromS).toBeGreaterThanOrEqual(last);
      expect(toS).toBeGreaterThan(fromS);
      expect(fromS * 1000).toBeCloseTo(Math.round(fromS * 1000), 6);
      last = toS;
    }
    expect(last).toBeLessThanOrEqual(talk.recordedS);
  });

  // Why this test matters: whoever acts along with the others says one short
  // line in a minute. Measured by its average that take is a quiet room.
  it("are found in a long take with one short line", () => {
    const blocks = blocksOf(makeTalk({ rests: [90], endS: 60 }));
    expect(blocks).toHaveLength(1);
  });

  it("are found in a take without a rest", () => {
    const talk = makeTalk({ rests: [0], endS: 0 });
    const blocks = blocksOf(talk);
    expect(blocks).toHaveLength(1);
    expect(worstCutS(talk, blocks)).toBeLessThan(STEP_S);
  });

  it("are none in a room in which nobody speaks, and in silence", () => {
    const random = mulberry32(5);
    const samples = Float32Array.from(
      { length: 32_000 },
      () => (random() * 2 - 1) * 0.008,
    );
    const hum = measureVoice({ samples, rate: 8_000 });
    expect(speechBlocks(hum, 4)).toEqual([]);
    expect(speechBlocks(null, 4)).toEqual([]);
  });

  it("leave out a click", () => {
    const talk = makeTalk({ rests: [2], endS: 2 });
    talk.sound.samples.fill(0.5, 8_000, 8_080);
    expect(blocksOf(talk)).toHaveLength(1);
  });
});

/** A play is spoken loudly and softly, near the phone and far from it. Some of
 *  the lines are a tenth as loud as others of the same take. */
const RESTS = [1, 0.6, 1.5, 0.8];
const TALKS: readonly MadeTalk[] = [
  makeTalk({ rests: RESTS, room: 0.001 }),
  makeTalk({ rests: RESTS, room: 0.01 }),
  makeTalk({ rests: RESTS, room: 0.003, levels: [1, 0.3, 1, 0.5] }),
  makeTalk({ rests: RESTS, room: 0.01, levels: [1, 0.3] }),
  makeTalk({ rests: RESTS, room: 0.001, levels: [1, 0.1] }),
  makeTalk({ rests: RESTS, room: 0.003, levels: [0.1] }),
];

describe("the limits", () => {
  const limitsOf = (quietS: number, by: number): SpeechLimits => ({
    ...{ quietS, level: 0.05 * by, overRoom: 2 * by },
  });

  // Why this test matters: what lies in no block falls silent when the rest
  // that it is in is pulled.
  it.each([0.2, 0.25, 0.3, 0.4, 0.5])(
    "cut no word by more than a step at %s s of quiet",
    (quietS) => {
      for (const talk of TALKS) {
        const blocks = blocksOf(talk, limitsOf(quietS, 1));
        expect(worstCutS(talk, blocks)).toBeLessThan(STEP_S);
      }
    },
  );

  it.each([0.2, 0.3, 0.4, 0.5])(
    "never join two phrases with 0.6 s between them, at %s s of quiet",
    (quietS) => {
      for (const talk of TALKS) {
        for (const { fromS, toS } of blocksOf(talk, limitsOf(quietS, 1))) {
          const said = talk.phrases.filter(
            (o) => o.fromS < toS && fromS < o.toS,
          );
          expect(said).toHaveLength(1);
        }
      }
    },
  );

  it("may be half of what they are, but not twice as much", () => {
    const worst = (by: number): number =>
      Math.max(
        ...TALKS.map((talk) =>
          worstCutS(talk, blocksOf(talk, limitsOf(0.3, by))),
        ),
      );
    expect(worst(0.5)).toBeLessThan(STEP_S);
    // Whole soft words are lost.
    expect(worst(2)).toBeGreaterThan(0.5);
  });
});
