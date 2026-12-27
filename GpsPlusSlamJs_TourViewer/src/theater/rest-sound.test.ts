/**
 * Why these tests matter: a hole of silence, a click, or half a word that was
 * cut away is what everybody hears first in a scene that was cut.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { clipSecond, stretchesOf, type Pause } from "./clip-time";
import { heardPieces, type HeardPiece } from "./rest-sound";
import type { SpeechBlock } from "./speech-lanes";

/** How loud `piece` is `s` seconds after the start of the take. */
function weightAt(piece: HeardPiece, s: number): number {
  const { atS, lengthS, fadeInS = 0, fadeOutS = 0 } = piece;
  const [inS, leftS] = [s - atS, atS + lengthS - s];
  if (inS < 0 || leftS < 0) return 0;
  return Math.min(
    1,
    fadeInS > 0 ? inS / fadeInS : 1,
    fadeOutS > 0 ? leftS / fadeOutS : 1,
  );
}
const heardAt = (pieces: readonly HeardPiece[], s: number) =>
  pieces.flatMap((piece) => {
    const weight = weightAt(piece, s);
    return weight > 0 ? [{ weight, t: piece.voiceS + s - piece.atS }] : [];
  });
const loudness = (pieces: readonly HeardPiece[], s: number): number =>
  heardAt(pieces, s).reduce((sum, { weight }) => sum + weight, 0);

/** Speaks from 1 to 2 and from 3 to 4, of five seconds. */
const SAID = [
  { fromS: 1, toS: 2 },
  { fromS: 3, toS: 4 },
];
const piecesOf = (pauses: readonly Pause[], more: { fromS?: number } = {}) => {
  const clip = { pauses, ...more };
  return heardPieces(clip, clipSecond(clip, 5), SAID, 5);
};

describe("what is heard of a take", () => {
  it("is the recording alone where nothing was changed", () => {
    expect(heardPieces({}, 3, SAID, 5)).toEqual([
      { atS: 0, lengthS: 3, voiceS: 0 },
    ]);
  });

  it("begins softly when it begins in the middle of its recording", () => {
    expect(piecesOf([], { fromS: 1.5 })).toEqual([
      { atS: 0, lengthS: 3.5, voiceS: 1.5, fadeInS: 0.04 },
    ]);
  });

  it("goes over once, in the middle of a shorter rest", () => {
    const pieces = piecesOf([{ fromS: 2, toS: 3, lengthS: 0.4 }]);
    expect(pieces).toHaveLength(2);
    expect(pieces[0]).toMatchObject({ atS: 0, voiceS: 0, fadeOutS: 0.04 });
    expect(pieces[0]!.lengthS).toBeCloseTo(2.22, 9);
    expect(pieces[1]!.atS).toBeCloseTo(2.18, 9);
    expect(pieces[1]!.voiceS).toBeCloseTo(2.78, 9);
  });

  it("fills a longer rest with other quiet of the take", () => {
    const pieces = piecesOf([{ fromS: 2, toS: 3, lengthS: 6 }]);
    for (let s = 2; s < 8; s += 0.013) {
      const now = heardAt(pieces, s);
      expect(loudness(pieces, s)).toBeCloseTo(1, 6);
      const isSaid = now.some(({ t }) =>
        SAID.some(({ fromS, toS }) => t > fromS + 1e-6 && t < toS - 1e-6),
      );
      expect(isSaid).toBe(false);
    }
    expect(heardAt(pieces, 8.5)[0]!.t).toBeCloseTo(3.5, 9);
  });

  it("is quiet where a word was cropped, for as long as that lasted", () => {
    const pieces = piecesOf([{ fromS: 1.6, toS: 2, lengthS: 0.4 }]);
    // What is left of the word is over when the crop begins.
    for (let s = 1.6; s < 2; s += 0.011) {
      for (const { t } of heardAt(pieces, s)) {
        expect(t <= 1 + 1e-6 || (t >= 2 - 1e-6 && t <= 3 + 1e-6)).toBe(true);
      }
      expect(loudness(pieces, s)).toBeCloseTo(1, 6);
    }
    expect(heardAt(pieces, 1.5)).toEqual([{ weight: 1, t: 1.5 }]);
    expect(heardAt(pieces, 3.2)[0]!.t).toBeCloseTo(3.2, 9);
  });

  it("is silent in a rest where it is not known who speaks when", () => {
    const pauses = [{ fromS: 2, toS: 3, lengthS: 6 }];
    const pieces = heardPieces({ pauses }, 10, null, 5);
    expect(pieces).toHaveLength(2);
    expect(loudness(pieces, 5)).toBe(0);
    expect(loudness(pieces, 1.99)).toBeCloseTo(0.25, 6);
  });

  // Why this test matters: of a take that was cut in a rest another phone gets
  // the recording only up to there, though the rest reaches further.
  it("reads nothing behind the end of a recording that ends in a rest", () => {
    const clip = { pauses: [{ fromS: 2, toS: 3, lengthS: 3 }] };
    for (const recordedS of [2.1, 2.5, 2.9]) {
      const pieces = heardPieces(clip, 4.5, [SAID[0]!], recordedS);
      for (const { voiceS, lengthS } of pieces) {
        expect(voiceS + lengthS).toBeLessThanOrEqual(recordedS + 1e-9);
      }
    }
  });

  it("is the same each time", () => {
    const pauses = [{ fromS: 2, toS: 3, lengthS: 9 }];
    expect(piecesOf(pauses)).toEqual(piecesOf(pauses));
  });
});

