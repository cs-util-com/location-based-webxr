/**
 * One take while it is acted: the recorder's voice and the phone's movement
 * go into the scene's files as they come, and the take ends the moment it is
 * told to, whatever the recorder still has to give.
 *
 * Sidecar: `take-recording.ts.md`.
 */

import { recordableFormats, startRecording } from "./mic-recorder";
import type { OpenScene } from "./open-scene";
import type { TrackRecorder } from "./pose-track";
import type { Clocks, TakeStart } from "./take-files";

/** What a crash may cost at most. */
const SLICE_MS = 1000;
/** A recorder that has not given its last slice by then never will. */
const LAST_SLICE_MS = 2000;

interface TakeOptions {
  readonly scene: Pick<OpenScene, "begin">;
  readonly stream: MediaStream;
  readonly context: AudioContext;
  /** The phone's movement, begun already; the caller adds each frame. */
  readonly track: TrackRecorder;
  readonly start: Pick<TakeStart, "actorId" | "startS" | "againId" | "stand">;
  /** Asked for when the files are ready: the recorder starts when it
   *  resolves. Does not reject. */
  readonly cue: () => Promise<void>;
  /** The voice ends unasked: called once, with the reason in a few words. */
  readonly onLost: (reason: string) => void;
}

/** How far a take had come at one moment, seconds after it began. */
export interface Reached {
  /** By the clock. */
  readonly lengthS: number;
  /** By the movement: the last frame until then, `null` before the first. */
  readonly trackS: number | null;
}

export interface TakeRecording {
  readonly takeId: string;
  /** How long it has run, seconds. */
  elapsedS(): number;
  /** The take so far. */
  reached(): Reached;
  /** Ends the take now, or where it was `at` a moment ago, and gives its
   *  length. Neither waits nor throws. Asked again it changes nothing. */
  end(at?: Reached): number;
  /** Resolves when the recorder has given its last slice, or never will.
   *  Ends the take if nobody has. */
  finish(): Promise<void>;
  /** Nobody acts it after all. Rejects once it has a voice. */
  cancel(): Promise<void>;
}

const known = (v: number): number | null => (Number.isFinite(v) ? v : null);

/** Resolves when the recorder runs. Rejects, and leaves no take behind, when
 *  the disk takes no file or the browser cannot record. */
export async function recordTake({
  scene,
  stream,
  context,
  track,
  start,
  cue,
  onLost,
}: TakeOptions): Promise<TakeRecording> {
  const clocks = (): Clocks => ({
    voiceS: context.currentTime,
    poseMs: performance.now(),
  });
  const live = await scene.begin({
    ...start,
    mimeType: recordableFormats()[0] ?? "",
    sliceS: SLICE_MS / 1000,
    clocks: clocks(),
    baseLatencyS: known(context.baseLatency),
    outputLatencyS: known(context.outputLatency),
  });

  await cue();
  const startedMs = performance.now();
  const startedS = context.currentTime;
  const movement = () => track.from(startedMs);
  let recording;
  try {
    recording = startRecording(stream, SLICE_MS, {
      onSlice: (voice) => live.add(voice, movement()),
      onLost,
    });
  } catch (e) {
    await live.cancel();
    throw e;
  }

  // One of the clocks may stand still: the sound's while the phone rings.
  const elapsedS = (): number =>
    Math.max(
      context.currentTime - startedS,
      (performance.now() - startedMs) / 1000,
    );
  let stopping: Promise<void> | null = null;
  const stop = (): Promise<void> => {
    stopping ??= Promise.race([
      recording.stop().then(() => undefined),
      new Promise<void>((resolve) => setTimeout(resolve, LAST_SLICE_MS)),
    ]);
    return stopping;
  };
  const reached = (): Reached => ({
    lengthS: elapsedS(),
    trackS: movement().times.at(-1) ?? null,
  });
  const end = ({ lengthS, trackS } = reached()): number => {
    const length = live.end(lengthS, clocks(), movement(), trackS);
    void stop();
    return length;
  };
  return {
    takeId: live.takeId,
    elapsedS,
    reached,
    end,
    finish() {
      if (stopping === null) end();
      return stop();
    },
    async cancel() {
      void stop();
      await live.cancel();
    },
  };
}
