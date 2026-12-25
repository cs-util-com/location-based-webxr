import { beforeAll, describe, expect, it } from "vitest";
import { loudnessOf, LOUDNESS } from "./finish";
import { findPitch, type VoicePitch } from "./pitch";
import { calmed, renderVoice } from "./render-voice";
import {
  factorOf,
  makeSpeech,
  type MadeSpeech,
} from "./test-support/made-speech";
import {
  loudestPause,
  onsetOffMs,
  peak,
  pitchAround,
  pitchOff,
  rms,
  rulerOff,
  sizeOff,
} from "./test-support/measure";
import { UNCHANGED, VOICE_RANGES, type VoiceSettings } from "./voice-settings";

interface Ready {
  readonly calm: Float32Array;
  readonly rate: number;
  readonly pitch: VoicePitch;
}

function prepare(samples: Float32Array, rate: number): Ready {
  const calm = calmed(samples, rate);
  return { calm, rate, pitch: findPitch(calm, rate) };
}

async function change(
  { calm, rate, pitch }: Ready,
  settings: Partial<VoiceSettings>,
): Promise<Float32Array> {
  const all = { ...UNCHANGED, ...settings };
  const out = await renderVoice(calm, rate, pitch, all);
  return out!;
}

const { pitch: PITCH, size: SIZE } = VOICE_RANGES;
const SPEAKERS = [90, 160, 250];
/** The corners of both ranges, and voices between them. */
const VOICES = [
  [PITCH.min, SIZE.min],
  [PITCH.min, SIZE.max],
  [PITCH.max, SIZE.min],
  [PITCH.max, SIZE.max],
  [10, 5],
  [-5, -4],
  [0, 5],
  [6, 0],
] as const;

describe("a changed voice over the corners of the ranges", () => {
  interface Row {
    readonly name: string;
    readonly spoken: MadeSpeech;
    readonly out: Float32Array;
    readonly pitch: number;
    readonly sizeOff: number[];
  }
  let rows: Row[];
  beforeAll(async () => {
    rows = [];
    for (const f0 of SPEAKERS) {
      const falling = makeSpeech({ f0, fall: 0.12 });
      const steady = makeSpeech({ f0 });
      const [a, b] = [falling, steady].map((s) => prepare(s.samples, s.rate));
      for (const [pitch, size] of VOICES) {
        const hz = f0 * factorOf(pitch);
        const flat = await change(b!, { pitch, size });
        rows.push({
          name: `${f0} Hz, pitch ${pitch}, size ${size}`,
          spoken: falling,
          out: await change(a!, { pitch, size }),
          pitch,
          sizeOff: sizeOff(steady, flat, hz, size),
        });
      }
    }
  }, 120_000);

  // Why this test matters: the pitch slider must do what it says for any
  // voice.
  it("has the pitch that was asked for, within 1 %", () => {
    for (const { name, spoken, out, pitch } of rows) {
      expect(pitchOff(spoken, out, pitch), name).toBeLessThan(0.01);
    }
  });

  // Why this test matters: the mouth and the other voices keep the
  // recording's clock, so not one sample may be gained or lost.
  it("is as long as the recording, to the sample", () => {
    for (const { name, spoken, out } of rows) {
      expect(out.length, name).toBe(spoken.samples.length);
    }
  });

  // Why this test matters: consonants carry the words; late ones are what
  // makes a changed voice hard to follow.
  it("starts its consonants within 5 ms of the recording", () => {
    for (const { name, spoken, out } of rows) {
      expect(onsetOffMs(spoken, out), name).toBeLessThan(5);
    }
  });

  // Why this test matters: a hum or a ring in a pause is heard at once.
  it("leaves the pauses quiet, below -60 dB", () => {
    for (const { name, spoken, out } of rows) {
      expect(loudestPause(spoken, out), name).toBeLessThan(1e-3);
    }
  });

  // Why this test matters: a loudspeaker cuts what is above 1, which crackles.
  it("stays below full scale, with no broken sample", () => {
    for (const { name, out } of rows) {
      expect(out.every(Number.isFinite), name).toBe(true);
      expect(peak(out), name).toBeLessThanOrEqual(0.9001);
    }
  });

  // Why this test matters: resonances that stay behind, or follow the pitch,
  // are what makes vowels hard to understand. This is the test that tells a
  // good pitch hint for the library from a bad one: with the voice's whole
  // pitch in place of half of it the mean is above 1.
  it("moves the resonances as asked, half a semitone off in the mean", () => {
    const all = rows.flatMap((r) => r.sizeOff);
    const mean = all.reduce((a, b) => a + b, 0) / all.length;
    expect(
      mean,
      JSON.stringify(rows.map((r) => [r.name, r.sizeOff])),
    ).toBeLessThan(0.6);
  });

  // Why this test matters: the numbers above are worth something only if the
  // ruler finds resonances that are where they should be.
  it("is measured with a ruler that is right within half a semitone", () => {
    for (const f0 of SPEAKERS) {
      for (const [pitch, size] of VOICES) {
        const off = rulerOff(f0 * factorOf(pitch), size);
        expect(Math.max(...off), `${f0} ${pitch} ${size}`).toBeLessThan(0.5);
      }
    }
  });
});

