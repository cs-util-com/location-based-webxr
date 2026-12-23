/**
 * Which relief budget a screen gets: the one rule for every app that draws
 * the relief, so a phone is a phone in all of them.
 *
 * @see globe-relief-device.ts.md
 */
import type { ReliefDeviceClass } from "./globe-relief-cache.js";

/** From this smaller side on (CSS px) a screen is a tablet's or a desktop's. */
const DESKTOP_MIN_SIDE_PX = 768;

/**
 * The relief's device class for a `screen` (`window.screen`): the phone's
 * when its smaller side is below 768 px, whichever way it is held; the
 * desktop's otherwise, which tablets are too. The screen and not the window:
 * a browser's bars and a small window say nothing about the memory. A side
 * that is not finite and > 0 is the phone's: the smaller budget is the safe
 * one.
 */
export function reliefDeviceClass(
  screen: Readonly<Pick<Screen, "width" | "height">>,
): ReliefDeviceClass {
  const side = Math.min(screen.width, screen.height);
  return side >= DESKTOP_MIN_SIDE_PX &&
    Number.isFinite(screen.width) &&
    Number.isFinite(screen.height)
    ? "desktop"
    : "phone";
}
