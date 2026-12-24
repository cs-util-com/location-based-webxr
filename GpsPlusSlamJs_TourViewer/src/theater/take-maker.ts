/**
 * One take from the tap that asks for it to its last slice: the microphone,
 * the count, the recording, and every way it can end. Whatever ends it, the
 * microphone closes and a take that had begun waits for its decision.
 *
 * Sidecar: `take-maker.ts.md`.
 */

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import type { StageFrame } from "./ar-stage";
import { startPoint } from "./figure-place";
import type { FigureSize } from "./head-body-map";
import type { OpenMic } from "./mic-recorder";
import type { OpenScene } from "./open-scene";
import { recordTrack, type TrackRecorder } from "./pose-track";
import { recordTake, type TakeRecording } from "./take-recording";
import { errorFields, type TheaterLog } from "./theater-log";
import type { FlowEvent, TheaterState } from "./theater-session-slice";

/** Time to walk to the mark. */
const COUNT_S = 3;
/** How long a thumb rests to end a take. */
const HOLD_MS = 600;
export const LONGEST_TAKE_S = 180;
/** A take also ends while AR draws nothing. */
const TICK_MS = 250;

interface MakerOptions {
  readonly device: {
    readonly openMic: (processing: boolean) => Promise<OpenMic>;
    /** Where the sound comes out, in a word. */
    readonly outputDevice: () => Promise<string>;
  };
  readonly log: Pick<TheaterLog, "add">;
  /** Whether the browser cleans the voice up. */
  readonly isProcessed: boolean;
  readonly context: () => AudioContext;
  readonly scene: () => Pick<OpenScene, "begin">;
  /** One event of the flow; `false` when it leads nowhere. */
  readonly step: (event: FlowEvent) => boolean;
  readonly session: () => TheaterState["session"];
  readonly sizeOf: (actorId: string) => FigureSize;
  /** The microphone is asked for ... */
  readonly begun: () => void;
  /** ... and has answered, or why there is no take. */
  readonly ended: (reason?: string) => void;
  /** A take or its count was cut off. */
  readonly warned: (reason: string) => void;
}

export interface TakeMaker {
  /** Asks for the microphone and counts, for a take that starts at the
   *  scene's second `headS`. Never rejects. */
  record(headS: number): Promise<void>;
  /** Every frame of AR. */
  frame(frame: StageFrame): void;
  /** A tap during the count. */
  cancel(): void;
  /** A thumb rests ... */
  press(): void;
  /** ... or not any more. */
  release(): void;
  /** Ends a take or its count at once, without waiting for anything. */
  interrupt(reason: string): void;
  /** The same, as AR ends. */
  arEnded(): void;
  /** Seconds until the take begins; below 0 while it waits for the phone to
   *  know its place, `null` when nothing is counted. */
  leftS(): number | null;
  /** How long the take has run, seconds. */
  ranS(): number;
  /** How much of the hold is done, 0 to 1. */
  held(): number;
  /** Resolves when the recorder has given the last slice of the last take. */
  finished(): Promise<void>;
}

const nameOf = (e: unknown): string =>
  e instanceof Error ? e.name : "unknown";

/** Why there is no microphone, for the person. */
export function micWords(e: unknown): string {
  if (nameOf(e) === "NotAllowedError") {
    return "The microphone is not allowed. Allow it for this page in the browser's settings, then try again.";
  }
  return "The microphone did not open. Close other apps that use it, then try again.";
}

/** Why something could not be written. */
export const diskWords = (e: unknown, otherwise: string): string =>
  nameOf(e) === "QuotaExceededError"
    ? "There is no room left on this phone. Free some space, then try again."
    : otherwise;

