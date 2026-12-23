/**
 * Why this file matters: the device class picks the relief's memory budget
 * (604 MiB of tiles on a desktop, 151 on a phone). Read from the viewport's
 * width, a phone held sideways was a desktop. Both apps ask this one rule.
 */
import { describe, expect, it } from "vitest";

import { reliefDeviceClass } from "./globe-relief-device.js";

const at = (width: number, height: number) =>
  reliefDeviceClass({ width, height });

describe("reliefDeviceClass", () => {
  // Why: turning a phone must not change what memory it is thought to have.
  it("is the phone's for a phone, upright and sideways", () => {
    for (const [short, long] of [
      [360, 640],
      [390, 844],
      [430, 932],
      [767, 1024],
    ] as const) {
      expect(at(short, long), `${short} x ${long}`).toBe("phone");
      expect(at(long, short), `${long} x ${short}`).toBe("phone");
    }
  });

  // Why: tablets are an editor's target and keep the larger budget; 768 is
  // the smallest side that has it.
  it("is the desktop's for a tablet and a desktop screen, either way round", () => {
    for (const [short, long] of [
      [768, 1024],
      [820, 1180],
      [768, 1366],
      [1080, 1920],
    ] as const) {
      expect(at(short, long), `${short} x ${long}`).toBe("desktop");
      expect(at(long, short), `${long} x ${short}`).toBe("desktop");
    }
  });

  // Why: the smaller budget is the safe one where no size can be read.
  it("is the phone's for a side that is no size", () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, 0, -5]) {
      expect(at(bad, 1920)).toBe("phone");
      expect(at(1920, bad)).toBe("phone");
    }
  });
});
