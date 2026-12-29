/**
 * Which trainer the splat trainer page runs, from its address. The page
 * runs the real trainer on the graphics card, unless the address says
 * exactly `?trainer=practice`: then it runs the scripted practice
 * trainer, which the page shows as a practice run. A phone trains with a
 * phone's settings; `?trainer=phone` gives them to any device, and only with
 * it `steps`, `splats`, `photomb`, `metres` and `photos` set those. With the
 * practice trainer, `gpu=integrated`, `gpu=no-webgpu` or `gpu=no-adapter`
 * makes its probe report that, and `pace=<n>` runs it n times faster. Unknown
 * values fall back to the defaults, never to NaN. With any trainer,
 * `positions=exact` corrects the photos' positions before a sharper version.
 *
 * @see trainer-choice.ts.md
 */

import { PIECE_M } from "gps-plus-slam-app-framework/ar/walk-window-settings";

import { parsePace } from "./fake-trainer.js";
import type { GpuProbe } from "./trainer-adapter.js";
import {
  PHONE_VALUES,
  phoneSettings,
  type PhoneValues,
  TRAINER_DEFAULTS,
} from "./trainer-defaults.js";
import { sharperSettings, type VersionSettings } from "./sharper-settings.js";

export interface TrainerChoice {
  /** Which trainer runs: `practice` only for `?trainer=practice`; `phone`,
   *  the real one with a phone's settings on any device, only for
   *  `?trainer=phone`. */
  readonly trainer: "practice" | "gpu" | "phone";
  readonly gpu: GpuProbe["kind"];
  readonly pace: number;
  /** The stretch (1-based) whose first try loses the graphics card in
   *  the practice run (`lost=<n>`), or null. */
  readonly lost: number | null;
  /** The stretch (1-based) that runs out of memory in the practice run, two
   *  times (`memory=<n>`), and the one whose sharper version always does
   *  (`sharpermemory=<n>`), or null. */
  readonly memory: number | null;
  readonly sharperMemory: number | null;
  /** Every first try of the practice run comes out not good enough
   *  (`poor=1`). */
  readonly poor: boolean;
  /** A sharper version first corrects where its photos were taken, only for
   *  exactly `positions=exact`; absent otherwise. */
  readonly exactPositions?: true;
  /** The phone's values, with `trainer` `phone` only. */
  readonly phone?: PhoneValues;
}

/** What `gpu=` may make the practice trainer's probe report. */
const PRACTICE_PROBES: readonly GpuProbe["kind"][] = [
  "integrated",
  "no-webgpu",
  "no-adapter",
];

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
  const gpu = PRACTICE_PROBES.find((kind) => kind === q.get("gpu"));
  const asked = q.get("trainer");
  return {
    trainer: asked === "practice" || asked === "phone" ? asked : "gpu",
    gpu: gpu ?? "ready",
    pace: parsePace(q.get("pace")),
    lost: positiveIntegerOrNull(q.get("lost")),
    memory: positiveIntegerOrNull(q.get("memory")),
    sharperMemory: positiveIntegerOrNull(q.get("sharpermemory")),
    poor: q.get("poor") === "1",
    ...(q.get("positions") === "exact"
      ? { exactPositions: true as const }
      : {}),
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

/** The settings a run trains with, and whose they are, for its log. */
export interface RunProfile {
  readonly name: "phone" | "computer";
  readonly settings: VersionSettings;
}

/** A phone's settings for a device in the hand (`isHandheld`) and for
 *  `?trainer=phone`, whose values they then take; a computer's otherwise. */
export function runProfile(
  choice: TrainerChoice,
  handheld: boolean,
): RunProfile {
  const phone = handheld || choice.phone !== undefined;
  const name = phone ? "phone" : "computer";
  const first = phone
    ? phoneSettings(choice.phone ?? PHONE_VALUES)
    : TRAINER_DEFAULTS;
  return { name, settings: { first, sharper: sharperSettings(name, first) } };
}