export function createTakeMaker(o: MakerOptions): TakeMaker {
  const { device, log, step } = o;
  /** Counts the ends: what began before one of them is called off. */
  let ends = 0;
  let isOpening = false;
  let mic: OpenMic | null = null;
  let countEndsMs: number | null = null;
  /** Runs from the end of the count on. */
  let track: TrackRecorder | null = null;
  let live: TakeRecording | null = null;
  let press: { readonly atMs: number; readonly lengthS: number } | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;
  let finished: Promise<void> = Promise.resolve();

  function closeMic(): void {
    if (mic === null) return;
    mic.close();
    mic = null;
    step({ type: "mic closed", lengthS: 0 });
  }

  /** Nothing is counted any more; gives whether something was. */
  function endCount(event: FlowEvent): boolean {
    ends += 1;
    const wasCounting = countEndsMs !== null;
    countEndsMs = track = null;
    if (!wasCounting) return false;
    step(event);
    closeMic();
    return true;
  }

  /** The take ends now, or `lengthS` after it began. */
  function endTake(
    type: "stop" | "timeout" | "interrupt" | "ar ended" | "mic closed",
    lengthS?: number,
  ): void {
    const take = live!;
    ends += 1;
    live = track = press = null;
    clearInterval(timer);
    const length = take.end(lengthS);
    finished = take.finish().then(closeMic);
    step({ type, lengthS: length });
  }

  function lost(isMic: boolean): void {
    const reason = isMic
      ? "The microphone was taken away."
      : "The recorder stopped.";
    if (live !== null) endTake(isMic ? "mic closed" : "interrupt");
    else if (!endCount({ type: "mic closed", lengthS: 0 })) return;
    o.warned(reason);
  }

  async function logMic(opened: OpenMic): Promise<void> {
    const { processing } = opened.health(performance.now());
    const { sampleRate } = o.context();
    const outputDevice = await device.outputDevice().catch(() => null);
    log.add("microphone", { ...processing, outputDevice, sampleRate });
  }

  /** The count is over and the phone is at `pose`. */
  async function begin(timeMs: number, pose: Pose): Promise<void> {
    const before = ends;
    const { actorId, againId, headS } = o.session();
    const { sizeM } = o.sizeOf(actorId!);
    track = recordTrack(timeMs, pose);
    const fail = (e: unknown): void => {
      log.add("error", errorFields("begin a take", e));
      if (before !== ends) return;
      endCount({ type: "back" });
      o.warned(diskWords(e, "The recording did not start. Try again."));
    };
    try {
      const take = await recordTake({
        scene: o.scene(),
        stream: mic!.stream,
        context: o.context(),
        track,
        start: {
          actorId: actorId!,
          startS: headS,
          againId,
          stand: { surfaceY: 0, startPoint: startPoint(pose, sizeM) },
        },
        onLost: (reason) => lost(reason === "microphone ended"),
      });
      const isWanted = before === ends;
      if (isWanted && step({ type: "countdown end", takeId: take.takeId })) {
        countEndsMs = null;
        live = take;
        timer = setInterval(tick, TICK_MS);
        return;
      }
      await take.cancel();
      if (isWanted) fail(new Error("the take was refused"));
    } catch (e) {
      fail(e);
    }
  }

  function tick(): void {
    if (live === null) return;
    if (press !== null && performance.now() - press.atMs >= HOLD_MS) {
      endTake("stop", press.lengthS);
    } else if (live.elapsedS() >= LONGEST_TAKE_S) {
      endTake("timeout", LONGEST_TAKE_S);
    }
  }

  const leftS = (): number | null =>
    countEndsMs === null ? null : (countEndsMs - performance.now()) / 1000;

  return {
    async record(headS) {
      if (isOpening) return;
      const before = ends;
      isOpening = true;
      o.begun();
      try {
        await finished;
        const opened = await device.openMic(o.isProcessed);
        if (before !== ends) return opened.close();
        mic = opened;
        for (const voice of opened.stream.getAudioTracks()) {
          voice.addEventListener("ended", () => {
            if (mic === opened) lost(true);
          });
        }
        void logMic(opened);
        step({ type: "mic opened" });
        isOpening = false;
        o.ended();
        if (!step({ type: "record", headS })) return closeMic();
        countEndsMs = performance.now() + COUNT_S * 1000;
      } catch (e) {
        log.add("permission", { name: "microphone", answer: nameOf(e) });
        if (before !== ends) return;
        isOpening = false;
        o.ended(micWords(e));
      }
    },
    frame({ timeMs, pose }) {
      track?.add(timeMs, pose);
      const left = leftS();
      const isDue = left !== null && left <= 0;
      if (track === null && pose !== null && isDue) void begin(timeMs, pose);
      tick();
    },
    cancel: () => void endCount({ type: "back" }),
    press() {
      if (live === null) return;
      press ??= { atMs: performance.now(), lengthS: live.elapsedS() };
    },
    release: () => void (press = null),
    interrupt(reason) {
      if (live !== null) endTake("interrupt");
      else if (!endCount({ type: "interrupt", lengthS: 0 })) {
        if (isOpening) o.ended(reason);
        isOpening = false;
        return;
      }
      o.warned(reason);
    },
    arEnded() {
      if (live !== null) return endTake("ar ended");
      ends += 1;
      isOpening = false;
      countEndsMs = track = null;
      step({ type: "ar ended", lengthS: 0 });
      closeMic();
    },
    leftS,
    ranS: () => live?.elapsedS() ?? 0,
    held: () =>
      press === null
        ? 0
        : Math.min(1, (performance.now() - press.atMs) / HOLD_MS),
    finished: () => finished,
  };
}
