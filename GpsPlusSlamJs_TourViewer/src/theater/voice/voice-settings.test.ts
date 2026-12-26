import { describe, expect, it, vi } from "vitest";
import {
  isUnchanged,
  READY_VOICES,
  readyVoiceOf,
  soundsLike,
  UNCHANGED,
  VOICE_RANGES,
  voiceSettingsIn,
  withPitch,
  withRough,
  withSize,
  type VoiceSettings,
  type WishedVoice,
} from "./voice-settings";

const ready = (id: string): VoiceSettings =>
  READY_VOICES.find((r) => r.id === id)!.settings;

describe("the ready voices", () => {
  // Why this test matters: outside the ranges the voice breaks, and a slider
  // could not show where the voice stands.
  it("lie within the ranges, and each is another voice", () => {
    for (const { settings } of READY_VOICES) {
      for (const [key, { min, max }] of Object.entries(VOICE_RANGES)) {
        const value = settings[key as keyof typeof VOICE_RANGES];
        expect(value).toBeGreaterThanOrEqual(min);
        expect(value).toBeLessThanOrEqual(max);
      }
    }
    expect(READY_VOICES.map((r) => r.name)).toEqual([
      "Unchanged",
      "Small and high",
      "Tiny squeak",
      "Big and deep",
      "Rough",
      "Old",
    ]);
    const kinds = READY_VOICES.map((r) => JSON.stringify(r.settings));
    expect(new Set(kinds).size).toBe(kinds.length);
  });

  // Why this test matters: the page shows which of them is picked, and a
  // voice moved away from it is no longer that one.
  it("are found again by their settings", () => {
    for (const { id, settings } of READY_VOICES) {
      expect(readyVoiceOf({ ...settings })).toBe(id);
    }
    expect(readyVoiceOf(withRough(ready("big"), 0.3))).toBeNull();
    // A Size touched and put back sounds the same.
    expect(readyVoiceOf(withSize(ready("big"), -4))).toBe("big");
  });
});

describe("the way in which a voice is changed", () => {
  const high = ready("high");
  // Why this test matters: a voice that is held for one way would be heard as
  // the other one, and nobody would find a difference between the two.
  it("makes another voice, but none where nothing is changed", () => {
    const own: WishedVoice = { ...UNCHANGED, way: "A" };
    expect(soundsLike({ ...high, way: "A" }, high)).toBe(false);
    expect(soundsLike({ ...high, way: "B" }, high)).toBe(true);
    expect(isUnchanged(own)).toBe(true);
  });
});

describe("Pitch and Size", () => {
  // Why this test matters: a high voice from a grown throat sounds wrong, and
  // nobody knows which of two sliders to turn; half is the usual relation.
  it("go together by half until Size is touched", () => {
    const high = withPitch(UNCHANGED, 8);
    expect(high).toMatchObject({ pitch: 8, size: 4 });
    const own = withSize(high, 1);
    expect(withPitch(own, -4)).toMatchObject({ pitch: -4, size: 1 });
  });

  // Why this test matters: the first touch of Pitch on a ready voice must not
  // make its Size jump.
  it("move by halves from where a ready voice has them", () => {
    const big = ready("big");
    expect(withPitch(big, big.pitch + 1).size).toBe(big.size + 0.5);
  });

  // Why this test matters: touching Size with the finger and leaving it where
  // it was is still a choice.
  it("part even when Size is put where it already was", () => {
    const own = withSize(UNCHANGED, 0);
    expect(isUnchanged(own)).toBe(true);
    expect(withPitch(own, 6).size).toBe(0);
  });
});

describe("a stored voice", () => {
  const read = (
    value: unknown,
  ): { voice: VoiceSettings; leftOut: unknown[] } => {
    const leftOut = vi.fn<(what: string) => void>();
    return {
      voice: voiceSettingsIn(value, leftOut),
      leftOut: leftOut.mock.calls.map(([what]) => what),
    };
  };

  // Why this test matters: a voice tuned for minutes comes back as it was,
  // the tie between the sliders included.
  it("comes back as it was written", () => {
    for (const voice of [
      ...READY_VOICES.map((r) => r.settings),
      withSize(withPitch(UNCHANGED, 3.5), -1),
    ]) {
      expect(read(JSON.parse(JSON.stringify(voice)))).toEqual({
        voice,
        leftOut: [],
      });
    }
  });

  // Why this test matters: one broken number must cost that number and
  // nothing else, and somebody has to hear of it.
  it("loses only what is broken in it, and says what", () => {
    const { voice, leftOut } = read({
      pitch: 6,
      size: "small",
      rough: null,
      tremble: Number.NaN,
      sizeTouched: 1,
    });
    expect(voice).toEqual({ ...UNCHANGED, pitch: 6 });
    expect(leftOut).toEqual(["size", "rough", "tremble", "sizeTouched"]);
  });

  // Why this test matters: beyond the ranges the voice breaks, whoever wrote
  // the file.
  it("loses a number beyond its range", () => {
    const { voice, leftOut } = read({ pitch: 400, size: -6, rough: -0.1 });
    expect(voice).toEqual({ ...UNCHANGED, size: -6 });
    expect(leftOut).toEqual(["pitch", "rough"]);
  });

  // Why this test matters: a file from before voices could be changed has no
  // such value; that is no fault.
  it("is unchanged when there is none, without a word", () => {
    expect(read(undefined)).toEqual({ voice: UNCHANGED, leftOut: [] });
    expect(read({})).toEqual({ voice: UNCHANGED, leftOut: [] });
  });

  // Why this test matters: anything may stand in a file.
  it.each([null, 3, "high", [6, 3], true])("is unchanged for %j", (value) => {
    expect(read(value)).toEqual({ voice: UNCHANGED, leftOut: ["voice"] });
  });
});
