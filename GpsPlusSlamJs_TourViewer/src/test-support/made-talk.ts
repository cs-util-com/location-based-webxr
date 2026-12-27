/**
 * Test-only: somebody who says a few words, rests, and goes on, in a room
 * that is never quite silent. When what is said is known exactly. The words
 * are those of `makeSpeech`: vowels, hissing consonants, a short burst.
 */
import { mulberry32 } from "gps-plus-slam-app-framework/utils/mulberry32";
import type { Sound } from "../theater/mic-recorder";
import { makeSpeech } from "../theater/voice/test-support/made-speech";

/** Seconds. */
interface Said {
  readonly fromS: number;
  readonly toS: number;
}
export interface MadeTalk {
  readonly sound: Sound;
  readonly recordedS: number;
  /** From the first sound of each phrase to its last. */
  readonly phrases: readonly Said[];
  /** Everything in them that is not silent. */
  readonly sounds: readonly Said[];
}

const RATE = 8_000;

/** Says one phrase after each of `rests`, seconds, the `n`th one as loud as
 *  `levels` say (again from the front when they are over). `room` is how loud
 *  the room is, a part of full scale; `endS` comes after the last phrase. */
export function makeTalk({
  rests,
  levels = [1],
  room = 0.003,
  endS = 1,
  seed = 1,
}: {
  readonly rests: readonly number[];
  readonly levels?: readonly number[];
  readonly room?: number;
  readonly endS?: number;
  readonly seed?: number;
}): MadeTalk {
  const said = makeSpeech({ rate: RATE });
  const all = [...said.vowels, ...said.consonants]
    .map(({ from, to }) => ({ from, to }))
    .sort((a, b) => a.from - b.from);
  const from = all[0]!.from;
  const to = all.at(-1)!.to;
  const phrase = said.samples.subarray(from, to);
  const lengthS = phrase.length / RATE;
  const recordedS = rests.reduce((sum, s) => sum + s + lengthS, endS);
  const random = mulberry32(seed);
  const samples = Float32Array.from(
    { length: Math.round(recordedS * RATE) },
    () => (random() * 2 - 1) * Math.sqrt(3) * room,
  );
  let atS = 0;
  const phrases: Said[] = [];
  const sounds: Said[] = [];
  rests.forEach((restS, n) => {
    atS += restS;
    const start = Math.round(atS * RATE);
    const level = levels[n % levels.length]!;
    phrase.forEach((v, i) => (samples[start + i]! += level * v));
    phrases.push({ fromS: atS, toS: atS + lengthS });
    for (const one of all) {
      sounds.push({
        fromS: atS + (one.from - from) / RATE,
        toS: atS + (one.to - from) / RATE,
      });
    }
    atS += lengthS;
  });
  return { sound: { samples, rate: RATE }, recordedS, phrases, sounds };
}