describe("roughness and tremble", () => {
  // Why this test matters: Rough has to be heard in the voice only, at a
  // fraction of the pitch, and must not silence it.
  it("roughens the vowels at half the pitch and leaves the consonants", async () => {
    const speech = makeSpeech({ f0: 140 });
    const { rate, vowels, consonants } = speech;
    const ready = prepare(speech.samples, rate);
    const smooth = await change(ready, {});
    const rough = await change(ready, { rough: 1 });
    const { from, to } = vowels[0]!;
    const middle = (from + to) >> 1;
    const pitch = (samples: Float32Array, about: number): number =>
      pitchAround({ samples, rate }, middle, about);
    // Two periods apart it repeats, one period apart it does not.
    expect(pitch(rough, 70)).toBeCloseTo(70, 0);
    expect(pitch(smooth, 140)).toBeCloseTo(140, 0);
    const hiss = consonants[0]!;
    const louder = (a: number, b: number): number =>
      rms(rough, hiss.from + a, hiss.from + b) /
      rms(smooth, hiss.from + a, hiss.from + b);
    expect(louder(1000, 2500) / louder(2500, 4000)).toBeCloseTo(1, 2);
  });

  // Why this test matters: an old voice wavers; one that does not sounds like
  // the speaker.
  it("makes the loudness of a steady tone go up and down 5.2 times a second", async () => {
    const rate = 16000;
    const tone = Float32Array.from(
      { length: 4 * rate },
      (_, n) => 0.3 * Math.sin((2 * Math.PI * 200 * n) / rate),
    );
    const out = await change(prepare(tone, rate), { tremble: 1 });
    const loud = Array.from({ length: 200 }, (_, i) =>
      rms(out, rate + 160 * i, rate + 160 * (i + 1)),
    );
    const middle = (Math.max(...loud) + Math.min(...loud)) / 2;
    const rises = loud.filter(
      (v, i) => i > 0 && loud[i - 1]! < middle && v >= middle,
    );
    expect(rises.length).toBeGreaterThanOrEqual(10);
    expect(rises.length).toBeLessThanOrEqual(11);
    expect(Math.min(...loud) / Math.max(...loud)).toBeCloseTo(0.7, 1);
  });
});

