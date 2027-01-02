/**
 * What the live page stores of its run, and the check of what comes back: one
 * record that names two files for each piece of the walk, the piece's start
 * (its photos and all it was begun with) and its newest splat, a third for the
 * splat of a longer run beside it, and the recording while pieces wait. Pure but for reading a file's text.
 *
 * @see kept-run-format.ts.md
 */

import type { LensBend } from "../splat-trainer/camera-lens.js";
import {
  fileOf,
  isFlag,
  isNumber,
  isPositive,
  isText,
  type Json,
  listOf,
  oneOf,
  orNull,
  type Readers,
  shaped,
} from "../splat-trainer/kept-records.js";
import type { SplatInputs } from "../splat-trainer/recording-reader.js";
import type { WindowJob, WindowPhoto } from "../splat-trainer/splat-inputs.js";
import type { SplatCameraEntry } from "../splat-trainer/splat-js.js";
import type { StretchSummary } from "../splat-trainer/window-plan.js";
import {
  measurementsIn,
  type SplatMeasurement,
} from "../splat-view/package-measurements.js";
import {
  isWalkedLine,
  type WalkedLine,
} from "../splat-view/splat-package-format.js";
import type { LiveSwitches } from "./live-switches.js";
import type { LiveSetup, RunCarry, RunResult } from "./live-trainer.js";
import type { RunSpeed } from "./train-loop.js";

/** RAISE IT when a field of either file changes its meaning or a new one is
 *  required, and keep a reader for the version left behind. */
export const RUN_VERSION = 3;

/** What the saved zip says of the recording. */
export interface RunSource {
  readonly census: Pick<
    SplatInputs["census"],
    "frames" | "pathM" | "frameWidth" | "frameHeight"
  >;
  readonly line: WalkedLine;
  readonly stretch: StretchSummary;
  readonly positions: "recorded" | "corrected";
  /** The positions as a file for the package. */
  readonly file: string | null;
  /** The photos' poses as a file for it. */
  readonly poses: string;
  /** What was measured in the piece, where its splat shows it; absent without
   *  any, and in a run stored by an older page. */
  readonly measurements?: readonly SplatMeasurement[];
}

/** What one piece was begun with: enough to go on without the recording. */
export interface RunStart {
  /** The recording's file name. */
  readonly name: string;
  /** The scan of this phone it was made from; missing for a chosen file. */
  readonly scan?: string;
  readonly setup: LiveSetup;
  readonly job: WindowJob;
  readonly bend?: LensBend;
  /** One for each photo of the job, in its order. */
  readonly photos: readonly Blob[];
  readonly source: RunSource;
  /** Pieces the walk was planned in; missing, it was one. */
  readonly pieces?: number;
  /** The pieces this run makes, along the walk; missing, this one alone. */
  readonly plan?: readonly StretchSummary[];
}

/** The piece's number along the walk, from 1. */
export const numberOf = ({ source }: Pick<RunStart, "source">): number =>
  source.stretch.index + 1;
/** The numbers of all pieces the run makes. */
export const plannedNumbers = (
  start: Pick<RunStart, "source" | "plan">,
): readonly number[] =>
  (start.plan ?? [start.source.stretch]).map(({ index }) => index + 1);

/** The start of a piece that is over: the first photo, where the view stands,
 *  and what a saved file says. The other photos are only for training. */
export const withoutPhotos = (start: RunStart): RunStart => ({
  ...start,
  job: { ...start.job, photos: start.job.photos.slice(0, 1) },
  photos: start.photos.slice(0, 1),
});

/** How a piece ended, or null for one that did not. */
export type RunOver = "itself" | "enough" | null;

/** A splat's file, its size, and what is known of the splat. */
export interface SplatRecord {
  readonly splat: string;
  readonly splatBytes: number;
  readonly step: number;
  readonly carry: RunCarry;
  readonly over: RunOver;
  readonly result: RunResult | null;
  /** This splat is in a file of the person's; only told of one of two, as
   *  nothing stays stored once both are. */
  readonly saved?: boolean;
}

