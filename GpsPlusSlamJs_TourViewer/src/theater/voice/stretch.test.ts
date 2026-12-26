import { describe, expect, it } from "vitest";
import { stretchVoice } from "./stretch";

describe("the two ways", () => {
  // Why this test matters: they are compared by ear. Two that are the same,
  // or a default that is the other one, make that a comparison of nothing.
  it("differ, and B is the one that nobody asks for", async () => {
    const x = Float32Array.from(
      { length: 24000 },
      (_, n) => 0.3 * Math.sign(Math.sin(n / 40)),
    );
    const shift = { pitch: 5, size: 3 };
    const made = async (way?: "A" | "B") =>
      stretchVoice(x, 48000, way ? { ...shift, way } : shift, 190);
    const plain = await made();
    expect(await made("B")).toEqual(plain);
    expect(await made("A")).not.toEqual(plain);
  });
});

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
