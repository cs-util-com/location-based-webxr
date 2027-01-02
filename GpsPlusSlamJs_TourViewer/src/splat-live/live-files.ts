/**
 * The files the live page hands over: the zip with all pieces of a walk, and
 * the splat alone for an editor, small and full. Each small file is made once.
 *
 * @see live-files.ts.md
 */

import { packFilesAsZip } from "gps-plus-slam-app-framework/storage";

import type { TrainerSettings } from "../splat-trainer/trainer-defaults.js";
import type { StretchSummary } from "../splat-trainer/window-plan.js";
import type {
  SplatFileKind,
  WalkedLine,
} from "../splat-view/splat-package-format.js";
import {
  openSplatParts,
  type SplatPackageRead,
} from "../splat-view/read-splat-package.js";
import type { RunSource } from "./kept-run-format.js";
import {
  type LivePiece,
  liveManifest,
  livePackage,
  type MissingPiece,
} from "./live-package.js";
import type { RunResult } from "./live-trainer.js";
import type { JoinedPiece } from "./spz-spawn.js";

export interface LiveFilesDeps {
  readonly settings: TrainerSettings;
  /** The splat as an SPZ; rejects where none can be made. */
  readonly toSpz: (ply: Blob) => Promise<Blob>;
  /** The splat as editors expect it; rejects for what is no splat. */
  readonly forEditor: (ply: Blob) => Promise<Blob>;
  /** Several pieces as one such splat; rejects where they cannot be joined. */
  readonly join: (
    pieces: readonly JoinedPiece[],
    line: WalkedLine,
  ) => Promise<Blob>;
  /** The most bytes the pieces' PLYs may have together to be joined. */
  readonly joinMost: number;
  readonly now: () => number;
  readonly log: (line: string) => void;
}

/** The splat alone, as files. */
export interface SplatFiles {
  readonly ply: Blob;
  /** Null where none could be made; the log says why. */
  readonly spz: Blob | null;
  /** Both are zips with a file for each piece. */
  readonly zipped: boolean;
}

/** A piece that has a splat. */
export interface MadePiece {
  readonly source: RunSource;
  readonly ply: Blob;
  readonly result: RunResult | null;
}
/** One that has none. */
export type LackingPiece = Omit<MissingPiece, "splat">;

const errorText = (err: unknown): string =>
  err instanceof Error ? err.message : String(err);
const megabytes = (file: Blob): string => `${(file.size / 1e6).toFixed(1)} MB`;
const number = ({ index }: StretchSummary): string =>
  String(index + 1).padStart(2, "0");

