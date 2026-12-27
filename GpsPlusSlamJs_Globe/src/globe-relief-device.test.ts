/**
 * Why this file matters: the device class picks the relief's memory budget
 * (604 MiB of tiles on a desktop, 151 on a phone), and both apps ask this one
 * rule. It needs the screen's smaller side and the pointer: the viewport's
 * width alone takes a phone held sideways for a desktop, and the screen alone
 * takes a laptop scaled to 1280 x 720 CSS px for a phone, whose budget is
 * below what the laptop's window needs.
 */
import { describe, expect, it } from "vitest";

import { reliefDeviceClass } from "./globe-relief-device.js";

const at = (width: number, height: number, coarsePointer: boolean) =>
  reliefDeviceClass({ width, height }, coarsePointer);

describe("reliefDeviceClass", () => {
  // Why: turning a phone must not change what memory it is thought to have.
  it("is the phone's for a phone, upright and sideways", () => {
    for (const [short, long] of [
      [360, 640],
      [390, 844],
      [430, 932],
      [767, 1024],
    ] as const) {
      expect(at(short, long, true), `${short} x ${long}`).toBe("phone");
      expect(at(long, short, true), `${long} x ${short}`).toBe("phone");
    }
  });

  // Why: tablets are an editor's target and keep the larger budget; 768 is
  // the smallest side that has it.
  it("is the desktop's for a tablet, either way round", () => {
    for (const [short, long] of [
      [768, 1024],
      [820, 1180],
      [768, 1366],
    ] as const) {
      expect(at(short, long, true), `${short} x ${long}`).toBe("desktop");
      expect(at(long, short, true), `${long} x ${short}`).toBe("desktop");
    }
  });

  // Why: display scaling shrinks a computer's screen in CSS px (1920 x 1080
  // at 150 % is 1280 x 720, at 200 % 960 x 540), not its memory. On the
  // phone's budget the relief stalls there.
  it("is the desktop's for a fine pointer, however small the screen", () => {
    for (const [width, height] of [
      [1920, 1080],
      [1280, 720],
      [1093, 614],
      [960, 540],
      [390, 844],
    ] as const) {
      expect(at(width, height, false), `${width} x ${height}`).toBe("desktop");
    }
  });

  // Why: the smaller budget is the safe one where no size can be read.
  it("is the phone's for a side that is no size, with either pointer", () => {
    for (const coarse of [true, false]) {
      for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, 0, -5]) {
        expect(at(bad, 1920, coarse)).toBe("phone");
        expect(at(1920, bad, coarse)).toBe("phone");
      }
    }
  });
});
