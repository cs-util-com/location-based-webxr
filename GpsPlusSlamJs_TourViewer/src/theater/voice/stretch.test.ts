import { describe, expect, it } from "vitest";
import { stretchVoice } from "./stretch";

describe("loading the library", () => {
  // Why this test matters: it needs stand-ins for the names of an audio
  // worklet. One left behind would make other code believe it runs in one.
  it("leaves none of its stand-ins behind", async () => {
    Object.defineProperty(globalThis, "sampleRate", {
      value: 5,
      configurable: true,
    });
    const x = Float32Array.from({ length: 4800 }, (_, n) => Math.sin(n / 40));
    const out = await stretchVoice(x, 48000, { pitch: 3, size: 0 }, 190);
    expect(out).toHaveLength(x.length);
    expect(Reflect.get(globalThis, "sampleRate")).toBe(5);
    expect("AudioWorkletProcessor" in globalThis).toBe(false);
    expect("registerProcessor" in globalThis).toBe(false);
    Reflect.deleteProperty(globalThis, "sampleRate");
  });
});
