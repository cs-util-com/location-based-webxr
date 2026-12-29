/**
 * How the phone moved during a recording: recorded frame by frame, played
 * back for any moment, and kept in files. Where the phone did not know its
 * place the track has a gap.
 *
 * Sidecar: `pose-track.ts.md`.
 */

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { isFiniteTriple } from "gps-plus-slam-app-framework/utils/finite-triple";
import { Quaternion, Vector3 } from "three";

export interface PoseTrack {
  /** Seconds, ascending. */
  readonly times: readonly number[];
  /** `null`: the phone did not know its place. */
  readonly poses: readonly (Pose | null)[];
}

export interface TrackRecorder {
  /** One frame, its time on the page's clock; `null`: the phone was lost. */
  add(timeMs: number, pose: Pose | null): void;
  /** The track so far, its second 0 at `startedMs` on the page's clock. */
  from(startedMs: number): PoseTrack;
}

/** No slow frame takes this long: the phone was locked or in a call. */
export const PAUSE_S = 0.25;
/** How far a stored rotation's length may be from one. */
const LENGTH_SLACK = 1e-3;

/** What WebXR says about the viewer in a frame. */
interface ViewerPoseLike {
  readonly emulatedPosition: boolean;
  readonly transform: {
    readonly position: Readonly<Record<"x" | "y" | "z", number>>;
    readonly orientation: Readonly<Record<"x" | "y" | "z" | "w", number>>;
  };
}

/** The phone's pose, or `null` when it does not know its place: an emulated
 *  position is a guess. */
export function knownPose(
  viewer: ViewerPoseLike | null | undefined,
): Pose | null {
  if (!viewer || viewer.emulatedPosition) return null;
  const { position: p, orientation: q } = viewer.transform;
  return { position: [p.x, p.y, p.z], rotation: [q.x, q.y, q.z, q.w] };
}

const isRotation = (q: readonly number[]): boolean =>
  Math.abs(Math.hypot(...q) - 1) <= LENGTH_SLACK;

/** Whether `pose` can be stored and read back: judged by the single precision
 *  numbers the file will hold. */
const isStorable = ({ position, rotation }: Pose): boolean =>
  isFiniteTriple(new Float32Array(position)) &&
  isRotation(rotation.map(Math.fround));

/** Records from `timeMs` on, where the phone was at `pose`. */
export function recordTrack(timeMs: number, pose: Pose): TrackRecorder {
  const timesMs = [timeMs];
  const poses: (Pose | null)[] = [isStorable(pose) ? pose : null];
  return {
    add(t, seen) {
      // Also leaves out a time that is not a number.
      if (!(t > timesMs.at(-1)!)) return;
      timesMs.push(t);
      poses.push(seen && isStorable(seen) ? seen : null);
    },
    from: (startedMs) => ({
      times: timesMs.map((t) => (t - startedMs) / 1000),
      poses: [...poses],
    }),
  };
}

/**
 * The pose at `t` seconds: on a straight line between two frames, turning
 * the short way. `null` outside the track and in a gap; with `hold` the last
 * known pose instead (before the first known one, that one).
 */
export function interpolatePose(
  { times, poses }: PoseTrack,
  t: number,
  { hold = false }: { readonly hold?: boolean } = {},
): Pose | null {
  const next = firstFrom(times, t);
  const b = poses[next];
  if (b && times[next] === t) return b;
  const a = poses[next - 1];
  const from = times[next - 1]!;
  const to = times[next]!;
  if (a && b && to - from <= PAUSE_S)
    return mixPoses(a, b, (t - from) / (to - from));
  return hold ? heldPose(poses, next) : null;
}

/** The place in `times` of the first one from `t` on; their number when all
 *  are earlier. Asked many times a frame, of ten thousand and more. */
export function firstFrom(times: readonly number[], t: number): number {
  let [from, to] = [0, times.length];
  while (from < to) {
    const middle = Math.floor((from + to) / 2);
    if (times[middle]! >= t) to = middle;
    else from = middle + 1;
  }
  return from;
}

/** The last known pose before the one at `end`, or else the first known. */
function heldPose(poses: PoseTrack["poses"], end: number): Pose | null {
  for (let i = end - 1; i >= 0; i--) if (poses[i]) return poses[i]!;
  return poses.find((pose) => pose !== null) ?? null;
}

/** From `a` (0) to `b` (1): on a straight line, turning the short way. */
export function mixPoses(a: Pose, b: Pose, k: number): Pose {
  const p = new Vector3(...a.position).lerp(new Vector3(...b.position), k);
  const q = new Quaternion(...a.rotation).slerp(
    new Quaternion(...b.rotation),
    k,
  );
  return { position: [p.x, p.y, p.z], rotation: [q.x, q.y, q.z, q.w] };
}

// ---- in files ----

/** Time, place, rotation. */
const NUMBERS = 8;
/** A gap: a rotation of all zeros, which no pose has. */
const GAP = [0, 0, 0, 0, 0, 0, 0] as const;

/** The poses of `track` from its `first` one on, 8 Float32 each. Of two whose
 *  stored times are the same the first one stays: time must run forwards. */
export function encodePoseTrack(track: PoseTrack, first = 0): ArrayBuffer {
  const stored = track.times.map(Math.fround);
  const rows = stored.flatMap((time, i) => {
    if (i < first || time === stored[i - 1]) return [];
    const pose = track.poses[i];
    return [time, ...(pose ? [...pose.position, ...pose.rotation] : GAP)];
  });
  return new Float32Array(rows).buffer;
}

/**
 * The track in `files`, the parts of one recording in order. Throws an
 * `Error` that names the file and the pose when a value is not a finite
 * number, a rotation is none, time does not run forwards or a file does not
 * end with a whole pose.
 */
export function decodePoseTrack(files: readonly ArrayBuffer[]): PoseTrack {
  const times: number[] = [];
  const poses: (Pose | null)[] = [];
  files.forEach((file, f) => {
    if (file.byteLength % (NUMBERS * Float32Array.BYTES_PER_ELEMENT) !== 0) {
      throw new Error(`pose file ${f + 1}: its length is not whole poses`);
    }
    const numbers = [...new Float32Array(file)];
    for (let i = 0; i < numbers.length; i += NUMBERS) {
      const fail = (why: string): never => {
        throw new Error(`pose file ${f + 1}, pose ${i / NUMBERS + 1}: ${why}`);
      };
      const row = numbers.slice(i, i + NUMBERS);
      if (!row.every(Number.isFinite)) fail("a value is not a finite number");
      const [t, x, y, z, ...q] = row as [
        number,
        ...Pose["position"],
        ...Pose["rotation"],
      ];
      if (t <= (times.at(-1) ?? -Infinity)) fail("time does not run forwards");
      const isGap = row.slice(1).every((v) => v === 0);
      if (!isGap && !isRotation(q)) fail("its rotation is none");
      times.push(t);
      poses.push(isGap ? null : { position: [x, y, z], rotation: q });
    }
  });
  return { times, poses };
}
