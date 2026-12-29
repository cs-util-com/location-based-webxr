/**
 * One take, its files made ahead of it. While it is acted the recorder's
 * voice and the phone's movement go into the scene's files as they come, and
 * it ends the moment it is told to, whatever the recorder still has to give.
 *
 * Sidecar: `take-recording.ts.md`.
 */

import { recordableFormats, startRecording } from "./mic-recorder";
import type { FigureStand } from "./figure-place";
import type { LedRecorder } from "./led-track";
import type { OpenScene } from "./open-scene";
import type { TrackRecorder } from "./pose-track";
import type { Clocks, TakeStart } from "./take-files";

/** What a crash may cost at most. */
const SLICE_MS = 1000;
/** A recorder that has not given its last slice by then never will. */
const LAST_SLICE_MS = 2000;
/** Until the take begins nobody knows where its figure stands. A take is
 *  only offered with a voice, and that is written behind the real one. */
const NOWHERE_YET: FigureStand = { surfaceY: 0, startPoint: [0, 0] };

interface TakeOptions {
  readonly scene: Pick<OpenScene, "begin">;
  readonly stream: MediaStream;
  readonly context: AudioContext;
  readonly start: Pick<
    TakeStart,
    "actorId" | "startS" | "againId" | "continuesId" | "leftAtS"
  >;
  /** The voice ends unasked: called once, with the reason in a few words. */
  readonly onLost: (reason: string) => void;
}

/** How far a take had come at one moment, seconds after it began. */
export interface Reached {
  /** By the clock. */
  readonly recordedS: number;
  /** By the movement: the last frame until then, `null` before the first. */
  readonly trackS: number | null;
}

/** What is known only as a take begins. */
interface TakeBegin extends Pick<TakeStart, "joint"> {
  /** The phone's movement, begun already; the caller adds each frame. */
  readonly track: TrackRecorder;
  /** The same of the way of its figure, for one that is led. */
  readonly led?: LedRecorder | undefined;
  readonly stand: FigureStand;
}

/** A take whose files are there and that nobody acts yet. */
export interface ReadyTake {
  readonly takeId: string;
  /** Starts the recorder, at once. Throws when the browser cannot record;
   *  the take can still be cancelled then. */
  begin(now: TakeBegin): TakeRecording;
  /** Nobody acts it after all; stops the recorder. Rejects once it has a
   *  voice. */
  cancel(): Promise<void>;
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
}

const known = (v: number): number | null => (Number.isFinite(v) ? v : null);

/** Resolves when the first file is on the disk. Rejects, and leaves no take
 *  behind, when the disk takes none. */
export async function prepareTake({
  scene,
  stream,
  context,
  start,
  onLost,
}: TakeOptions): Promise<ReadyTake> {
  const clocks = (): Clocks => ({
    voiceS: context.currentTime,
    poseMs: performance.now(),
  });
  const live = await scene.begin({
    ...start,
    stand: NOWHERE_YET,
    mimeType: recordableFormats()[0] ?? "",
    sliceS: SLICE_MS / 1000,
    clocks: clocks(),
    baseLatencyS: known(context.baseLatency),
    outputLatencyS: known(context.outputLatency),
  });

  let recording: ReturnType<typeof startRecording> | null = null;
  let stopping: Promise<void> | null = null;
  const stop = (): Promise<void> => {
    stopping ??= Promise.race([
      Promise.resolve(recording?.stop()).then(() => undefined),
      new Promise<void>((resolve) => setTimeout(resolve, LAST_SLICE_MS)),
    ]);
    return stopping;
  };

  function begin({ track, led, ...placed }: TakeBegin): TakeRecording {
    const startedMs = performance.now();
    const startedS = context.currentTime;
    const movement = () => track.from(startedMs);
    const way = () => led?.from(startedMs);
    recording = startRecording(stream, SLICE_MS, {
      onSlice: (voice) => live.add(voice, movement(), way()),
      onLost,
    });
    live.acted({
      ...placed,
      ...(led && { isLed: true }),
      clocks: clocks(),
    });

    // One of the clocks may stand still: the sound's while the phone rings.
    const elapsedS = (): number =>
      Math.max(
        context.currentTime - startedS,
        (performance.now() - startedMs) / 1000,
      );
    const reached = (): Reached => ({
      recordedS: elapsedS(),
      trackS: movement().times.at(-1) ?? null,
    });
    const end = ({ recordedS, trackS } = reached()): number => {
      const length = live.end(recordedS, clocks(), movement(), trackS, way());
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
    };
  }

  return {
    takeId: live.takeId,
    begin,
    async cancel() {
      if (recording !== null) void stop();
      await live.cancel();
    },
  };
}
