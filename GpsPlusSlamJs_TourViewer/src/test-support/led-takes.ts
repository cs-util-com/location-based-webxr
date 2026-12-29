/**
 * Test-only: recordings of a small figure that is led by made-up hands through
 * a made room: it walks to a chair, ducks, jumps onto it, walks off, ducks
 * again and jumps where there is nothing to land on. Written through the files
 * of a real scene.
 */
import { Euler, Quaternion } from "three";
import { boxesOf } from "../theater/made-room";
import { DEFAULT_SETTINGS } from "../theater/lead-settings";
import {
  ledFrameOf,
  recordLed,
  type LedRecorder,
  type LedTrack,
} from "../theater/led-track";
import type { PoseTrack } from "../theater/pose-track";
import { createPuppetWalk, type PuppetState } from "../theater/puppet-walk";
import { createRoomMesh, type Point } from "../theater/room-mesh";
import type { HeldScene } from "../theater/scene-store";
import type { TakeStart } from "../theater/take-files";
import { wayThrough } from "./puppet-hands";
import { sliceOf, startOf } from "./theater-bed";

export const SQUIRREL = { sizeM: 0.3, headM: 0.24 };

/** How high the floor and the seat of the chair above it are, metres. */
export interface MadeHeights {
  readonly floorY: number;
  readonly seatM: number;
}
export const HEIGHTS: readonly MadeHeights[] = [
  { floorY: 0, seatM: 0.3 },
  { floorY: 0, seatM: 0.45 },
  { floorY: 0, seatM: 0.7 },
  { floorY: -0.15, seatM: 0.45 },
];

/** The seconds of the frames of a phone. */
export type Frames = 30 | 60 | "uneven";
export const FRAMES: readonly Frames[] = [30, 60, "uneven"];
function framesOf(frames: Frames, lastsS: number): number[] {
  if (frames !== "uneven") {
    return Array.from({ length: lastsS * frames + 1 }, (_, i) => i / frames);
  }
  const all = [0];
  // Between 11 and 60 ms, by a rule that repeats only after a long time.
  while (all.at(-1)! < lastsS - 0.06) {
    all.push(all.at(-1)! + 0.011 + 0.049 * ((all.length * 0.618034) % 1));
  }
  return all;
}

const [FREE, BEFORE, OVER] = [
  [0, 0.8],
  [0.47, 0.1],
  [0.47, -0.37],
] as const;
/** How long the whole of it lasts, seconds. */
export const LED_S = 8;

export interface LedRecording {
  readonly times: readonly number[];
  readonly states: readonly PuppetState[];
  readonly led: LedTrack;
  readonly track: PoseTrack;
}

export function ledRecording(
  frames: Frames = 60,
  { floorY, seatM }: MadeHeights = HEIGHTS[1]!,
): LedRecording {
  const at = ([x, z]: readonly [number, number], y: number): Point => {
    return [x, floorY + y, z];
  };
  const room = createRoomMesh(
    boxesOf([
      { from: [-2, floorY - 0.1, -2], to: [2, floorY, 2] },
      { from: [0.25, floorY, -0.6], to: [0.7, floorY + seatM, -0.15] },
    ]),
  );
  const handAt = wayThrough([
    [0, at(FREE, 0.2)],
    [1.5, at(BEFORE, 0.1)],
    [2, at(BEFORE, -0.12)],
    [2.3, at(BEFORE, -0.12)],
    [2.7, at(OVER, seatM + 0.25)],
    [4, at(OVER, seatM + 0.1)],
    [5, at(FREE, 0.2)],
    [5.5, at(FREE, -0.12)],
    [6, at(FREE, -0.12)],
    [6.3, at(FREE, 0.4)],
    [LED_S, at(FREE, 0.4)],
  ]);
  const walk = createPuppetWalk();
  const times = framesOf(frames, LED_S);
  const recorder = recordLed();
  const states = times.map((t) => {
    const state = walk.step(handAt(t), t, room, DEFAULT_SETTINGS)!;
    recorder.add(t * 1000, ledFrameOf(state, room));
    return state;
  });
  const poses = times.map((t) => {
    const [x, y, z] = handAt(t).at;
    // Neither is the direction of the hand that leads.
    const turn = new Quaternion().setFromEuler(
      new Euler(0.2 * Math.sin(t), 0.4, 0, "YXZ"),
    );
    return {
      position: [x, y + 0.3, z + 0.5] as [number, number, number],
      rotation: turn.toArray(),
    };
  });
  return { times, states, led: recorder.from(0), track: { times, poses } };
}

/** What of a way or a track is there after `untilS`. */
export function upTo<T extends PoseTrack | LedTrack>(
  all: T,
  untilS: number,
): T {
  const n = all.times.filter((t) => t <= untilS).length;
  return Object.fromEntries(
    Object.entries(all).map(([key, list]: [string, readonly unknown[]]) => [
      key,
      list.slice(0, n),
    ]),
  ) as unknown as T;
}

/** The start of a take in which the squirrel is led. */
export const ledStart = (over: Partial<TakeStart> = {}): TakeStart =>
  startOf({
    actorId: "squirrel",
    stand: { surfaceY: 0, startPoint: [0, 0.8] },
    isLed: true,
    ...over,
  });

/** Records it into `scene` in slices of a second; gives the take. */
export async function recordLedTake(
  scene: HeldScene,
  { led, track }: Pick<LedRecording, "led" | "track">,
  over: Partial<TakeStart> = {},
  lastsS = LED_S,
) {
  const start = ledStart(over);
  const live = await scene.begin(start);
  for (let n = 0; n < lastsS; n++) {
    live.add(sliceOf(n), upTo(track, n + 1), upTo(led, n + 1));
  }
  const none = { voiceS: null, poseMs: null };
  const lengthS = live.end(lastsS, none, track, undefined, led);
  const { actorId, startS, againId } = start;
  const { takeId } = live;
  return { takeId, actorId, startS, lengthS, againId, isLed: true as const };
}

/** A recorder of nothing but `states`, one a second. */
export function ledBy(states: readonly PuppetState[]): LedRecorder {
  const recorder = recordLed();
  const room = createRoomMesh({ positions: [], indices: [] });
  states.forEach((state, i) => recorder.add(i * 1000, ledFrameOf(state, room)));
  return recorder;
}
