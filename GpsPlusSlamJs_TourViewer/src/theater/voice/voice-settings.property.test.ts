import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  READY_VOICES,
  VOICE_RANGES,
  voiceSettingsIn,
  withPitch,
  withRough,
  withSize,
  type VoiceSettings,
} from "./voice-settings";

const ready = fc.constantFrom(...READY_VOICES.map((r) => r.settings));
const anyNumber = fc.oneof(
  fc.double({ min: -20, max: 20, noNaN: true }),
  fc.double(),
);
const turn = fc.tuple(
  fc.constantFrom(withPitch, withSize, withRough),
  anyNumber,
);

const isWithinRanges = (voice: VoiceSettings): boolean =>
  (["pitch", "size", "rough", "tremble"] as const).every(
    (key) =>
      voice[key] >= VOICE_RANGES[key].min &&
      voice[key] <= VOICE_RANGES[key].max,
  );

describe("voice settings, whatever is done to them", () => {
  // Why this test matters: the renderer relies on the ranges and checks
  // nothing again.
  it("stay within the ranges, whatever the sliders say", () => {
    fc.assert(
      fc.property(ready, fc.array(turn), (start, turns) => {
        const end = turns.reduce((v, [set, to]) => set(v, to), start);
        expect(isWithinRanges(end)).toBe(true);
      }),
    );
  });

  // Why this test matters: a finger that slides to the end and back must find
  // the voice it left.
  it("find their Size again when Pitch comes back", () => {
    const pitch = fc.double({
      min: VOICE_RANGES.pitch.min,
      max: VOICE_RANGES.pitch.max,
      noNaN: true,
    });
    fc.assert(
      fc.property(ready, fc.array(pitch), (start, way) => {
        const away = way.reduce(withPitch, start);
        expect(withPitch(away, start.pitch).size).toBeCloseTo(start.size, 9);
      }),
    );
  });

  // Why this test matters: until Size is touched it is the rule that moves it,
  // and from then on nothing but the person.
  it("move Size by half of Pitch, and never once it was touched", () => {
    const size = fc.double({ min: -6, max: 7, noNaN: true });
    const pitch = fc.double({ min: -8, max: 12, noNaN: true });
    fc.assert(
      fc.property(ready, size, pitch, (start, own, to) => {
        const along = withPitch(start, to);
        expect(along.size - start.size).toBeCloseTo((to - start.pitch) / 2, 9);
        // "+ 0": a size of -0 is 0.
        expect(withPitch(withSize(start, own), to).size).toBe(own + 0);
      }),
    );
  });

  // Why this test matters: a broken file must not take the scene with it.
  it("are read from anything without a throw, and are then usable", () => {
    const like = fc.record(
      {
        pitch: fc.anything(),
        size: anyNumber,
        rough: fc.anything(),
        tremble: anyNumber,
        sizeTouched: fc.anything(),
      },
      { requiredKeys: [] },
    );
    fc.assert(
      fc.property(fc.oneof(fc.anything(), like), (value) => {
        const once = voiceSettingsIn(value, () => undefined);
        expect(isWithinRanges(once)).toBe(true);
        const complaints: string[] = [];
        expect(voiceSettingsIn(once, (w) => complaints.push(w))).toEqual(once);
        expect(complaints).toEqual([]);
      }),
    );
  });
});
