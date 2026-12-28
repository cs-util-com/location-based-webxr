/**
 * Why these tests matter: what is found here is all that is heard of a line. A
 * word that is cut off is lost for the play, and the finger on the glass is as
 * loud as a voice.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  AFTER_S,
  BEFORE_S,
  TAP_LEAD_S,
  voiceSpan,
  type LoudFrame,
  type OwnTurn,
} from "./voice-span";

const ROOM = -60;
type Loud = readonly [fromS: number, toS: number, db?: number];

/** 50 values a second from 0 to `toS`: loud in each of `spans`. */
const framesOf = (toS: number, spans: readonly Loud[]): LoudFrame[] =>
  Array.from({ length: Math.round(toS / 0.02) }, (_, i) => {
    const t = (i + 1) * 0.02;
    const on = spans.find(([a, b]) => t > a && t <= b + 1e-9);
    return { t, db: on ? (on[2] ?? -25) : ROOM };
  });
const find = (spans: readonly Loud[], tapS: number, more?: Partial<OwnTurn>) =>
  voiceSpan(framesOf(tapS + 0.3, spans), {
    ...{ beganS: 0, tapS, roomDb: ROOM },
    ...more,
  });

describe("where the voice of a line lies", () => {
  it("is without the wait before and after, and with a pause in it", () => {
    const span = find([[2, 3], [5, 6]], 9)!; // prettier-ignore
    expect(span.fromS).toBeCloseTo(2 - BEFORE_S, 1);
    expect(span.toS).toBeCloseTo(6 + AFTER_S, 1);
  });

  it("is without the finger on the glass", () => {
    expect(find([[1, 3], [5.9, 6.02, -15]], 6)!.toS).toBeCloseTo(3.2, 1); // prettier-ignore
    const near = find([[1, 3], [3.12, 3.24, -15]], 3.2)!; // prettier-ignore
    expect(near.toS).toBeGreaterThanOrEqual(3);
    expect(near.toS).toBeLessThan(3.12);
  });

  // Why this test matters: this word is lost to the ear, and nothing in the
  // loudness tells it from a finger. The limit may only move on purpose.
  it("is without a last word that begins right before the tap", () => {
    const upTo = (fromS: number) =>
      find([[1, 3], [fromS, fromS + 0.14]], 4)!.toS; // prettier-ignore
    expect(upTo(3.82)).toBeCloseTo(3 + AFTER_S, 1);
    expect(upTo(3.76)).toBeGreaterThanOrEqual(3.9);
    // Without quiet before it it is the end of the word.
    expect(find([[1, 3.8], [3.84, 3.94]], 4)!.toS).toBeGreaterThan(3.9); // prettier-ignore
  });

  it("is without knocks, but with a short last sound of the word", () => {
    expect(find([[0.5, 0.56], [3, 4]], 6)!.fromS).toBeGreaterThan(2.5); // prettier-ignore
    expect(find([[1, 3], [4, 4.06]], 6)!.toS).toBeLessThan(3.3); // prettier-ignore
    expect(find([[1, 3], [3.08, 3.14]], 5)!.toS).toBeGreaterThan(3.14); // prettier-ignore
  });

  it("is without the end of the voice before", () => {
    const spans: Loud[] = [[0, 0.2], [2, 4]]; // prettier-ignore
    expect(find(spans, 6, { isAfterVoice: true })!.fromS).toBeGreaterThan(1.5);
    expect(find(spans, 6)!.fromS).toBe(0);
  });

  it("is nowhere when only the tap was heard, or nothing", () => {
    expect(find([[2.9, 3.02, -10]], 3)).toBeNull();
    expect(find([], 3)).toBeNull();
    // Without a room that is known only a voice itself is one.
    expect(find([[1, 2]], 3, { roomDb: null })).not.toBeNull();
    expect(find([[1, 2, -55]], 3, { roomDb: null })).toBeNull();
  });

  // Why this test matters: while the phone is busy nothing is measured. A word
  // in that time is on the tape, and must not become a silent rest.
  it("reaches over what was not measured beside it", () => {
    const without = (fromS: number, toS: number, spans: readonly Loud[]) =>
      voiceSpan(
        framesOf(6.3, spans).filter(({ t }) => t <= fromS || t > toS),
        { beganS: 0, tapS: 6, roomDb: ROOM },
      );
    const said: Loud[] = [[2, 4]];
    expect(without(4, 5, said)!.toS).toBeGreaterThanOrEqual(5);
    expect(without(1, 2, said)!.fromS).toBeLessThanOrEqual(1);
    // Up to the tap, and between a word and what may be the next one.
    expect(without(4, 6, said)!.toS).toBeCloseTo(6 - TAP_LEAD_S);
    const cut: Loud[] = [[2, 4], [5.85, 5.95]]; // prettier-ignore
    expect(without(4.2, 5.84, cut)!.toS).toBeGreaterThan(5.9);
    // Far from the voice it is part of the wait.
    expect(without(0.2, 1, said)!.fromS).toBeCloseTo(2 - BEFORE_S, 1);
    expect(without(5, 5.5, said)!.toS).toBeCloseTo(4 + AFTER_S, 1);
    expect(without(1, 5, [])).toBeNull();
    // The finger after it is still none of it.
    const tapped: Loud[] = [[2, 4], [5.9, 6.02, -12]]; // prettier-ignore
    expect(without(1, 2, tapped)!.toS).toBeCloseTo(4 + AFTER_S, 1);
  });

  const s = (min: number, max: number) =>
    fc
      .integer({ min: Math.round(min * 50), max: Math.round(max * 50) })
      .map((n) => n / 50);

  // The prototype page is the measure.
  it("is where the prototype finds it", async () => {
    const url = new URL(
      "../../public/prototypes/theater-record-with-text/voice-span.js",
      import.meta.url,
    );
    const was = (await import(/* @vite-ignore */ url.href)) as {
      voiceSpan: typeof voiceSpan;
    };
    const sound = fc.tuple(s(0, 0.6), s(0.02, 0.6), fc.constantFrom(-20, -51));
    let found = 0;
    fc.assert(
      fc.property(
        fc.array(sound, { maxLength: 8, size: "max" }),
        s(0, 0.4),
        s(0, 0.4),
        fc.boolean(),
        fc.constantFrom(null, -60, -45),
        (sounds, beganS, restS, isAfterVoice, roomDb) => {
          let at = 0;
          const spans = sounds.map(([quietS, longS, db]): Loud => {
            const fromS = at + quietS;
            at = fromS + longS;
            return [fromS, at, db];
          });
          const tapS = Math.max(beganS, at - 0.2 + restS);
          const frames = framesOf(at + 0.5, spans);
          const turn = { beganS, tapS, roomDb, isAfterVoice };
          const span = voiceSpan(frames, turn);
          expect(span).toEqual(was.voiceSpan(frames, turn));
          found += span === null ? 0 : 1;
        },
      ),
      { numRuns: 3000 },
    );
    expect(found).toBeGreaterThan(1000);
  });

  it("holds all words and no tap, wherever they lie", () => {
    fc.assert(
      fc.property(
        ...([s(0.4, 5), s(0.3, 3), s(0.1, 3), s(0.3, 3), s(0.1, 6)] as const),
        ...([s(0.04, 0.16), s(0, 0.08)] as const),
        (wait, a, gap, b, rest, tapLong, early) => {
          const last = wait + a + gap + b;
          const thump = last + rest;
          const tapS = thump + early;
          const span = find(
            [
              [wait, wait + a],
              [wait + a + gap, last],
              [thump, thump + tapLong, -12],
            ],
            tapS,
          )!;
          expect(span.fromS).toBeLessThanOrEqual(wait + 0.021);
          expect(span.fromS).toBeGreaterThanOrEqual(wait - BEFORE_S - 0.021);
          expect(span.toS).toBeGreaterThanOrEqual(
            Math.min(last, tapS - TAP_LEAD_S) - 0.021,
          );
          expect(span.toS).toBeLessThanOrEqual(
            Math.min(last + AFTER_S, thump) + 0.021,
          );
        },
      ),
      { numRuns: 500 },
    );
  });
});
