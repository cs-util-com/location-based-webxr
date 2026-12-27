/**
 * Whether the splat trainer page runs on a phone, a tablet or a headset. The
 * trainer takes smaller settings there (`trainer-choice.ts`), since the
 * photos and splats a computer trains with do not fit such a device's memory.
 *
 * @see trainer-device.ts.md
 */

/** What the page's entry reads from the browser. */
export interface TrainerDevice {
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

/** True on a phone, a tablet or a headset, however wide its window is. */
export function isHandheld(device: TrainerDevice): boolean {
  return (
    device.mobile === true ||
    HANDHELD.test(device.userAgent) ||
    isDisguisedIPad(device) ||
    isDisguisedAndroid(device)
  );
}
