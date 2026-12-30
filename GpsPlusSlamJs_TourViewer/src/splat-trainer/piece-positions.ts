/**
 * The corrected photo positions of one piece, from the first of three places
 * that has them: the recording's zip, what this browser calculated before, and
 * the calculation. All three give the same job. Loads the calculation only
 * when it is needed.
 *
 * @see piece-positions.ts.md
 */

import {
  PHOTO_POSITIONS_CALCULATION,
  type PhotoPositionsPiece,
  writePhotoPositions,
} from "gps-plus-slam-app-framework/ar/photo-positions-file";
import { pieceFrames } from "gps-plus-slam-app-framework/ar/walk-windows";

import type { LensBend } from "./camera-lens.js";
import { correctedJob } from "./corrected-job.js";
import type { KeptPositions } from "./kept-positions.js";
import type { CalculatedPiece, LineUp } from "./line-up.js";
import type { SplatInputs } from "./recording-reader.js";
import type { WindowJob } from "./splat-inputs.js";
import {
  joinPositions,
  type RecordedPhoto,
  storedPiece,
} from "./stored-positions.js";
import type { PlannedWindow } from "./window-plan.js";

export interface PiecePositionsDeps {
  /** The text stored in the recording's zip, null without any. */
  readonly inRecording: (
    recording: Blob,
    folder: string,
  ) => Promise<string | null>;
  readonly kept: KeptPositions;
  readonly lineUp: () => Promise<LineUp>;
  /** The library's version, for a person who looks for a fault. */
  readonly library: () => string;
  readonly now: () => number;
}

interface PieceAsk {
  readonly recording: Blob;
  readonly inputs: SplatInputs;
  readonly planned: PlannedWindow;
  /** What this card trains: all photos of `planned`, or a part of them. */
  readonly job: WindowJob;
  /** One per `job.photos` entry. */
  readonly photos: readonly Blob[];
}

interface PieceHooks {
  readonly signal: AbortSignal;
  /** How far the calculation is, 0 to 1; never called without one. */
  readonly onFraction: (fraction: number) => void;
  /** A line for the log. */
  readonly say: (line: string) => void;
}

type PiecePositions =
  | {
      readonly kind: "corrected";
      readonly job: WindowJob;
      readonly bend: LensBend;
      /** The positions as a file of their own; null when they cannot be
       *  written. */
      readonly file: string | null;
    }
  | { readonly kind: "recorded" };

/** Never rejects. */
export type PlacePiece = (
  ask: PieceAsk,
  hooks: PieceHooks,
) => Promise<PiecePositions>;

const errorText = (err: unknown): string =>
  err instanceof Error ? err.message : String(err);

const fileOf = (piece: PhotoPositionsPiece, library: string): string =>
  writePhotoPositions({
    calculation: PHOTO_POSITIONS_CALCULATION,
    library,
    pieces: [piece],
  });

/** The photos of the whole piece, and those of the job. */
function photosOf({ inputs, planned, job }: PieceAsk): {
  readonly whole: RecordedPhoto[];
  readonly part: RecordedPhoto[];
} {
  const from = inputs.folder.length;
  return {
    whole: pieceFrames(planned.window).flatMap(({ frame, train }) => {
      const c = inputs.captures[frame];
      return c === undefined
        ? []
        : [{ file: c.entry.slice(from), heldOut: !train, pose: c }];
    }),
    part: job.photos.map((p) => ({
      ...{ file: p.entry.slice(from), heldOut: !p.train, pose: p.pose },
    })),
  };
}

/** `job` on the positions in `text`. Throws, with the reason, when they do
 *  not fit it. */
function fromText(
  text: string,
  job: WindowJob,
  { whole, part }: ReturnType<typeof photosOf>,
): PiecePositions {
  const found = storedPiece(text, [whole, part]);
  if (found.kind === "unfit") throw new Error(found.why);
  const { piece, library } = found;
  const byFile = new Map(piece.photos.map((p) => [p.file, p]));
  const photos = part.flatMap(({ file }, index) => {
    const stored = byFile.get(file);
    return stored === undefined ? [] : [{ ...stored, index }];
  });
  const made = correctedJob(job, { photos, lens: piece.lens }, piece.photoSize);
  if (made.kind === "unusable") throw new Error(made.why);
  return { ...made, file: fileOf(piece, library) };
}

const calculatedPiece = (
  { photos, lens, photoSize }: CalculatedPiece,
  part: readonly RecordedPhoto[],
): PhotoPositionsPiece => ({
  ...{ lens, photoSize },
  photos: photos.map(({ index, ...pose }) => ({
    file: part[index]?.file ?? "",
    ...pose,
  })),
});

export function createPiecePositions(deps: PiecePositionsDeps): PlacePiece {
  return async (ask, { signal, onFraction, say }) => {
    const { recording, inputs, job, photos } = ask;
    const key = inputs.fingerprint.contentKey;
    const recorded = photosOf(ask);
    /** What the browser has of this recording, of other pieces too. */
    let before: string | null = null;

    const places = [
      {
        read: () => deps.inRecording(recording, inputs.folder),
        used: "positions from the recording",
        what: "the positions in the recording",
      },
      {
        read: async () => (before = await deps.kept.recall(key)),
        used: "positions kept from an earlier run",
        what: "the positions kept in the browser",
      },
    ];
    for (const { read, used, what } of places) {
      try {
        const text = await read();
        if (text === null) continue;
        const stored = fromText(text, job, recorded);
        say(used);
        return stored;
      } catch (err) {
        say(`${what} are not used: ${errorText(err)}`);
      }
    }

    const from = deps.now();
    const took = (): string => `${((deps.now() - from) / 1000).toFixed(1)} s`;
    const asRecorded = (why: string): PiecePositions => {
      say(`positions as recorded: ${why}, after ${took()}`);
      return { kind: "recorded" };
    };
    try {
      onFraction(0);
      const lineUp = await deps.lineUp();
      const { corrected, result, said } = await lineUp(
        { job, photos, projection: inputs.projectionMatrix },
        { signal, onFraction },
      );
      if (corrected === undefined || result === undefined) {
        return asRecorded(said.why ?? "no reason");
      }
      say(`positions calculated in ${took()}`);
      let file: string | null = null;
      try {
        file = fileOf(calculatedPiece(result, recorded.part), deps.library());
        await deps.kept.keep(key, joinPositions([file, before]) ?? file);
      } catch (err) {
        say(
          `the positions could not be kept in the browser: ${errorText(err)}`,
        );
      }
      return { kind: "corrected", ...corrected, file };
    } catch (err) {
      return asRecorded(errorText(err));
    }
  };
}
