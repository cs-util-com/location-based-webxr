import { describe, expect, it } from "vitest";

import {
  batteryText,
  browserLine,
  graphicsLines,
  windowLine,
} from "./device-lines.js";

/**
 * Why these tests matter: whether a phone could hold a stretch is judged
 * from these lines alone, and browsers hide different parts of them. A
 * value the browser hides must read as unknown, never as a number.
 */
describe("the device's lines", () => {
  it("names the browser and what it hides", () => {
    expect(browserLine({ browser: "Chrome 140.0.1", model: "" })).toBe(
      "browser: browser Chrome 140.0.1; model unknown",
    );
  });

  it("gives the window, the screen and the memory", () => {
    const d = {
      devicePixelRatio: 2.625,
      screenCss: { width: 412, height: 915 },
      hardwareConcurrency: 8,
      deviceMemoryGb: 8,
    };
    expect(windowLine(d, { width: 412, height: 783 })).toBe(
      "window 412 x 783, screen 412 x 915, pixel ratio 2.625, memory 8 GB, cores 8",
    );
    expect(
      windowLine(
        {
          ...d,
          screenCss: null,
          hardwareConcurrency: null,
          deviceMemoryGb: null,
        },
        { width: 1, height: 2 },
      ),
    ).toContain(
      "screen unknown, pixel ratio 2.625, memory unknown, cores unknown",
    );
  });

  it("gives the graphics card's names, limits and features", () => {
    const lines = graphicsLines(
      {
        info: { vendor: "qualcomm", architecture: "adreno-8xx", device: "" },
        limits: { maxBufferSize: 1024, maxStorageBufferBindingSize: 512 },
        features: new Set(["subgroups"]),
      },
      "Adreno (TM) 830",
    );
    expect(lines[0]).toBe(
      "graphics card: WebGPU qualcomm adreno-8xx; WebGL Adreno (TM) 830",
    );
    expect(lines[1]).toContain(
      "maxBufferSize 1024, maxStorageBufferBindingSize 512, maxStorageBuffersPerShaderStage unknown",
    );
    expect(lines[1]).toContain("features: subgroups");
  });

  it("says when there is no adapter", () => {
    expect(graphicsLines(null, null)).toEqual([
      "graphics card: no WebGPU adapter; WebGL names nothing",
    ]);
  });

  it("reads the battery, and nothing where the browser refuses", async () => {
    const read = (level: number, charging: boolean) => () =>
      Promise.resolve({ level, charging });
    await expect(batteryText(read(0.826, false))).resolves.toBe(
      "battery 83 %, not charging",
    );
    await expect(batteryText(read(1, true))).resolves.toBe(
      "battery 100 %, charging",
    );
    await expect(batteryText(undefined)).resolves.toBeNull();
    await expect(batteryText(read(Number.NaN, true))).resolves.toBeNull();
    await expect(
      batteryText(() => Promise.reject(new Error("denied"))),
    ).resolves.toBeNull();
  });
});