/** What is stored of one piece; the splat is its first run's. */
export interface PartRecord extends SplatRecord {
  readonly number: number;
  /** The start's file, its size, and how much of it is its text. */
  readonly start: string;
  readonly startBytes: number;
  readonly textBytes: number;
  /** The newest splat of the longer run that makes the first one sharper; null
   *  without one. It never takes the first one's place. */
  readonly sharper: SplatRecord | null;
}

/** A piece that gave no splat, and why. */
export interface LeftOut {
  readonly number: number;
  readonly why: string;
}

export interface RunRecord {
  readonly version: number;
  /** Tells this run from any other. */
  readonly run: string;
  /** The pieces that have a splat; none while the first ones were left out. */
  readonly parts: readonly PartRecord[];
  readonly leftOut: readonly LeftOut[];
  /** While pieces wait to be begun. */
  readonly recording: { readonly file: string; readonly bytes: number } | null;
  /** How often it went on since a splat was stored. */
  readonly tries: number;
  readonly log: string;
}

const isCount = (v: unknown): boolean =>
  Number.isSafeInteger(v) && Number(v) >= 0;
const isTupleOf =
  (length: number) =>
  (v: unknown): boolean =>
    listOf(isNumber)(v) && (v as unknown[]).length === length;
const isOptional =
  (check: (v: unknown) => boolean) =>
  (v: unknown): boolean =>
    v === undefined || check(v);

/** A list of what passes `check`, each piece of the walk once at most. */
const eachOnce =
  (check: (v: unknown) => boolean) =>
  (v: unknown): boolean =>
    listOf(check)(v) &&
    new Set((v as { number: number }[]).map((p) => p.number)).size ===
      (v as unknown[]).length;

const SPLAT = {
  splat: fileOf(".ply"),
  splatBytes: isPositive,
  step: isPositive,
  carry: shaped<RunCarry>({ radius: isPositive, lastRefine: isCount }),
  over: oneOf("itself", "enough", null),
  result: orNull(
    shaped<RunResult>({
      step: isPositive,
      splats: isCount,
      heldOutDb: orNull(isNumber),
      atCameraDb: isNumber,
      photosUsed: isCount,
      speed: shaped<RunSpeed>({
        steps: isNumber,
        s: isNumber,
        restedS: isNumber,
        renewedS: isOptional(isNumber),
      }),
    }),
  ),
  saved: isOptional(isFlag),
};
const isPart = shaped<PartRecord>({
  ...SPLAT,
  number: isPositive,
  start: fileOf(".start"),
  startBytes: isPositive,
  textBytes: isPositive,
  sharper: orNull(shaped<SplatRecord>(SPLAT)),
});

const isRecord = shaped<RunRecord>({
  version: isNumber,
  run: isText,
  parts: eachOnce(isPart),
  leftOut: eachOnce(shaped<LeftOut>({ number: isPositive, why: isText })),
  recording: orNull(
    shaped<NonNullable<RunRecord["recording"]>>({
      file: fileOf(".zip"),
      bytes: isPositive,
    }),
  ),
  tries: isCount,
  log: isText,
});

/** A record of the version that knew one piece only, the walk's first. */
function ofOnePiece({ tries, log, ...part }: Json): Json {
  return {
    ...{ version: RUN_VERSION, run: part["start"], tries, log },
    parts: [{ ...part, number: 1, sharper: null }],
    ...{ leftOut: [], recording: null },
  };
}

/** A record of the version that knew no longer run. */
const withoutLonger = (raw: Json): Json => ({
  ...{ ...raw, version: RUN_VERSION },
  parts: Array.isArray(raw["parts"])
    ? raw["parts"].map((part: Json) => ({ ...part, sharper: null }))
    : null,
});

const checked = (raw: Json): RunRecord | null =>
  isRecord(raw) ? (raw as unknown as RunRecord) : null;

export const RUN_READERS: Readers<RunRecord> = {
  1: (raw) => checked(ofOnePiece(raw)),
  2: (raw) => checked(withoutLonger(raw)),
  3: checked,
};

/** The start's text: all but the photos, of which it has the sizes. */
type StartText = Omit<RunStart, "photos"> & {
  readonly photoBytes: readonly number[];
};

