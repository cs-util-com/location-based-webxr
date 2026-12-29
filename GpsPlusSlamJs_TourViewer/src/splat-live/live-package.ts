/**
 * The zip the live page saves: the trainer page's own package
 * (`save-package.ts`) with the one stretch that was trained, and the run's
 * log. Pure but for the packing.
 *
 * @see live-package.ts.md
 */

import {
  PACKAGE_FORMAT,
  PACKAGE_VERSION,
  type PackageManifest,
  stretchPath,
  type WalkedLine,
} from "../splat-view/splat-package-format.js";
import { judgeGpuRun } from "../splat-trainer/gpu-trainer.js";
import type { SplatInputs } from "../splat-trainer/recording-reader.js";
import { packSplats, walkNumbers } from "../splat-trainer/save-package.js";
import { toHundredth } from "../splat-trainer/splat-math.js";
import type { WindowMetrics } from "../splat-trainer/trainer-adapter.js";
import type { TrainerSettings } from "../splat-trainer/trainer-defaults.js";
import type { StretchSummary } from "../splat-trainer/window-plan.js";
import type { RunResult } from "./live-trainer.js";

export interface LivePackage {
  readonly census: SplatInputs["census"];
  readonly line: WalkedLine;
  readonly stretch: StretchSummary;
  /** Null where the run stopped before its splat was scored. */
  readonly result: RunResult | null;
  readonly positions: NonNullable<WindowMetrics["positions"]>;
  readonly settings: Pick<TrainerSettings, "goodHeldOutDb" | "weakHeldOutDb">;
}

const NO_SCORE = { heldOutDb: null, atCameraDb: null };

function liveManifest(p: LivePackage): PackageManifest {
  const { heldOutDb, atCameraDb } = p.result ?? NO_SCORE;
  const { verdict, reasons } =
    p.result === null
      ? { verdict: null, reasons: ["training stopped before it was checked"] }
      : judgeGpuRun(
          {
            ...{ outcome: "finished", metrics: p.result },
            ...{ trainingS: 0, ply: null },
          },
          p.settings,
        );
  const number = p.stretch.index + 1;
  return {
    ...{ format: PACKAGE_FORMAT, version: PACKAGE_VERSION, trainer: "gpu" },
    placeholder: false,
    walk: walkNumbers(p.census),
    line: p.line,
    stretches: [
      {
        number,
        fromM: toHundredth(p.stretch.fromM),
        toM: toHundredth(p.stretch.toM),
        photos: p.stretch.frames,
        attempts: 1,
        verdict,
        marked: verdict !== "good",
        reasons,
        ...{ atCameraDb, heldOutDb },
        splat: stretchPath(number),
        positions: p.positions,
      },
    ],
  };
}

export const livePackage = (
  p: LivePackage,
  ply: Blob,
  logText: string,
  positionsFile: string | null = null,
): Promise<Blob> =>
  packSplats(liveManifest(p), new Map([[p.stretch.index + 1, ply]]), {
    logText,
    positionsFile,
  });
