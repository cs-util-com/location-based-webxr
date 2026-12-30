/**
 * What a run trains with, from the page's address and the device: a phone's
 * settings on a phone, a computer's on a computer. `?trainer=phone` gives the
 * phone's to any device, and only with it `steps`, `splats`, `photomb`,
 * `metres` and `photos` set those. A bad value falls back to the default,
 * never to NaN.
 *
 * @see trainer-choice.ts.md
 */

import { PIECE_M } from "gps-plus-slam-app-framework/ar/walk-window-settings";

import {
  PHONE_VALUES,
  phoneSettings,
  type PhoneValues,
  TRAINER_DEFAULTS,
  type TrainerSettings,
} from "./trainer-defaults.js";

/** The smallest and largest value the address may give each. */
const PHONE_RANGES: Readonly<
  Record<keyof PhoneValues, readonly [min: number, max: number]>
> = {
  steps: [500, 30_000],
  splats: [50_000, 400_000],
  photomb: [100, 700],
  metres: [10, 2 * PIECE_M],
  photos: [40, 300],
};

/** A whole number within the value's range, else its default. */
function phoneValue(q: URLSearchParams, key: keyof PhoneValues): number {
  const raw = q.get(key) ?? "";
  const n = /^\d+$/.test(raw) ? Number(raw) : NaN;
  const [min, max] = PHONE_RANGES[key];
  return n >= min && n <= max ? n : PHONE_VALUES[key];
}

/** The phone's values, for exactly `trainer=phone`; null otherwise. */
export function phoneValuesFrom(search: string): PhoneValues | null {
  const q = new URLSearchParams(search);
  return q.get("trainer") === "phone"
    ? {
        steps: phoneValue(q, "steps"),
        splats: phoneValue(q, "splats"),
        photomb: phoneValue(q, "photomb"),
        metres: phoneValue(q, "metres"),
        photos: phoneValue(q, "photos"),
      }
    : null;
}

/** The settings a run trains with, and whose they are, for its log. */
interface RunProfile {
  readonly name: "phone" | "computer";
  readonly settings: TrainerSettings;
}

/** A phone's settings for a device in the hand (`isHandheld`) and for `asked`
 *  values, which they then take; a computer's otherwise. */
export const runProfile = (
  asked: PhoneValues | null,
  handheld: boolean,
): RunProfile =>
  handheld || asked !== null
    ? { name: "phone", settings: phoneSettings(asked ?? PHONE_VALUES) }
    : { name: "computer", settings: TRAINER_DEFAULTS };
