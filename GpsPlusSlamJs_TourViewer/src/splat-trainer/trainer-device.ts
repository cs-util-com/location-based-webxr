/**
 * Whether the splat trainer page turns a device away. The real trainer
 * keeps a graphics card busy for a long time, which a phone or tablet
 * is not offered, however wide its window is; the practice trainer needs
 * only the room its layout takes. The phone's address, typed by someone
 * who means to try one, lets every device in.
 *
 * @see trainer-device.ts.md
 */

import type { TrainerChoice } from "./trainer-choice.js";

/** What the page's entry reads from the browser. */
export interface TrainerDevice {
  /** The window is narrower than the page's layout needs. */
  readonly narrow: boolean;
  /** `navigator.userAgentData?.mobile`; undefined where the browser does
   *  not offer it. */
  readonly mobile: boolean | undefined;
  readonly userAgent: string;
  readonly maxTouchPoints: number;
  /** `(pointer: coarse)`: the first pointing device is a finger, not a
   *  mouse or touchpad. */
  readonly coarsePointer: boolean;
}

const HANDHELD = /Android|iPhone|iPad|OculusBrowser/i;

/** An iPad asks for desktop pages by default and then names itself a
 *  Macintosh; no real Mac has several touch points. */
const isDisguisedIPad = (d: TrainerDevice): boolean =>
  /Macintosh/i.test(d.userAgent) && d.maxTouchPoints > 1;

/** Chrome on Android asks for desktop pages by default on large tablets (and
 *  on any device when told to) and then names itself a Linux computer. A
 *  Linux touch laptop's first pointer is its touchpad, a fine one. */
const isDisguisedAndroid = (d: TrainerDevice): boolean =>
  /X11; Linux/i.test(d.userAgent) && d.maxTouchPoints > 1 && d.coarsePointer;

/** True when the page refuses to run `trainer` on `device`. */
export function refusesDevice(
  trainer: TrainerChoice["trainer"],
  device: TrainerDevice,
): boolean {
  if (trainer === "phone") return false;
  if (device.narrow) return true;
  if (trainer === "practice") return false;
  return (
    device.mobile === true ||
    HANDHELD.test(device.userAgent) ||
    isDisguisedIPad(device) ||
    isDisguisedAndroid(device)
  );
}
