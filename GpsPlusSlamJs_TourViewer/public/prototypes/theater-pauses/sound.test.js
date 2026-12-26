import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { decode, encode } from "./adpcm.js";
import { LENGTH_S, makeTakes, TRUTH } from "./made-take.js";
import { gapAt, pull } from "./pauses.js";
import { WHOS } from "./play-text.js";
import { largestStep, renderLane } from "./sound.js";
import { FINDING, findSpeech, judge } from "./speech.js";

const bytes = readFileSync(fileURLToPath(new URL("voices.bin", import.meta.url)));
const takes = makeTakes(bytes);
const said = (who) => TRUTH.filter((part) => part.who === who);
const laneOf = ({ speeches }, lengthS) => ({ lengthS, speeches: speeches.map(({ from, to }) => ({ at: from, len: to - from, from })) });
const found = {
  king: findSpeech(takes.king, FINDING),
  jester: findSpeech(takes.jester, FINDING, [takes.king]),
  squirrel: findSpeech(takes.squirrel, FINDING),
};
const rms = (v) => Math.sqrt(v.reduce((sum, x) => sum + x * x, 0) / v.length);

describe("the stored voices", () => {
  // The same file is measured here and heard on the page.
  it("come back as they were, to a hundredth of full scale on average", () => {
    const wave = Float32Array.from({ length: 4000 }, (_, n) => 0.5 * Math.sin(n / 9) * Math.sin(n / 700));
    const back = decode(encode(wave));
    expect(rms(back.map((v, n) => v - wave[n]))).toBeLessThan(0.01);
  });
});

describe("speech is found from its loudness", () => {
  // A block that cuts a word, or a word without a block, cannot be repaired
  // on the timeline.
  it("finds every speech of the play, cuts hardly anything off, and breaks only at the two breaths", () => {
    const sum = { missed: 0, extra: 0, split: 0, joined: 0 };
    for (const who of WHOS) {
      const { worstCutS, ...counts } = judge(found[who].speeches, said(who));
      for (const key of Object.keys(sum)) sum[key] += counts[key];
      expect(worstCutS).toBeLessThan(0.05);
    }
    expect(sum).toEqual({ missed: 0, extra: 0, split: 2, joined: 0 });
  });

  // The king out of the loudspeaker is loud enough to look like the jester.
  it("takes a leaked voice for a speech only when it is not told about it", () => {
    const naive = findSpeech(takes.jester, FINDING);
    expect(judge(naive.speeches, said("jester")).extra).toBeGreaterThan(0);
  });

  // Two who talk at once: the jester falls in while the king leaks.
  it("still finds the one who falls in while the other voice leaks", () => {
    for (const cat of said("jester").slice(1, 3)) {
      expect(found.jester.speeches.some(({ from, to }) => from <= cat.from && to >= cat.to - 0.05)).toBe(true);
    }
  });

  it("finds nothing in a room where nobody speaks", () => {
    const samples = makeTakes(bytes).king.samples.slice(5 * 16000, 14 * 16000);
    expect(findSpeech({ samples, rate: 16000 }).speeches).toEqual([]);
  });
});

describe("a lane is played with other gaps", () => {
  const lanes = WHOS.map((who) => laneOf(found[who], LENGTH_S));
  const anyGaps = fc.array(
    fc.record({ lane: fc.nat(2), which: fc.nat(4), by: fc.integer({ min: -9000, max: 12000 }).map((ms) => ms / 1000) }),
    { minLength: 1, maxLength: 4 },
  );
  const pulled = (pulls) =>
    pulls.reduce((now, { lane, which, by }) => pull(now, { lane, index: which % now[lane].speeches.length, by }).lanes, lanes);

  // The voice is never changed: not its speed, not its sound.
  it("plays every speech sample by sample as it was recorded", () => {
    fc.assert(
      fc.property(anyGaps, (pulls) => {
        pulled(pulls).forEach((lane, l) => {
          const { samples, rate } = takes[WHOS[l]];
          const out = renderLane(takes[WHOS[l]], lane, found[WHOS[l]].leaks);
          for (const { at, from, len } of lane.speeches) {
            const [a, b, n] = [at, from, len].map((s) => Math.round(s * rate));
            expect(out.subarray(a, a + n - 1).findIndex((v, k) => v !== samples[b + k])).toBe(-1);
          }
        });
      }),
      { numRuns: 15 },
    );
  });

  // A click is a step that the room itself never makes.
  it("makes no larger step in a gap or at its borders than the take has there itself", () => {
    const quiet = Math.max(...WHOS.map((who) => largestStep(takes[who].samples, 5 * 16000, 7 * 16000)));
    fc.assert(
      fc.property(anyGaps, (pulls) => {
        pulled(pulls).forEach((lane, l) => {
          const take = takes[WHOS[l]];
          const out = renderLane(take, lane, found[WHOS[l]].leaks);
          for (let i = 0; i <= lane.speeches.length; i++) {
            const { at, to, from, till } = gapAt(lane, i);
            // The soft end of a word may lie just outside of its block.
            const ends = [largestStep(take.samples, from * take.rate - 2, (from + 0.1) * take.rate), largestStep(take.samples, (till - 0.1) * take.rate, till * take.rate + 2)];
            const [a, b] = [at, Math.min(to, out.length / take.rate)].map((s) => Math.round(s * take.rate));
            expect(largestStep(out, a - 2, Math.min(out.length, b + 2))).toBeLessThanOrEqual(Math.max(2 * quiet, ...ends));
          }
        });
      }),
      { numRuns: 15 },
    );
  });

  // Dead silence between two words sounds like a broken recording.
  it("fills added time with a room as loud as the take's own", () => {
    const { lanes: after } = pull(lanes, { lane: 0, index: 1, by: 8 });
    const out = renderLane(takes.king, after[0]);
    const own = rms(takes.king.samples.slice(5 * 16000, 13 * 16000));
    const { at, to } = gapAt(after[0], 1);
    for (let t = at; t + 0.25 < to; t += 0.25) {
      const db = 20 * Math.log10(rms(out.slice(t * 16000, (t + 0.25) * 16000)) / own);
      expect(Math.abs(db)).toBeLessThan(2.5);
    }
  });

  // It was said at another moment, and would be heard as an echo of it.
  it("leaves the leaked voice out of the gaps", () => {
    const out = renderLane(takes.jester, lanes[1], found.jester.leaks);
    const { to } = said("king")[1];
    expect(rms(takes.jester.samples.slice(1 * 16000, to * 16000))).toBeGreaterThan(0.01);
    expect(rms(out.slice(1 * 16000, to * 16000))).toBeLessThan(0.006);
  });
});