const isStretch = shaped<StretchSummary>({
  id: isText,
  index: isCount,
  fromM: isNumber,
  toM: isNumber,
  frames: isNumber,
});

const isStart = shaped<StartText>({
  name: isText,
  scan: isOptional(isText),
  setup: shaped<LiveSetup>({
    switches: shaped<LiveSwitches>({
      discs: isFlag,
      small: isFlag,
      steps: isFlag,
      round: isFlag,
      far: isFlag,
      early: isFlag,
      besideAr: isOptional(isFlag),
    }),
    maxSplats: isOptional(isPositive),
  }),
  job: shaped<WindowJob>({
    photos: listOf(
      shaped<WindowPhoto>({
        name: isText,
        entry: isText,
        train: isFlag,
        camera: shaped<SplatCameraEntry>({
          image: isText,
          R_w2c_rowmajor: isTupleOf(9),
          t_w2c: isTupleOf(3),
          fx: isPositive,
          fy: isPositive,
          cx: isNumber,
          cy: isNumber,
          width: isPositive,
          height: isPositive,
        }),
        pose: shaped<WindowPhoto["pose"]>({
          position: isTupleOf(3),
          rotation: isTupleOf(4),
        }),
        depth: isTupleOf(0),
        shell: isFlag,
      }),
    ),
    evalFrames: listOf(isText),
    maxIters: isPositive,
    deadlineMs: isNumber,
    prepareCapMs: isNumber,
    photoBudgetBytes: isOptional(isPositive),
    maxSplats: isOptional(isPositive),
    lowMem: oneOf(undefined, true),
    keepM: isPositive,
    trainPositions: listOf(isTupleOf(3)),
    seedVoxelM: isNumber,
    shellVoxelM: isNumber,
    shellDistanceM: isNumber,
    shellGridPx: isNumber,
    etaMinIterations: isNumber,
  }),
  pieces: isOptional(isCount),
  plan: isOptional(listOf(isStretch)),
  bend: isOptional(shaped<LensBend>({ k: isNumber, k2: isNumber })),
  source: shaped<RunSource>({
    census: shaped<RunSource["census"]>({
      frames: isNumber,
      pathM: isNumber,
      frameWidth: isNumber,
      frameHeight: isNumber,
    }),
    line: isWalkedLine,
    stretch: isStretch,
    positions: oneOf("recorded", "corrected"),
    file: orNull(isText),
    poses: isText,
    // Judged by `readStart`: damaged ones must not cost the splat.
    measurements: () => true,
  }),
  photoBytes: listOf(isPositive),
});

/** The start as one file, and how much of it is text. The depth readings stay
 *  out: they only make start splats, and a run is stored from its first
 *  trained splat on. */
export function startFile({ photos, ...rest }: RunStart): {
  readonly file: Blob;
  readonly textBytes: number;
} {
  const job = {
    ...rest.job,
    photos: rest.job.photos.map((p) => ({ ...p, depth: [] })),
  };
  const said: StartText = {
    ...{ ...rest, job },
    photoBytes: photos.map((p) => p.size),
  };
  const text = new Blob([JSON.stringify(said)]);
  return { file: new Blob([text, ...photos]), textBytes: text.size };
}

function parsed(text: string): Json | null {
  try {
    const raw: unknown = JSON.parse(text);
    return isStart(raw) ? (raw as Json) : null;
  } catch {
    return null;
  }
}

/** The start in `file`, its photos still on the disk; null for one that cannot
 *  be used. Rejects where the disk does not give its text. */
export async function readStart(
  file: Blob,
  textBytes: number,
): Promise<RunStart | null> {
  const raw = parsed(await file.slice(0, textBytes).text());
  if (raw === null) return null;
  const { photoBytes, ...rest } = raw as unknown as StartText;
  let at = textBytes;
  const photos = photoBytes.map((size) => file.slice(at, (at += size)));
  const whole = at === file.size && photos.length === rest.job.photos.length;
  if (!whole || photos.length === 0) return null;
  const { measurements: stored, ...source } = rest.source;
  const measurements = measurementsIn(stored);
  return {
    ...rest,
    source: { ...source, ...(measurements === null ? {} : { measurements }) },
    photos,
  };
}