describe("what happens around the change", () => {
  const speech = makeSpeech({ f0: 130, fall: 0.1 });

  // Why this test matters: of two voices the louder one always seems better.
  it("makes every voice equally loud, within 1 dB", async () => {
    const ready = prepare(speech.samples, speech.rate);
    for (const settings of [
      { pitch: 6, size: 3 },
      { pitch: -8, size: -6 },
      { pitch: 12, size: 7, rough: 1, tremble: 1 },
    ]) {
      const loud = loudnessOf(await change(ready, settings), speech.rate);
      expect(Math.abs(loud - LOUDNESS), JSON.stringify(settings)).toBeLessThan(
        1,
      );
    }
  });

  // Why this test matters: the recording is the one thing that must survive.
  it("never writes into the recording, nor into what is kept of it", async () => {
    const before = speech.samples.slice();
    const ready = prepare(speech.samples, speech.rate);
    const calm = ready.calm.slice();
    await change(ready, { pitch: 10, size: 5, rough: 1, tremble: 1 });
    expect(speech.samples).toEqual(before);
    expect(ready.calm).toEqual(calm);
  });

  // Why this test matters: there is one engine; two voices asked for at once
  // must not run through it together.
  it("gives two voices asked for at once the same as one after another", async () => {
    const other = makeSpeech({ f0: 210, rate: 16000 });
    const [a, b] = [speech, other].map((s) => prepare(s.samples, s.rate));
    const wish = { pitch: 7, size: -2 };
    const alone = [await change(a!, wish), await change(b!, wish)];
    const goOn = async (): Promise<boolean> => {
      await new Promise((resolve) => setTimeout(resolve));
      return true;
    };
    const all = { ...UNCHANGED, ...wish };
    const together = await Promise.all(
      [a!, b!].map((r) => renderVoice(r.calm, r.rate, r.pitch, all, goOn)),
    );
    expect(together).toEqual(alone);
  });

  // Why this test matters: a voice nobody wants any more holds up the next.
  it("ends early when it is told to, and the next one is right", async () => {
    const ready = prepare(speech.samples, speech.rate);
    const { calm, rate, pitch } = ready;
    const wish = { ...UNCHANGED, pitch: 5 };
    const no = (): Promise<boolean> => Promise.resolve(false);
    expect(await renderVoice(calm, rate, pitch, wish, no)).toBeNull();
    const after = await change(ready, wish);
    expect(pitchOff(speech, after, 5)).toBeLessThan(0.01);
  });
});

describe("odd recordings", () => {
  const at = (n: number, f: (i: number) => number): Float32Array =>
    Float32Array.from({ length: n }, (_, i) => f(i));
  const odd: Record<string, Float32Array> = {
    nothing: new Float32Array(0),
    "one sample": new Float32Array([0.5]),
    "a few samples": at(50, () => 0.3),
    silence: new Float32Array(20000),
    "a constant": at(20000, () => 0.7),
    "values that are no numbers": at(20000, (i) =>
      i % 100 === 0 ? NaN : i % 333 === 0 ? Infinity : Math.sin(i / 60),
    ),
    "far too loud": at(20000, (i) => 40 * Math.sin(i / 50)),
    "hiss only": at(20000, (i) => ((i * 7919) % 1000) / 1000 - 0.5),
    "a very high tone": at(20000, (i) => Math.sin(i * 1.3)),
    "a low hum": at(30000, (i) => 0.5 * Math.sin((i * Math.PI) / 480)),
  };

  // Why this test matters: a pocket, a knock or a broken file must end in
  // sound or silence, never in a crash or a howl.
  it.each(Object.keys(odd))(
    "gives finite sound of the same length for %s",
    async (name) => {
      for (const rate of [48000, 44100, 16000, 8000]) {
        const ready = prepare(odd[name]!, rate);
        for (const pitch of [PITCH.min, PITCH.max]) {
          const wish = { pitch, size: -pitch / 2, rough: 1, tremble: 1 };
          const out = await change(ready, wish);
          expect(out.length).toBe(odd[name]!.length);
          expect(out.every(Number.isFinite)).toBe(true);
          expect(peak(out)).toBeLessThanOrEqual(0.9001);
        }
      }
    },
    60_000,
  );

  // Why this test matters: raising a silent recording to the loudness of
  // speech would play its noise as a roar.
  it("leaves silence silent", async () => {
    const wish = { pitch: 10, size: 5, rough: 1, tremble: 1 };
    const out = await change(prepare(odd["silence"]!, 48000), wish);
    expect(peak(out)).toBeLessThan(1e-4);
  });
});
