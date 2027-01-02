/**
 * The zip the live page saves: a splat package
 * (`save-package.ts`) with the pieces of the walk that were trained, the ones
 * left out by name, the photos' poses and the run's log. Pure but for the
 * packing.
 *
 * @see live-package.ts.md
 */

import {
  PACKAGE_FORMAT,
  PACKAGE_VERSIONS,
  type PackageManifest,
  type PackageStretch,
  type SplatFileKind,
  stretchPath,
} from "../splat-view/splat-package-format.js";
import { judgeGpuRun } from "../splat-trainer/gpu-trainer.js";
import { packSplats, walkNumbers } from "../splat-trainer/save-package.js";
import { toHundredth } from "../splat-trainer/splat-math.js";
import { joinPositions } from "../splat-trainer/stored-positions.js";
import type { TrainerSettings } from "../splat-trainer/trainer-defaults.js";
import type { StretchSummary } from "../splat-trainer/window-plan.js";
import type { RunSource } from "./kept-run-format.js";
import type { RunResult } from "./live-trainer.js";
import { joinPoses, POSES_ENTRY } from "./poses-file.js";

export interface LiveWalk extends Pick<RunSource, "census" | "line"> {
  readonly settings: Pick<TrainerSettings, "goodHeldOutDb" | "weakHeldOutDb">;
}

/** One piece of the walk with its splat. */
export interface LivePiece {
  readonly stretch: StretchSummary;
  readonly positions: RunSource["positions"];
  /** Null where the piece stopped before its splat was scored. */
  readonly result: RunResult | null;
  readonly splat: { readonly file: Blob; readonly kind: SplatFileKind };
  /** Its photos' poses, as text. */
  readonly poses: string;
  /** Its photos' positions, as text; null without corrected ones. */
  readonly positionsFile: string | null;
  /** What was measured in it; absent without any. */
  readonly measurements?: RunSource["measurements"];
}
/** One that has none, and why. */
export interface MissingPiece {
  readonly stretch: StretchSummary;
  readonly splat: null;
  readonly why: string;
}

const NO_SCORE = { heldOutDb: null, atCameraDb: null };
const isMade = (p: LivePiece | MissingPiece): p is LivePiece =>
  p.splat !== null;

function judged(
  p: LivePiece | MissingPiece,
  settings: LiveWalk["settings"],
): Pick<PackageStretch, "verdict" | "reasons"> {
  if (!isMade(p)) return { verdict: null, reasons: [p.why] };
  if (p.result === null)
    return {
      verdict: null,
      reasons: ["training stopped before it was checked"],
    };
  return judgeGpuRun(p.result.heldOutDb, settings);
}

function stretchOf(
  p: LivePiece | MissingPiece,
  settings: LiveWalk["settings"],
): PackageStretch {
  const number = p.stretch.index + 1;
  const { heldOutDb, atCameraDb } = (isMade(p) ? p.result : null) ?? NO_SCORE;
  const { verdict, reasons } = judged(p, settings);
  return {
    number,
    fromM: toHundredth(p.stretch.fromM),
    toM: toHundredth(p.stretch.toM),
    photos: p.stretch.frames,
    attempts: 1,
    verdict,
    marked: verdict !== "good",
    reasons,
    ...{ atCameraDb, heldOutDb },
    ...(isMade(p)
      ? {
          splat: stretchPath(number, p.splat.kind),
          positions: p.positions,
          ...(p.measurements?.length ? { measurements: p.measurements } : {}),
        }
      : { splat: null }),
  };
}

/** What the package's manifest says of `pieces`, along the walk. */
export function liveManifest(
  walk: LiveWalk,
  pieces: readonly (LivePiece | MissingPiece)[],
): PackageManifest {
  const made = pieces.filter(isMade);
  // A page that knows no SPZ has to be told by the version.
  const kind = made.some((p) => p.splat.kind === "spz") ? "spz" : "ply";
  return {
    ...{ format: PACKAGE_FORMAT, version: PACKAGE_VERSIONS[kind] },
    trainer: "gpu",
    placeholder: false,
    walk: walkNumbers(walk.census),
    line: walk.line,
    stretches: pieces.map((p) => stretchOf(p, walk.settings)),
  };
}

/** `pieces` along the walk. */
export function livePackage(
  walk: LiveWalk,
  pieces: readonly (LivePiece | MissingPiece)[],
  logText: string,
): Promise<Blob> {
  const made = pieces.filter(isMade);
  const numbered = made.map((p) => ({ ...p, number: p.stretch.index + 1 }));
  const [first] = made;
  const poses = joinPoses(
    numbered.map(({ number, poses: text }) => ({ number, text })),
  );
  return packSplats(
    liveManifest(walk, pieces),
    new Map(numbered.map(({ number, splat }) => [number, splat.file])),
    {
      logText,
      // Of one piece the text stays as it was made.
      positionsFile:
        made.length === 1
          ? (first?.positionsFile ?? null)
          : joinPositions(made.map((p) => p.positionsFile)),
      poses: poses === null ? null : { path: POSES_ENTRY, data: poses },
    },
  );
}
