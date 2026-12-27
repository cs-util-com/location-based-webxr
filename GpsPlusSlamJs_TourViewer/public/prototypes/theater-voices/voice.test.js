import { beforeAll, describe, expect, it } from "vitest";

import { makeSpeech, noise } from "./made-speech.js";
import { onsetNear, peak, pitchAround, rms } from "./measure.js";
import { trackPitch } from "./pitch.js";
import { analyse, LOUDNESS, loudnessOf, render, speechSpan } from "./render.js";
import { BASES, measureVoice, worst } from "./sweep.js";

const PLAIN = { pitch: 0, size: 0, rough: 0, tremble: 0 };
/** Base pitches, and the corners of both sliders with the squirrel, the boar
 *  and one slider alone between them; `sweep.js` does the rest. */
const SPEAKERS = [90, 160, 250];
const VOICES = [[-8, -6], [-8, 7], [12, -6], [12, 7], [10, 5], [-5, -4], [0, 5], [6, 0]];

/** How far each vowel is from its pitch, as a part of it, and what the tracker
 *  says in the middle of everything else, where 0 is right. */
function heard(track, parts) {
  const at = (part) => track.f0[Math.round(((part.from + part.to) >> 1) / track.hop)];
  const vowels = parts.filter((part) => part.kind === "vowel");
  return {
    off: vowels.map((part) => Math.abs(at(part) / part.pitchAt((part.from + part.to) >> 1) - 1)),
    others: parts.filter((part) => part.kind !== "vowel").map(at),
  };
}

describe("the pitch tracker", () => {
  // Why this test matters: every pitch mark, and so the whole voice, hangs on
  // this; half or double the pitch turns a sentence into croaks.
  it.each(BASES)("follows a falling voice from %i Hz and leaves hiss and pauses out", (f0) => {
    const { samples, rate, parts } = makeSpeech({ f0, fall: 0.12 });
    const { off, others } = heard(trackPitch(samples, rate), parts);
    expect(Math.max(...off)).toBeLessThan(0.01);
    expect(others.length).toBeGreaterThan(0);
    expect(others.every((f0) => f0 === 0), String(others)).toBe(true);
  });
});

describe("the pitch tracker in a room", () => {
  // Why this test matters: a kitchen hums and hisses. The noise is 25 dB below
  // the voice, about what a phone hears at arm's length.
  it.each([90, 140, 220])("still follows a voice of %i Hz through noise and makes no voice of the noise", (f0) => {
    const { samples, rate, parts } = makeSpeech({ f0, fall: 0.12 });
    const roll = noise(3);
    const noisy = samples.map((v) => v + 0.012 * roll());
    const { off, others } = heard(trackPitch(noisy, rate), parts);
    expect(Math.max(...off)).toBeLessThan(0.02);
    expect(others.length).toBeGreaterThan(0);
    expect(others.every((f0) => f0 === 0), String(others)).toBe(true);
  });
});

