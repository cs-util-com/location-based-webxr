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

import { PHOTO_POSITIONS_ENTRY } from "gps-plus-slam-app-framework/ar/photo-positions-file";
import {
  packFilesAsZip,
  type ZipEntryInput,
} from "gps-plus-slam-app-framework/storage";

import {
  PACKAGE_FORMAT,
  PACKAGE_MANIFEST,
  PACKAGE_VERSIONS,
  type PackageManifest,
  type SplatFileKind,
  stretchPath,
} from "../splat-view/splat-package-format.js";
import type { SplatParts } from "../splat-view/read-splat-package.js";
import { canCompare, keptVersion, resultOf } from "./sharper-version.js";
import { toHundredth } from "./splat-math.js";
import type { VersionName } from "./trainer-adapter.js";
import {
  stretchNo,
  type TrainerPageState,
  windowsInFile,
  type WindowState,
} from "./trainer-page-slice.js";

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

/** The trained splats beside the state, by stretch id: the first versions'
 *  and, apart from them, the sharper ones'. */
export interface SplatTables {
  readonly splats: ReadonlyMap<string, Blob>;
  readonly sharper?: { readonly splats: ReadonlyMap<string, Blob> };
}

/** The splat of `version` of `w`: by default the one that is kept. */
const splatOf = (
  tables: SplatTables,
  w: WindowState,
  version: VersionName = keptVersion(w),
): Blob | undefined =>
  (version === "sharper" ? tables.sharper?.splats : tables.splats)?.get(w.id);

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

type VersionOf = (w: WindowState) => VersionName;

function packageManifest(
  state: TrainerPageState,
  splats: SplatTables,
  windows: readonly WindowState[] = windowsInFile(state),
  versionOf: VersionOf = keptVersion,
): PackageManifest {
  const census = state.recording?.census ?? null;
  // Decided by the trainer, not by which splats happen to exist: a
  // practice file is a placeholder even if a splat were in the table.
  const placeholder = state.trainer === "practice";
  return {
    format: PACKAGE_FORMAT,
    version: PACKAGE_VERSIONS.ply,
    trainer: state.trainer,
    placeholder,
    ...(placeholder
      ? { note: "A placeholder from a practice run: it holds no splat." }
      : {}),
    walk: census === null ? null : walkNumbers(census),
    line: state.recording?.line ?? null,
    stretches: windows.map((w) => {
      const version = versionOf(w);
      const { metrics, judgement } = resultOf(w, version);
      const hasSplat = splatOf(splats, w, version) !== undefined;
      return {
        number: stretchNo(w),
        // As fine as the line's metres, so that each point of the line falls
        // into its own stretch.
        fromM: toHundredth(w.fromM),
        toM: toHundredth(w.toM),
        photos: w.frames,
        attempts: w.attempt,
        verdict: judgement?.verdict ?? null,
        marked: judgement?.verdict !== "good",
        reasons: judgement?.reasons ?? [],
        atCameraDb: metrics?.atCameraDb ?? null,
        heldOutDb: metrics?.heldOutDb ?? null,
        ...(hasSplat
          ? {
              splat: stretchPath(stretchNo(w)),
              version,
              // Only a sharper version can have trained on corrected ones; when
              // nobody noted which, the file says nothing.
              ...(version === "first"
                ? { positions: "recorded" }
                : metrics?.positions === undefined
                  ? {}
                  : { positions: metrics.positions }),
            }
          : { splat: null }),
      };
    }),
  };
}

/**
 * What the viewer is handed to look at, unpacked: the walk as it would be
 * saved. Null when the stretch it is opened at, `look` (its number, null for
 * the start), or any at all, has no splat. `version` shows the whole walk in
 * that version, kept or not: a stretch that has no sharper one in its first.
 */
export function partsToLookAt(
  state: TrainerPageState,
  splats: SplatTables,
  look: number | null,
  version?: VersionName,
): SplatParts | null {
  const versionOf: VersionOf = (w) =>
    version === undefined
      ? keptVersion(w)
      : version === "sharper" && canCompare(w)
        ? "sharper"
        : "first";
  const windows = windowsInFile(state).filter(
    (w) => splatOf(splats, w, versionOf(w)) !== undefined,
  );
  const found = windows.some((w) => look === null || stretchNo(w) === look);
  if (!found) return null;
  return {
    manifest: packageManifest(state, splats, windows, versionOf),
    splats: new Map(
      windows.flatMap((w) => {
        const ply = splatOf(splats, w, versionOf(w));
        return ply === undefined ? [] : [[stretchNo(w), ply] as const];
      }),
    ),
  };
}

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

export function buildPackage(
  state: TrainerPageState,
  splats: SplatTables,
  logText?: string,
): Promise<Blob> {
  const held = new Map<number, Blob>();
  for (const w of windowsInFile(state)) {
    const ply = splatOf(splats, w);
    if (ply !== undefined) held.set(stretchNo(w), ply);
  }
  return packSplats(packageManifest(state, splats), held, { logText });
}
