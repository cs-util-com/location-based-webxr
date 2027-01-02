/**
 * The lines measured in one piece of a walk, where its splat shows what was
 * measured: each ray moved like the photos around it in time. Pure.
 *
 * @see piece-measurements.ts.md
 */

import {
  composePose,
  invertPose,
} from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import type {
  RecordedAction,
  WalkCapture,
} from "gps-plus-slam-app-framework/ar/walk-captures";
import type { Vector3 } from "gps-plus-slam-app-framework/core";
import {
  measurementsInPhotoFrame,
  measurementsOfRecording,
  type RecordedMeasurementsOptions,
} from "gps-plus-slam-app-framework/state/recording-measurements";
import {
  addScaled,
  sub,
  unitOf,
} from "gps-plus-slam-app-framework/utils/vector3";

import type { SplatMeasurement } from "../splat-view/package-measurements.js";
import type { CameraPose } from "./splat-inputs.js";

type Measurement = ReturnType<
  typeof measurementsInPhotoFrame
>["measurements"][number];
type MoveRay = NonNullable<RecordedMeasurementsOptions["moveRay"]>;
type TimedCapture = Pick<WalkCapture, "entry" | "capturedAt">;
interface PlacedPhoto {
  readonly entry: string;
  readonly pose: CameraPose;
}

export interface PieceMeasurementsAsk {
  /** All of the recording, or none where nothing was measured. */
  readonly actions: readonly RecordedAction[];
  readonly captures: readonly TimedCapture[];
  /** Of every piece of the walk, also those that are not made. */
  readonly windows: readonly { readonly core: readonly number[] }[];
  /** The piece asked for, from 0. */
  readonly index: number;
  /** Its photos where they were recorded. */
  readonly recorded: readonly PlacedPhoto[];
  /** The same where it is trained on them, perhaps fewer; null for the
   *  recorded places. */
  readonly trained: readonly PlacedPhoto[] | null;
}

/** What takes a recorded place to its corrected one, at the time of a photo. */
interface Move {
  readonly t: number;
  readonly by: ReturnType<typeof composePose>;
}

const copy = ({ position, rotation }: CameraPose) => ({ position, rotation });

function movesOf({
  captures,
  recorded,
  trained,
}: PieceMeasurementsAsk): readonly Move[] {
  const times = new Map(captures.map((c) => [c.entry, c.capturedAt]));
  const from = new Map(recorded.map((p) => [p.entry, p.pose]));
  return (trained ?? [])
    .flatMap(({ entry, pose: to }) => {
      const t = times.get(entry) ?? null;
      const was = from.get(entry);
      return t === null || was === undefined
        ? []
        : [{ t, by: composePose(copy(to), invertPose(copy(was))) }];
    })
    .sort((a, b) => a.t - b.t);
}

const placeAfter = ({ by }: Move, position: Vector3): Vector3 =>
  composePose(by, { position, rotation: [0, 0, 0, 1] }).position;

/** Moves a ray like the photo before and the one after it, each by how near it
 *  is in time; before the first and after the last like that one. */
const moving =
  (moves: readonly Move[]): MoveRay =>
  ({ origin, direction, capturedAt }) => {
    const next = moves.findIndex(({ t }) => t >= capturedAt);
    const after = moves.at(next);
    const before = next > 0 ? moves[next - 1] : after;
    if (before === undefined || after === undefined)
      return { origin, direction };
    const gap = after.t - before.t;
    const share = gap > 0 ? (capturedAt - before.t) / gap : 0;
    const moved = (place: Vector3): Vector3 => {
      const a = placeAfter(before, place);
      return addScaled(a, sub(placeAfter(after, place), a), share);
    };
    const start = moved(origin);
    return {
      origin: start,
      direction: unitOf(sub(moved(addScaled(origin, direction)), start)),
    };
  };

/** The piece in which most of its points were aimed at, the earlier of two
 *  with as many. */
function pieceOf(
  { points }: Measurement,
  times: readonly (readonly number[])[],
): number {
  const votes = times.map(() => 0);
  for (const { capturedAt } of points) {
    const away = times.map((of) =>
      of.reduce(
        (least, t) => Math.min(least, Math.abs(t - capturedAt)),
        Infinity,
      ),
    );
    const nearest = away.indexOf(Math.min(...away));
    votes[nearest] = (votes[nearest] ?? 0) + 1;
  }
  return votes.indexOf(Math.max(...votes));
}

/** In raw WebXR, the frame of the piece's splat. */
export function pieceMeasurements(
  ask: PieceMeasurementsAsk,
): readonly SplatMeasurement[] {
  const moves = movesOf(ask);
  const { measurements } = measurementsInPhotoFrame(
    measurementsOfRecording(
      ask.actions,
      moves.length > 0 ? { moveRay: moving(moves) } : {},
    ),
  );
  const times = ask.windows.map(({ core }) =>
    core.flatMap((i) => ask.captures[i]?.capturedAt ?? []),
  );
  return measurements
    .filter((m) => pieceOf(m, times) === ask.index)
    .map((m) => ({
      ...m,
      points: m.points.map(({ capturedAt: _, ...point }) => point),
    }));
}