describe("our own method over the sliders' whole range", () => {
  let rows;
  beforeAll(async () => {
    rows = [];
    for (const f0 of SPEAKERS)
      for (const [pitch, size] of VOICES) rows.push({ f0, pitch, size, ...(await measureVoice("own", f0, pitch, size)) });
  }, 120_000);
  const worstOf = (key) => rows.reduce((a, b) => (Math.abs(b[key]) > Math.abs(a[key]) ? b : a));

  // Why this test matters: the Pitch slider must do what it says at any voice.
  it("moves the pitch as asked, within 1 %", () => {
    expect(worstOf("pitchOff").pitchOff, JSON.stringify(worstOf("pitchOff"))).toBeLessThan(0.01);
  });
  // Why this test matters: resonances that stay behind, or follow the pitch,
  // are the plain chipmunk effect that makes vowels hard to understand.
  // A high voice has few overtones to show its resonances with, so there the
  // method, and what is measured here, is coarser.
  it("moves the resonances as asked, apart from the pitch: within 1.2 semitones, 2.5 for a high voice", () => {
    for (const row of rows) expect(row.sizeOff, JSON.stringify(row)).toBeLessThan(row.f0 > 160 ? 2.5 : 1.2);
  });
  // Why this test matters: the mouth and the other figures keep the recording's
  // clock, so not one sample may be gained or lost.
  it("keeps the length to the sample", () => {
    expect(worstOf("length").length).toBe(0);
  });
  // Why this test matters: consonants carry the words; smeared or late ones
  // are what makes a changed voice hard to follow.
  it("starts consonants within 1 ms of the recording", () => {
    expect(worstOf("onsetMs").onsetMs, JSON.stringify(worstOf("onsetMs"))).toBeLessThanOrEqual(1);
  });
  // Why this test matters: a hum or a ring in a pause is heard at once.
  it("leaves pauses silent, below -70 dB", () => {
    expect(worstOf("silence").silence).toBeLessThan(10 ** (-70 / 20));
  });
  // Why this test matters: a jump between samples is a click.
  it("has no clicks: no step above 1.5 times the recording's at equal loudness", () => {
    expect(worstOf("step").step, JSON.stringify(worstOf("step"))).toBeLessThan(1.5);
  });
  // Why this test matters: a loudspeaker cuts what is above 1, which crackles.
  it("stays below full scale and finite", () => {
    expect(worstOf("peak").peak).toBeLessThanOrEqual(0.9001);
    expect(rows.every((r) => r.finite)).toBe(true);
  });
});

describe("the two methods it is compared with", () => {
  // Why this test matters: the listening test is only fair if each does what
  // was asked, at the same moment of the sentence as the others.
  it.each([
    ["film", 10, 5],
    ["film", -5, -4],
    ["stretch", 10, 5],
    ["stretch", -5, -4],
  ])("%s at pitch %i and size %i keeps time, pitch, length and silence", async (method, pitch, size) => {
    const row = worst(await Promise.all([90, 200].map((f0) => measureVoice(method, f0, pitch, size))));
    expect(row.pitchOff).toBeLessThan(0.02);
    expect(row.length).toBe(0);
    expect(row.onsetMs).toBeLessThanOrEqual(25);
    expect(row.silence).toBeLessThan(10 ** (-50 / 20));
    expect(row.finite).toBe(true);
    expect(row.peak).toBeLessThanOrEqual(0.9001);
  }, 60_000);
  // Why this test matters: this lock is what the film's way is, and what the
  // listener is to hear against the other two.
  it("moves the resonances along with the pitch in the film's way", async () => {
    expect((await measureVoice("film", 120, 5, 0)).sizeOff).toBeLessThan(1);
  }, 60_000);
});

