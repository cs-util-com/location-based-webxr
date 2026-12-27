import { describe, expect, it } from "vitest";
import { findPitch } from "./pitch";
import { calmed, renderVoice } from "./render-voice";
import { makeSpeech } from "./test-support/made-speech";
import type { VoiceAnswer, VoiceJob } from "./voice-protocol";
import { createVoiceService } from "./voice-service";
import { UNCHANGED } from "./voice-settings";

const { samples, rate } = makeSpeech({ f0: 150, rate: 16000 });
const wish = { ...UNCHANGED, pitch: 5, size: 2 };
const job = (rest: Partial<VoiceJob>): VoiceJob => ({
  job: 1,
  samples,
  rate,
  pitch: null,
  settings: wish,
  ...rest,
});

function open() {
  const answers: VoiceAnswer[] = [];
  const moved: ArrayBuffer[] = [];
  const handle = createVoiceService((answer, transfer) => {
    answers.push(answer);
    moved.push(...transfer);
  });
  return { answers, moved, handle };
}

describe("the voice worker's work", () => {
  // Why this test matters: it must be what the modules give that were
  // measured, and be handed over, not copied once more.
  it("finds the pitch and changes the voice in one go", async () => {
    const { answers, moved, handle } = open();
    await handle(job({}));
    const calm = calmed(samples, rate);
    const pitch = findPitch(calm, rate);
    const made = await renderVoice(calm, rate, pitch, wish);
    expect(answers).toEqual([{ job: 1, pitch, samples: made }]);
    expect(moved).toHaveLength(1);
  });

  // Why this test matters: the pitch can be looked for before anybody has
  // chosen a voice.
  it("only finds the pitch when no voice is asked for", async () => {
    const { answers, handle } = open();
    await handle(job({ settings: null }));
    const pitch = findPitch(calmed(samples, rate), rate);
    expect(answers).toEqual([{ job: 1, pitch, samples: null }]);
  });

  // Why this test matters: finding it again would double the time of every
  // move of a slider.
  it("uses the pitch it is given", async () => {
    const { answers, handle } = open();
    const pitch = { hz: 77, stretches: [] };
    await handle(job({ pitch, settings: null }));
    expect(answers).toEqual([{ job: 1, pitch, samples: null }]);
  });

  // Why this test matters: a change nobody wants any more holds up the next.
  it("stops the job it is told to stop, and no other", async () => {
    const { answers, handle } = open();
    const first = handle(job({}));
    await handle({ stop: 1 });
    await first;
    expect(answers[0]).toMatchObject({ job: 1, samples: null });
    await handle(job({ job: 2 }));
    expect(answers[1]).toMatchObject({ job: 2 });
    expect(answers[1]).not.toMatchObject({ samples: null });
  });

  // Why this test matters: an error that stays in the worker would leave the
  // page waiting.
  it("answers an error with its words", async () => {
    const { answers, handle } = open();
    await handle(job({ samples: null as unknown as Float32Array }));
    expect(answers).toEqual([{ job: 1, failed: expect.any(String) }]);
  });
});