const n = (min: number, max: number) => fc.double({ min, max, noNaN: true });

// Why this test matters: rests and crops come in any order and size. Together
// the pieces have to be one sound, as loud everywhere as the room was.
it("holds together over any rests", () => {
  const spoken = fc
    .array(fc.tuple(n(0.15, 2), n(0.2, 2), n(0, 1), n(0, 1), n(0.001, 8)), {
      ...{ minLength: 1, maxLength: 6 },
    })
    .map((parts) => {
      const blocks: SpeechBlock[] = [];
      const pauses: Pause[] = [];
      let t = 0.5;
      for (const [quietS, saidS, cutA, cutB, lengthS] of parts) {
        const fromS = t + quietS;
        const toS = fromS + saidS;
        // Of the word at least a third is left.
        const a = fromS + (cutA > 0.5 ? cutA * saidS * 0.3 : 0);
        const b = toS - (cutB > 0.5 ? cutB * saidS * 0.3 : 0);
        blocks.push({ fromS, toS });
        const before = pauses.at(-1);
        // One rest from the end of the one before to this one.
        if (before) pauses[pauses.length - 1] = { ...before, toS: a };
        else pauses.push({ fromS: t, toS: a, lengthS });
        pauses.push({ fromS: b, toS: toS + 0.1, lengthS });
        t = toS + 0.1;
      }
      return { blocks, pauses, recordedS: t + 0.5 };
    });
  fc.assert(
    fc.property(spoken, n(0.2, 1), ({ blocks, pauses, recordedS }, share) => {
      const lengthS = share * clipSecond({ pauses }, recordedS);
      const pieces = heardPieces({ pauses }, lengthS, blocks, recordedS);
      for (const { atS, lengthS: longS, fadeInS = 0, fadeOutS = 0 } of pieces) {
        expect(atS).toBeGreaterThanOrEqual(0);
        expect(atS + longS).toBeLessThanOrEqual(lengthS + 1e-9);
        expect(fadeInS + fadeOutS).toBeLessThanOrEqual(longS + 1e-9);
      }
      for (const { voiceS, lengthS: longS } of pieces) {
        expect(voiceS).toBeGreaterThanOrEqual(-1e-9);
        expect(voiceS + longS).toBeLessThanOrEqual(recordedS + 1e-6);
      }
      const plays = stretchesOf({ pauses }, lengthS).filter(
        ({ atS, untilS }) => untilS - atS >= 0.08,
      );
      const isSaid = (t: number): boolean =>
        blocks.some(({ fromS, toS }) => t > fromS + 1e-6 && t < toS - 1e-6);
      const seconds = Array.from(
        { length: 301 },
        (_, i) => (i / 300) * lengthS,
      );
      // From silence and into it at the two ends of the take.
      for (const s of seconds.filter((o) => o > 0.05 && o < lengthS - 0.05)) {
        expect(loudness(pieces, s)).toBeCloseTo(1, 5);
      }
      for (const s of seconds) {
        const play = plays.find((o) => o.atS <= s && s <= o.untilS);
        const t = play ? play.takeS + s - play.atS : NaN;
        const others = heardAt(pieces, s).filter(
          (one) => !(Math.abs(one.t - t) < 1e-6),
        );
        expect(others.some((one) => isSaid(one.t))).toBe(false);
        const isInside = play && s - play.atS > 0.04 && play.untilS - s > 0.04;
        // Nothing but the recording, as loud as it is.
        expect(isInside && others.length > 0).toBeFalsy();
        expect(isInside ? loudness(pieces, s) : 1).toBeCloseTo(1, 6);
      }
    }),
  );
});