describe("what happens around every method", () => {
  const speech = makeSpeech({ f0: 130, fall: 0.1 });
  const analysis = analyse(speech.samples, speech.rate);

  // Why this test matters: of two voices the louder one always seems better.
  it("makes them equally loud, within 1 dB", async () => {
    for (const method of ["none", "own", "film", "stretch", "finer"]) {
      const out = await render(method, analysis, { ...PLAIN, pitch: 6, size: 3 });
      expect(Math.abs(loudnessOf(out, speech.rate) - LOUDNESS), method).toBeLessThan(1);
    }
  });

  // Why this test matters: "My voice" promises the recording as it was.
  it("changes nothing but the loudness for an unchanged voice", async () => {
    const out = await render("own", analysis, PLAIN);
    const part = speech.parts.find((p) => p.kind === "vowel");
    const gain = rms(out, part.from, part.to) / rms(speech.samples, part.from, part.to);
    for (let n = part.from; n < part.to; n += 97) expect(out[n]).toBeCloseTo(speech.samples[n] * gain, 2);
  });

  // Why this test matters: the recording is the one thing that must survive.
  it("never writes into the recording", async () => {
    const before = speech.samples.slice();
    await render("own", analysis, { pitch: 10, size: 5, rough: 1, tremble: 1 });
    expect(speech.samples).toEqual(before);
  });

  // Why this test matters: Rough has to be heard in the voice only, at a
  // fraction of the pitch, and must not silence it.
  it("roughens the vowels at a whole fraction of the pitch and leaves consonants", async () => {
    const { samples, rate, parts } = makeSpeech({ f0: 140 });
    const steady = analyse(samples, rate);
    const smooth = await render("own", steady, PLAIN);
    const rough = await render("own", steady, { ...PLAIN, rough: 1 });
    const vowel = parts.find((p) => p.kind === "vowel");
    const middle = (vowel.from + vowel.to) >> 1;
    // Two periods apart it repeats, one period apart it does not.
    expect(pitchAround(rough, rate, middle, 70)).toBeCloseTo(70, 0);
    expect(pitchAround(smooth, rate, middle, 140)).toBeCloseTo(140, 0);
    const hiss = parts.find((p) => p.kind === "hiss");
    const turn = (n) => rough[n] / smooth[n];
    const a = turn(hiss.from + 2000);
    const loud = [];
    for (let n = hiss.from + 1000; n < hiss.from + 5000; n += 111) if (Math.abs(smooth[n]) > 1e-3) loud.push(n);
    expect(loud.length).toBeGreaterThan(0);
    for (const n of loud) expect(turn(n) / a).toBeCloseTo(1, 2);
  });

  // Why this test matters: the loop must not start with the seconds between
  // the tap and the first word.
  it("finds where the speech begins and ends", () => {
    const { samples, rate } = makeSpeech();
    const lead = new Float32Array(samples.length + 2 * rate);
    lead.set(samples, rate);
    const span = speechSpan(lead, rate);
    expect(span.from / rate).toBeGreaterThan(1);
    expect(span.from / rate).toBeLessThan(1.3);
    expect(onsetNear(lead, rate, Math.round(1.3 * rate), 0.1 * rate)).toBeGreaterThanOrEqual(span.from);
    expect(span.to).toBeGreaterThan(rate + samples.length - 0.4 * rate);
    expect(span.to).toBeLessThan(lead.length);
  });
});

describe("odd input", () => {
  const at = (n, f) => Float32Array.from({ length: n }, (_, i) => f(i));
  const odd = {
    nothing: new Float32Array(0),
    "one sample": new Float32Array([0.5]),
    "a few samples": at(50, () => 0.3),
    silence: new Float32Array(20000),
    "a constant": at(20000, () => 0.7),
    "values that are no numbers": at(20000, (i) => (i % 100 === 0 ? NaN : i % 333 === 0 ? Infinity : Math.sin(i / 60))),
    "far too loud": at(20000, (i) => 40 * Math.sin(i / 50)),
    "hiss only": at(20000, (i) => ((i * 7919) % 1000) / 1000 - 0.5),
    "a very high tone": at(20000, (i) => Math.sin(i * 1.3)),
    "a low hum": at(30000, (i) => 0.5 * Math.sin((i * 2 * Math.PI * 50) / 48000)),
  };
  // Why this test matters: a pocket, a knock or a broken file must end in
  // sound or silence, never in a crash or a howl.
  it.each(Object.keys(odd))("gives finite sound of the same length for %s", async (name) => {
    for (const rate of [48000, 44100, 16000, 8000]) {
      const analysis = analyse(odd[name], rate);
      for (const method of ["none", "own", "film", "stretch", "finer"]) {
        for (const pitch of [-8, 12]) {
          const out = await render(method, analysis, { pitch, size: -pitch / 2, rough: 1, tremble: 1 });
          expect(out.length).toBe(odd[name].length);
          expect(out.every(Number.isFinite)).toBe(true);
          expect(peak(out)).toBeLessThanOrEqual(0.9001);
        }
      }
    }
  }, 60_000);

  // Why this test matters: raising a silent recording to speech loudness
  // would play its noise as a roar.
  it("leaves silence silent", async () => {
    const analysis = analyse(odd.silence, 48000);
    for (const method of ["none", "own", "film", "stretch", "finer"]) {
      expect(peak(await render(method, analysis, { pitch: 10, size: 5, rough: 1, tremble: 1 }))).toBeLessThan(1e-4);
    }
  });
});
