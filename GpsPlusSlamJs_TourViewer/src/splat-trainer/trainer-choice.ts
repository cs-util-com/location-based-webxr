/**
 * Which trainer the splat trainer page runs, from its address. The page
 * runs the real trainer on the graphics card, unless the address says
 * exactly `?trainer=practice`: then it runs the scripted practice
 * trainer, which the page shows as a practice run. `?trainer=phone` runs
 * the real trainer with a phone's settings, on any device, and only with
 * it `steps`, `splats`, `photomb`, `metres` and `photos` set those. With the
 * practice trainer, `gpu=integrated` or `gpu=no-webgpu` makes its probe
 * report that, and `pace=<n>` runs it n times faster. Unknown values fall
 * back to the defaults, never to NaN.
 *
 * @see trainer-choice.ts.md
 */

import { parsePace } from "./fake-trainer.js";
import type { GpuProbe } from "./trainer-adapter.js";
import { PHONE_VALUES, type PhoneValues } from "./trainer-defaults.js";

export interface TrainerChoice {
  /** Which trainer runs: `practice` only for `?trainer=practice`; `phone`,
   *  the real one with a phone's settings, only for `?trainer=phone`. */
  readonly trainer: "practice" | "gpu" | "phone";
  readonly gpu: GpuProbe["kind"];
  readonly pace: number;
  /** The stretch (1-based) whose first try loses the graphics card in
   *  the practice run (`lost=<n>`), or null. */
  readonly lost: number | null;
  /** The phone's values, with `trainer` `phone` only. */
  readonly phone?: PhoneValues;
}

/** The smallest and largest value the address may give each. */
const PHONE_RANGES: Readonly<
  Record<keyof PhoneValues, readonly [min: number, max: number]>
> = {
  steps: [500, 30_000],
  splats: [50_000, 400_000],
  photomb: [100, 700],
  metres: [10, 30],
  photos: [40, 300],
};

function positiveIntegerOrNull(raw: string | null): number | null {
  if (raw === null || !/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** A whole number within the value's range, else its default. */
function phoneValue(q: URLSearchParams, key: keyof PhoneValues): number {
  const n = positiveIntegerOrNull(q.get(key));
  const [min, max] = PHONE_RANGES[key];
  return n !== null && n >= min && n <= max ? n : PHONE_VALUES[key];
}

export function trainerChoiceFrom(search: string): TrainerChoice {
  const q = new URLSearchParams(search);
  const gpu = q.get("gpu");
  const asked = q.get("trainer");
  return {
    trainer: asked === "practice" || asked === "phone" ? asked : "gpu",
    gpu: gpu === "integrated" || gpu === "no-webgpu" ? gpu : "ready",
    pace: parsePace(q.get("pace")),
    lost: positiveIntegerOrNull(q.get("lost")),
    ...(asked === "phone"
      ? {
          phone: {
            steps: phoneValue(q, "steps"),
            splats: phoneValue(q, "splats"),
            photomb: phoneValue(q, "photomb"),
            metres: phoneValue(q, "metres"),
            photos: phoneValue(q, "photos"),
          },
        }
      : {}),
  };
}
