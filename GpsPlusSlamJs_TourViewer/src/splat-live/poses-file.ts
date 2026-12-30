/**
 * `poses.json` of a saved splat: where each photo of the run was taken and
 * with which lens, as the trainer had it, so that other programs can lay the
 * photos over the splat. Pure.
 *
 * @see poses-file.ts.md
 */

import { isJsonObject } from "gps-plus-slam-app-framework/utils/json-guards";

import type { LensBend } from "../splat-trainer/camera-lens.js";
import type { WindowPhoto } from "../splat-trainer/splat-inputs.js";

export const POSES_ENTRY = "poses.json";

export interface RunPoses {
  /** The photos the run used, with the cameras it trained on. */
  readonly photos: readonly Pick<WindowPhoto, "entry" | "train" | "camera">[];
  /** The recording's folder in its zip, left out of the photos' names. */
  readonly folder: string;
  readonly positions: "recorded" | "corrected";
  /** The lens, where the photos were freed from it before training. */
  readonly bend?: LensBend;
}

/** Nine digits: a hundredth of a millimetre at 10 km, a third of the size. */
const short = (x: number): number => Number(x.toPrecision(9));

export function posesFile(run: RunPoses): string {
  const photos = run.photos.map(({ entry, train, camera }) => {
    const { R_w2c_rowmajor: R, t_w2c: t, width, height } = camera;
    const row = (r: number): number[] => [
      ...R.slice(r * 3, r * 3 + 3),
      t[r] ?? 0,
    ];
    return {
      name: entry.slice(run.folder.length),
      worldToCamera: [...[0, 1, 2].flatMap(row).map(short), 0, 0, 0, 1],
      ...{ width, height, fx: short(camera.fx), fy: short(camera.fy) },
      ...{ cx: short(camera.cx), cy: short(camera.cy) },
      ...(run.bend === undefined
        ? {}
        : { distortion: { k: short(run.bend.k), k2: short(run.bend.k2) } }),
      use: train ? "trained" : "held-out",
      position: run.positions,
    };
  });
  return fileOf(photos);
}

const fileOf = (photos: readonly unknown[]): string =>
  `${JSON.stringify({ format: "splat-poses", version: 1, photos })}\n`;

/** The photos of such a text; none for one that cannot be read. */
function photosIn(text: string): readonly object[] {
  try {
    const file: unknown = JSON.parse(text);
    const photos = isJsonObject(file) ? file["photos"] : null;
    return Array.isArray(photos) ? photos.filter(isJsonObject) : [];
  } catch {
    return [];
  }
}

/** The files of several pieces in one, each photo with the number of its piece
 *  as `stretch`; that of one piece as it is, null without any. Never throws. */
export function joinPoses(
  files: readonly { readonly number: number; readonly text: string }[],
): string | null {
  const [first] = files;
  if (first === undefined) return null;
  if (files.length === 1) return first.text;
  return fileOf(
    files.flatMap(({ number, text }) =>
      photosIn(text).map((photo) => ({ ...photo, stretch: number })),
    ),
  );
}
