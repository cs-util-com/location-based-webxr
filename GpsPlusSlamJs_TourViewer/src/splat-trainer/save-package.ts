/**
 * The file the splat trainer page saves: a zip with a manifest,
 * `splat-package.json`, and one splat per stretch that goes into the file.
 * A file from the practice trainer holds no splats, and the manifest says
 * plainly that it is a placeholder and which trainer made it. The manifest
 * carries the walk's numbers, the walked line and each stretch's verdict,
 * never a file name of the recording.
 *
 * @see save-package.ts.md
 */

import {
  packFilesAsZip,
  type ZipEntryInput,
} from "gps-plus-slam-app-framework/storage";

import {
  PACKAGE_FORMAT,
  PACKAGE_MANIFEST,
  PACKAGE_VERSION,
  type PackageManifest,
  stretchPath,
} from "../splat-view/splat-package-format.js";
import type { SplatParts } from "../splat-view/read-splat-package.js";
import { toHundredth } from "./splat-math.js";
import {
  stretchNo,
  type TrainerPageState,
  windowsInFile,
  type WindowState,
} from "./trainer-page-slice.js";

/** `<recording name>-splat.zip`, from a name a person chose: kept to safe characters. */
export function packageFileName(recordingName: string): string {
  const base = recordingName
    .replace(/\.zip$/i, "")
    .replace(/[^\p{L}\p{N}._-]+/gu, "-")
    .replace(/^[-.]+|[-.]+$/g, "")
    .slice(0, 80);
  return `${base === "" ? "recording" : base}-splat.zip`;
}

const round1 = (x: number): number => Math.round(x * 10) / 10;

function packageManifest(
  state: TrainerPageState,
  splats: ReadonlyMap<string, Blob>,
  windows: readonly WindowState[] = windowsInFile(state),
): PackageManifest {
  const census = state.recording?.census ?? null;
  // Decided by the trainer, not by which splats happen to exist: a
  // practice file is a placeholder even if a splat were in the table.
  const placeholder = state.trainer === "practice";
  return {
    format: PACKAGE_FORMAT,
    version: PACKAGE_VERSION,
    trainer: state.trainer,
    placeholder,
    ...(placeholder
      ? { note: "A placeholder from a practice run: it holds no splat." }
      : {}),
    walk:
      census === null
        ? null
        : {
            photos: census.frames,
            lengthM: round1(census.pathM),
            photoWidth: census.frameWidth,
            photoHeight: census.frameHeight,
          },
    line: state.recording?.line ?? null,
    stretches: windows.map((w) => ({
      number: stretchNo(w),
      // As fine as the line's metres, so that each point of the line falls
      // into its own stretch.
      fromM: toHundredth(w.fromM),
      toM: toHundredth(w.toM),
      photos: w.frames,
      attempts: w.attempt,
      verdict: w.judgement?.verdict ?? null,
      marked: w.judgement?.verdict !== "good",
      reasons: w.judgement?.reasons ?? [],
      atCameraDb: w.metrics?.atCameraDb ?? null,
      heldOutDb: w.metrics?.heldOutDb ?? null,
      splat: splats.has(w.id) ? stretchPath(stretchNo(w)) : null,
    })),
  };
}

/**
 * What the viewer is handed to look at, unpacked: the walk as it would be
 * saved, and with it the stretch `look` (its number) when it would be left
 * out, so that somebody can look before they decide. Null when that stretch,
 * or any at all, has no splat, and when that stretch was thrown away: a link
 * opened earlier asks for it again at each reload.
 */
export function partsToLookAt(
  state: TrainerPageState,
  splats: ReadonlyMap<string, Blob>,
  look: number | null,
): SplatParts | null {
  const inFile = windowsInFile(state);
  const windows = state.windows.filter(
    (w) =>
      splats.has(w.id) &&
      (inFile.includes(w) ||
        (stretchNo(w) === look && w.decision !== "discard")),
  );
  const found = windows.some((w) => look === null || stretchNo(w) === look);
  if (!found) return null;
  return {
    manifest: packageManifest(state, splats, windows),
    splats: new Map(
      windows.flatMap((w) => {
        const ply = splats.get(w.id);
        return ply === undefined ? [] : [[stretchNo(w), ply] as const];
      }),
    ),
  };
}

export function buildPackage(
  state: TrainerPageState,
  splats: ReadonlyMap<string, Blob>,
): Promise<Blob> {
  const entries: ZipEntryInput[] = [
    {
      path: PACKAGE_MANIFEST,
      // Not indented: that would put every number of the line on a line of
      // its own.
      data: `${JSON.stringify(packageManifest(state, splats))}\n`,
    },
  ];
  for (const w of windowsInFile(state)) {
    const ply = splats.get(w.id);
    if (ply !== undefined) {
      entries.push({ path: stretchPath(stretchNo(w)), data: ply });
    }
  }
  return packFilesAsZip(entries);
}
