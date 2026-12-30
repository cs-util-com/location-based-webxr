/**
 * The file the splat page saves: a zip with a manifest,
 * `splat-package.json`, and one splat per stretch that goes into the file.
 * What the manifest says is the caller's (`../splat-live/live-package.ts`).
 *
 * @see save-package.ts.md
 */

import { PHOTO_POSITIONS_ENTRY } from "gps-plus-slam-app-framework/ar/photo-positions-file";
import {
  packFilesAsZip,
  type ZipEntryInput,
} from "gps-plus-slam-app-framework/storage";

import {
  PACKAGE_MANIFEST,
  type PackageManifest,
  type SplatFileKind,
} from "../splat-view/splat-package-format.js";

/** The recording's name, which a person chose, kept to safe characters. */
function safeName(recordingName: string): string {
  const base = recordingName
    .replace(/\.zip$/i, "")
    .replace(/[^\p{L}\p{N}._-]+/gu, "-")
    .replace(/^[-.]+|[-.]+$/g, "")
    .slice(0, 80);
  return base === "" ? "recording" : base;
}

/** `<recording name>-splat.zip`. */
export const packageFileName = (recordingName: string): string =>
  `${safeName(recordingName)}-splat.zip`;

/** `<recording name>.ply` or `.spz`: the splat alone. */
export const splatFileName = (
  recordingName: string,
  kind: SplatFileKind,
): string => `${safeName(recordingName)}.${kind}`;

const round1 = (x: number): number => Math.round(x * 10) / 10;

/** What the manifest says of the whole walk. */
export const walkNumbers = (census: {
  readonly frames: number;
  readonly pathM: number;
  readonly frameWidth: number;
  readonly frameHeight: number;
}): NonNullable<PackageManifest["walk"]> => ({
  photos: census.frames,
  lengthM: round1(census.pathM),
  photoWidth: census.frameWidth,
  photoHeight: census.frameHeight,
});

/** The package's zip: the manifest, the run's log, the photos' corrected
 *  positions and poses where there are any, and `splats` by their stretches'
 *  numbers, each under the path that the manifest gives it. */
export function packSplats(
  manifest: PackageManifest,
  splats: ReadonlyMap<number, Blob>,
  {
    logText = "",
    positionsFile = null,
    poses = null,
  }: {
    readonly logText?: string | undefined;
    readonly positionsFile?: string | null;
    readonly poses?: {
      readonly path: string;
      readonly data: string;
    } | null;
  } = {},
): Promise<Blob> {
  const entries: ZipEntryInput[] = [
    {
      path: PACKAGE_MANIFEST,
      // Not indented: that would put every number of the line on a line of
      // its own.
      data: `${JSON.stringify(manifest)}\n`,
    },
  ];
  if (logText !== "") entries.push({ path: "run-log.txt", data: logText });
  if (positionsFile !== null) {
    entries.push({ path: PHOTO_POSITIONS_ENTRY, data: positionsFile });
  }
  if (poses !== null) entries.push(poses);
  for (const { number, splat: path } of manifest.stretches) {
    const data = splats.get(number);
    if (path !== null && data !== undefined) entries.push({ path, data });
  }
  return packFilesAsZip(entries);
}