export function createLiveFiles(deps: LiveFilesDeps) {
  /** The SPZs made, for a second save or export of the same splat. */
  const small = new WeakMap<Blob, Blob>();
  async function spzOf(ply: Blob): Promise<Blob | null> {
    const had = small.get(ply);
    if (had !== undefined) return had;
    const from = deps.now();
    try {
      const spz = await deps.toSpz(ply);
      small.set(ply, spz);
      deps.log(
        `SPZ of ${megabytes(spz)} made of a PLY of ${megabytes(ply)} in ${((deps.now() - from) / 1000).toFixed(1)} s`,
      );
      return spz;
    } catch (err) {
      deps.log(`no SPZ, the PLY is used: ${errorText(err)}`);
      return null;
    }
  }

  async function oneFile(ply: Blob): Promise<SplatFiles> {
    return { ply, spz: await spzOf(ply), zipped: false };
  }

  /** All pieces as one splat, or null where they stay apart. */
  async function joined(made: readonly MadePiece[]): Promise<Blob | null> {
    const line = made[0]?.source.line ?? [];
    const bytes = made.reduce((sum, { ply }) => sum + ply.size, 0);
    if (bytes > deps.joinMost) {
      deps.log(
        `one file a piece: ${(bytes / 1e6).toFixed(1)} MB are too much for one`,
      );
      return null;
    }
    try {
      return await deps.join(
        made.map(({ source: { stretch }, ply }) => ({
          ...{ fromM: stretch.fromM, toM: stretch.toM, ply },
        })),
        line,
      );
    } catch (err) {
      deps.log(`one file a piece: ${errorText(err)}`);
      return null;
    }
  }

  async function apart(made: readonly MadePiece[]): Promise<SplatFiles> {
    const files: { readonly at: string; ply: Blob; spz: Blob | null }[] = [];
    // One after the other: each is large while it is worked on.
    for (const { source, ply } of made) {
      const turned = await deps.forEditor(ply);
      files.push({
        ...{ at: number(source.stretch), ply: turned },
        spz: await spzOf(turned),
      });
    }
    const zip = (kind: SplatFileKind): Promise<Blob> =>
      packFilesAsZip(
        files.map((f) => ({ path: `${f.at}.${kind}`, data: f[kind] ?? f.ply })),
      );
    return {
      ply: await zip("ply"),
      spz: files.every(({ spz }) => spz !== null) ? await zip("spz") : null,
      zipped: true,
    };
  }

  async function exported(pieces: readonly MadePiece[]): Promise<SplatFiles> {
    const [first] = pieces;
    if (pieces.length === 1 && first !== undefined)
      return oneFile(await deps.forEditor(first.ply));
    const one = await joined(pieces);
    return one === null ? apart(pieces) : oneFile(one);
  }

  /** The export made last, for a second one of the same splats. */
  let last: {
    readonly of: readonly Blob[];
    readonly files: SplatFiles;
  } | null = null;

  return {
    /** The pieces as a package that was never packed, to be walked through;
     *  null without a splat. Each is read only when it is asked for. */
    open(
      pieces: readonly (MadePiece | LackingPiece)[],
    ): SplatPackageRead | null {
      const made = pieces.filter((p): p is MadePiece => "source" in p);
      const [first] = made;
      if (first === undefined) return null;
      const { census, line } = first.source;
      const manifest = liveManifest(
        { census, line, settings: deps.settings },
        pieces.map((p) => {
          if (!("source" in p)) return { ...p, splat: null };
          const { stretch, positions, poses, file, measurements } = p.source;
          return {
            ...{ stretch, positions, poses, positionsFile: file },
            ...(measurements === undefined ? {} : { measurements }),
            ...{ result: p.result, splat: { file: p.ply, kind: "ply" } },
          };
        }),
      );
      const splats = new Map(
        made.map(({ source, ply }) => [source.stretch.index + 1, ply]),
      );
      return openSplatParts({ manifest, splats });
    },
    /** The splat for an editor: one file where the pieces can be joined.
     *  Rejects for what is no splat. */
    async forEditors(pieces: readonly MadePiece[]): Promise<SplatFiles> {
      const same =
        last !== null &&
        last.of.length === pieces.length &&
        pieces.every(({ ply }, i) => last?.of[i] === ply);
      if (last === null || !same)
        last = {
          of: pieces.map(({ ply }) => ply),
          files: await exported(pieces),
        };
      return last.files;
    },
    /** The zip with every piece of `pieces`, along the walk. A save never fails
     *  because of the SPZ: the PLY takes its place. */
    async pack(
      pieces: readonly (MadePiece | LackingPiece)[],
      logText: () => string,
    ): Promise<Blob> {
      const all: (LivePiece | MissingPiece)[] = [];
      let walk: Pick<RunSource, "census" | "line"> | null = null;
      for (const piece of pieces) {
        if (!("source" in piece)) {
          all.push({ ...piece, splat: null });
          continue;
        }
        const { source, ply, result } = piece;
        const { stretch, positions, poses, file, measurements } = source;
        walk ??= source;
        const spz = await spzOf(ply);
        all.push({
          ...{ stretch, positions, poses, positionsFile: file, result },
          ...(measurements === undefined ? {} : { measurements }),
          splat:
            spz === null
              ? { file: ply, kind: "ply" }
              : { file: spz, kind: "spz" },
        });
      }
      if (walk === null) throw new Error("there is no splat to save");
      const { census, line } = walk;
      return livePackage(
        { census, line, settings: deps.settings },
        all,
        logText(),
      );
    },
  };
}
