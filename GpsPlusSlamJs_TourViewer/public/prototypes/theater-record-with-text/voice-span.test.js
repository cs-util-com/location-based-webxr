import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { FRAME_S } from "../theater-prompter/ear.js";
import { SPAN, voiceSpan } from "./voice-span.js";

const ROOM = -60;
/** 50 values a second from 0 to `toS`: loud in each of `spans`. */
function framesOf(toS, spans, room = ROOM) {
  const n = Math.round(toS / FRAME_S);
  return Array.from({ length: n }, (_, i) => {
    const t = (i + 1) * FRAME_S;
    const on = spans.find(([a, b]) => t > a && t <= b + 1e-9);
    return { t, db: on ? (on[2] ?? -25) : room };
  });
}
const find = (frames, tapS, more = {}) => voiceSpan(frames, { beganS: 0, tapS, roomDb: ROOM, ...more });

describe("where the voice of a line lies", () => {
  // Why this test matters: the wait before the first word and before the tap is
  // a pause of the scene, and no part of the block.
  it("leaves out the wait before and after", () => {
    const span = find(framesOf(8, [[2, 4]]), 8);
    expect(span.fromS).toBeCloseTo(2 - SPAN.beforeS, 1);
    expect(span.toS).toBeCloseTo(4 + SPAN.afterS, 1);
  });

  // Why this test matters: a finger on the glass is as loud as a voice, and it
  // comes before the page hears of the tap.
  it("leaves out the tap on the glass", () => {
    const span = find(
      framesOf(6.1, [
        [1, 3],
        [5.9, 6.02, -15],
      ]),
      6,
    );
    expect(span.toS).toBeCloseTo(3 + SPAN.afterS, 1);
  });

  // Why this test matters: a tap right behind the last word: the room that is
  // kept after a voice must not reach into the sound of the tap.
  it("ends before a tap that follows at once", () => {
    const span = find(
      framesOf(3.4, [
        [1, 3],
        [3.12, 3.24, -15],
      ]),
      3.2,
    );
    expect(span.toS).toBeGreaterThanOrEqual(3);
    expect(span.toS).toBeLessThan(3.12);
  });

  // Why this test matters: the t of "crown to" or a held back last t is short
  // and stands alone, but it belongs to the word.
  it("keeps a short last sound right behind the word", () => {
    const span = find(
      framesOf(6, [
        [1, 3],
        [3.08, 3.14],
      ]),
      5,
    );
    expect(span.toS).toBeGreaterThan(3.14);
  });

  // Why this test matters: somebody who stops to think in the middle of a line
  // keeps both halves.
  it("keeps a long pause within the line", () => {
    const span = find(
      framesOf(9, [
        [1, 2],
        [5, 6],
      ]),
      8,
    );
    expect(span.fromS).toBeLessThan(1);
    expect(span.toS).toBeGreaterThan(6);
  });

  // Why this test matters: a knock on the phone long before the first word
  // would make a block that begins with silence.
  it("does not begin with a knock", () => {
    expect(
      find(
        framesOf(6, [
          [0.5, 0.56],
          [3, 4],
        ]),
        6,
      ).fromS,
    ).toBeGreaterThan(2.5);
  });

  // Why this test matters: the last sound of the King from the speaker arrives
  // when the own turn has begun already.
  it("leaves out the end of the voice before", () => {
    const frames = framesOf(6, [
      [0, 0.2],
      [2, 4],
    ]);
    expect(find(frames, 6, { isAfterVoice: true }).fromS).toBeGreaterThan(1.5);
  });

  // Why this test matters: a tap without a word is not a line.
  it("finds nothing where only the tap was heard", () => {
    expect(find(framesOf(3.1, [[2.9, 3.02, -10]]), 3)).toBeNull();
    expect(find([], 3)).toBeNull();
  });

  // Why this test matters: speech, hesitation, knock and tap in any mixture:
  // never a word cut off, never the tap inside.
  it("holds all words and no tap, wherever they lie", () => {
    const s = (min, max) => fc.integer({ min: min * 50, max: max * 50 }).map((n) => n / 50);
    fc.assert(
      fc.property(
        s(0.4, 5),
        s(0.3, 3),
        s(0.1, 3),
        s(0.3, 3),
        s(0.1, 6),
        s(0.04, 0.16),
        s(0, 0.08),
        (wait, a, gap, b, rest, tapLong, early) => {
          const first = wait + a;
          const last = first + gap + b;
          const thump = last + rest;
          const tapS = thump + early;
          const spans = [
            [wait, first],
            [first + gap, last],
            [thump, thump + tapLong, -12],
          ];
          const span = find(framesOf(thump + 0.5, spans), tapS);
          expect(span.fromS).toBeLessThanOrEqual(wait + 0.021);
          expect(span.fromS).toBeGreaterThanOrEqual(wait - SPAN.beforeS - 0.021);
          expect(span.toS).toBeGreaterThanOrEqual(Math.min(last, tapS - SPAN.tapLeadS) - 0.021);
          expect(span.toS).toBeLessThanOrEqual(Math.min(last + SPAN.afterS, thump) + 0.021);
        },
      ),
      { numRuns: 500 },
    );
  });
});
