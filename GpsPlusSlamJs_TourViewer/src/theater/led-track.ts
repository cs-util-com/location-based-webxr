/**
 * How a small figure was led during a recording: recorded frame by frame,
 * played back for any moment, and kept in files beside the movement of the
 * phone. It is the way of the figure itself, for the mesh of the room that it
 * went through is not kept.
 *
 * Sidecar: `led-track.ts.md`.
 */

import { wrapAngle } from "../angle-easing";
import type { Led, PlacedFigure } from "./figure-place";
import { firstFrom, PAUSE_S } from "./pose-track";
import type { Doing, PuppetState } from "./puppet-walk";
import type { Room } from "./room-mesh";

/** The figure in one frame. */
interface LedFrame extends Led {
  readonly feet: PlacedFigure["feet"];
  /** Where it looks, as a turn to the left of -z, radians. */
  readonly yaw: number;
}

export interface LedTrack {
  /** Seconds, ascending. */
  readonly times: readonly number[];
  readonly frames: readonly LedFrame[];
}

/** The figure as it is led now, and the room around it. */
export interface LedNow {
  readonly state: PuppetState;
  readonly room: Room;
}

export interface LedRecorder {
  /** One frame, its time on the page's clock; `null`: the figure is nowhere
   *  yet. */
  add(timeMs: number, now: LedNow | null): void;
  /** The way so far, its second 0 at `startedMs` on the page's clock. */
  from(startedMs: number): LedTrack;
}

/** Their places are their numbers in the files: they stay for good. */
const DOING: readonly Doing[] = ["carried", "standing", "ducked", "flying"];
/** On the ground: rounding, not height, metres. */
const TOUCH_M = 1e-3;

/** How high the surface really below the figure is. In a flight the walk says
 *  where it left the ground, which may be another surface by now, and in its
 *  first frame it says none. */
function groundBelow({ state, room }: LedNow): number {
  const [x, y, z] = state.feet;
  const isAsked = state.doing === "flying" || state.groundY === null;
  const under = isAsked ? room.topAt(x, z, y + TOUCH_M) : state.groundY;
  // Over a hole the last ground holds; without any it stands where it is.
  return under ?? state.groundY ?? y;
}

function rowOf(time: number, { feet, yaw, squash, ...on }: LedFrame): number[] {
  return [time, ...feet, yaw, squash, on.groundY, DOING.indexOf(on.doing)];
}

/** Records the way of a figure. Never throws. */
export function recordLed(): LedRecorder {
  const timesMs: number[] = [];
  const frames: LedFrame[] = [];
  return {
    add(t, now) {
      // Also leaves out a time that is not a number.
      if (now === null || !(t > (timesMs.at(-1) ?? -Infinity))) return;
      const { feet, yaw, squash, doing } = now.state;
      const groundY = groundBelow(now);
      const frame: LedFrame = {
        ...{ feet: [...feet], yaw, squash, groundY, doing },
      };
      // One that cannot be read back would end the way there.
      if (!rowOf(0, frame).every((v) => Number.isFinite(Math.fround(v))))
        return;
      timesMs.push(t);
      frames.push(frame);
    },
    from: (startedMs) => ({
      times: timesMs.map((t) => (t - startedMs) / 1000),
      frames: [...frames],
    }),
  };
}

/**
 * The figure at `t` seconds: on a straight line between two frames, turning
 * the short way, what it does and stands on as in the later one. Before the
 * first frame that one, after the last one that; over a pause the frame
 * before it. `null` for a way without a frame.
 */
export function interpolateLed(
  { times, frames }: LedTrack,
  t: number,
): LedFrame | null {
  const next = firstFrom(times, t);
  const a = frames[next - 1];
  const b = frames[next];
  if (a === undefined || b === undefined) return a ?? b ?? null;
  const [from, to] = [times[next - 1]!, times[next]!];
  if (t === to) return b;
  if (to - from > PAUSE_S) return a;
  const k = (t - from) / (to - from);
  const mix = (v: number, w: number): number => v + (w - v) * k;
  return {
    ...b,
    feet: [
      mix(a.feet[0], b.feet[0]),
      mix(a.feet[1], b.feet[1]),
      mix(a.feet[2], b.feet[2]),
    ],
    yaw: a.yaw + wrapAngle(b.yaw - a.yaw) * k,
    squash: mix(a.squash, b.squash),
  };
}

// ---- in files ----

/** Time, feet, direction, squash, ground, what it does. */
const NUMBERS = 8;

/** The frames of `track` from its `first` one on, 8 Float32 each. Of two whose
 *  stored times are the same the first one stays: time must run forwards. */
export function encodeLedTrack(
  { times, frames }: LedTrack,
  first = 0,
): ArrayBuffer {
  const stored = times.map(Math.fround);
  const rows = stored.flatMap((time, i) =>
    i < first || time === stored[i - 1] ? [] : rowOf(time, frames[i]!),
  );
  return new Float32Array(rows).buffer;
}

/** The frame in a row; `null` when it is none. */
function frameIn(row: readonly number[]): LedFrame | null {
  const [, x, y, z, yaw, squash, groundY, does] = row as [
    ...[number, number, number, number],
    ...[number, number, number, number],
  ];
  const doing = DOING[does];
  const isFrame = row.every(Number.isFinite) && squash >= 0 && squash <= 1;
  if (!isFrame || doing === undefined) return null;
  return { feet: [x, y, z], yaw, squash, groundY, doing };
}

/**
 * The longest good beginning of the way in `files`, the parts of one recording
 * in order, and how many of them are wholly in it. It ends before the first
 * frame that is none, cut off, or not later than the one before. Never throws.
 */
export function decodeLedTrack(files: readonly ArrayBuffer[]): {
  readonly track: LedTrack;
  readonly ledChunks: number;
} {
  const times: number[] = [];
  const frames: LedFrame[] = [];
  const track = { times, frames };
  for (const [ledChunks, file] of files.entries()) {
    const whole = Math.floor(file.byteLength / Float32Array.BYTES_PER_ELEMENT);
    const numbers = [...new Float32Array(file, 0, whole)];
    for (let i = 0; i + NUMBERS <= whole; i += NUMBERS) {
      const row = numbers.slice(i, i + NUMBERS);
      const frame = frameIn(row);
      const isLater = row[0]! > (times.at(-1) ?? -Infinity);
      if (frame === null || !isLater) return { track, ledChunks };
      times.push(row[0]!);
      frames.push(frame);
    }
    const isCutOff =
      file.byteLength % (NUMBERS * Float32Array.BYTES_PER_ELEMENT) !== 0;
    if (isCutOff) return { track, ledChunks };
  }
  return { track, ledChunks: files.length };
}
