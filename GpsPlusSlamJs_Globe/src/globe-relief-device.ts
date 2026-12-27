/**
 * Which relief budget a screen gets: the one rule for every app that draws
 * the relief, so a phone is a phone in all of them.
 *
 * @see globe-relief-device.ts.md
 */
import type { ReliefDeviceClass } from "./globe-relief-cache.js";

/** From this smaller side on (CSS px) a touch screen is a tablet's. */
const TABLET_MIN_SIDE_PX = 768;

const isSize = (side: number): boolean => Number.isFinite(side) && side > 0;

/**
 * The relief's device class for a `screen` (`window.screen`) and whether the
 * primary pointer is coarse (`matchMedia("(pointer: coarse)")`): the phone's
 * when it is and the screen's smaller side is below 768 px, whichever way it
 * is held; else the desktop's, which tablets are too. A fine pointer is a
 * computer's, whose screen can be as small in CSS px where its display is
 * scaled. The screen and not the window: a browser's bars and a small window
 * say nothing about the memory. A side that is not finite and > 0 is the
 * phone's: the smaller budget is the safe one.
 */
export function reliefDeviceClass(
  screen: Readonly<Pick<Screen, "width" | "height">>,
  coarsePointer: boolean,
): ReliefDeviceClass {
  const { width, height } = screen;
  if (!isSize(width) || !isSize(height)) return "phone";
  return coarsePointer && Math.min(width, height) < TABLET_MIN_SIDE_PX
    ? "phone"
    : "desktop";
}
