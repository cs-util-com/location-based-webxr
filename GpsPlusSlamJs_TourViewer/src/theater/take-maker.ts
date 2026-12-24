/**
 * One take from the tap that asks for it to its last slice: the microphone,
 * the count, the recording, and every way it can end. Whatever ends it, the
 * microphone closes and a take that had begun waits for its decision.
 *
 * Sidecar: `take-maker.ts.md`.
 */

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import type { StageFrame } from "./ar-stage";
import { isCarried, startPoint } from "./figure-place";
import type { FigureSize } from "./head-body-map";
import type { OpenMic } from "./mic-recorder";
import type { OpenScene } from "./open-scene";
import { recordTrack, type TrackRecorder } from "./pose-track";
import { recordTake, type Reached, type TakeRecording } from "./take-recording";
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
  /** The height of the surface below a small figure whose take would begin
   *  now; `null`: none is seen. */
  readonly surfaceY: () => number | null;
  /** The small figure of this take stands on the floor for want of one. */
  readonly floored: (takeId: string) => void;
  /** Resolves when those who play along can be played. Never rejects. */
  readonly ready: () => Promise<void>;
  /** Lets them play from the scene's second `headS`, and gives the seconds
   *  until that is heard; 0 when nobody plays along. */
  readonly cue: (headS: number) => number;
  /** The second of the scene that is heard now; `null` when nobody plays. */
  readonly heardS: () => number | null;
  /** The microphone is asked for ... */
  readonly begun: () => void;
  /** ... and has answered, or why there is no take. */
  readonly ended: (reason?: string) => void;
  /** A take or its count was cut off. */
  readonly cutOff: (reason: string) => void;
  /** The microphone gave silence for at least part of this take. */
  readonly muted: (takeId: string) => void;
}

export interface TakeMaker {
  /** Asks for the microphone and counts, for a take that starts at the
   *  scene's second `headS`. Never rejects. */
  record(headS: number): Promise<void>;
  /** Every frame of AR. */
  frame(frame: StageFrame): void;
  /** A tap during the count. Does nothing to a take. */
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

const sleep = (seconds: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, seconds * 1000));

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
  let liveSinceMs = 0;
  let press: { readonly atMs: number; readonly reached: Reached } | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;
  let finished: Promise<void> = Promise.resolve();

  function closeMic(): void {
    if (mic === null) return;
    mic.close();
    mic = null;
    step({ type: "mic closed", lengthS: 0 });
  }

  /** Ends the count; gives whether there was one. The track of a take that
   *  runs is not its own. */
  function endCount(event: FlowEvent): boolean {
    if (countEndsMs === null) return false;
    ends += 1;
    countEndsMs = track = null;
    step(event);
    closeMic();
    return true;
  }

  /** A call mutes the microphone and ends nothing: said, or nobody would
   *  know before they listen. */
  function tellMutes(takeId: string): void {
    if (mic === null) return;
    const { timesMuted, mutedAtEnd } = mic.health(liveSinceMs);
    log.add("take mutes", { takeId, timesMuted, mutedAtEnd });
    if (timesMuted > 0 || mutedAtEnd) o.muted(takeId);
  }

  /** The take ends now, or where it was `at`. */
  function endTake(
    type: "stop" | "timeout" | "interrupt" | "ar ended" | "mic closed",
    at?: Reached,
  ): void {
    const take = live!;
    ends += 1;
    live = track = press = null;
    clearInterval(timer);
    const lengthS = take.end(at);
    finished = take.finish().then(closeMic);
    step({ type, lengthS });
    tellMutes(take.takeId);
  }

  function lost(isMic: boolean): void {
    const reason = isMic
      ? "The microphone was taken away."
      : "The recorder stopped.";
    if (live !== null) endTake(isMic ? "mic closed" : "interrupt");
    // Nothing runs: it was the microphone of the last take.
    else if (!endCount({ type: "mic closed", lengthS: 0 })) return;
    o.cutOff(reason);
  }

  function tellSurface(
    takeId: string,
    isSmall: boolean,
    isFound: boolean,
  ): void {
    if (!isSmall) return;
    log.add("surface", { takeId, isFound });
    if (!isFound) o.floored(takeId);
  }

  /** The take says the second it was meant for. This says how far beside it
   *  the recorder really began. */
  function logStart(takeId: string, startS: number): void {
    const heardS = o.heardS();
    const { outputLatency: outputLatencyS } = o.context();
    log.add("recorder started", {
      takeId,
      offsetS: heardS === null ? null : heardS - startS,
      outputLatencyS,
    });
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
    const isSmall = isCarried(sizeM);
    const surfaceY = isSmall ? o.surfaceY() : 0;
    const fail = (e: unknown): void => {
      log.add("error", errorFields("begin a take", e));
      if (before !== ends) return;
      endCount({ type: "back" });
      o.cutOff(diskWords(e, "The recording did not start. Try again."));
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
          stand: {
            surfaceY: surfaceY ?? 0,
            startPoint: startPoint(pose, sizeM),
          },
        },
        async cue() {
          const waitS = before === ends ? o.cue(headS) : 0;
          if (waitS > 0) await sleep(waitS);
        },
        onLost: (reason) => lost(reason === "microphone ended"),
      });
      const isWanted = before === ends;
      if (isWanted) logStart(take.takeId, headS);
      if (isWanted && step({ type: "countdown end", takeId: take.takeId })) {
        countEndsMs = null;
        live = take;
        liveSinceMs = performance.now();
        timer = setInterval(tick, TICK_MS);
        tellSurface(take.takeId, isSmall, surfaceY !== null);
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
      endTake("stop", press.reached);
      return;
    }
    const overS = live.elapsedS() - LONGEST_TAKE_S;
    if (overS < 0) return;
    const { trackS } = live.reached();
    // The frame that finds it may come late: both go back by as much.
    endTake("timeout", {
      lengthS: LONGEST_TAKE_S,
      trackS: trackS === null ? null : trackS - overS,
    });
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
        await o.ready();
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
      press ??= { atMs: performance.now(), reached: live.reached() };
    },
    release: () => void (press = null),
    interrupt(reason) {
      if (live !== null) endTake("interrupt");
      else if (!endCount({ type: "interrupt", lengthS: 0 })) {
        // A microphone that opens later is not wanted any more.
        ends += 1;
        if (isOpening) o.ended(reason);
        isOpening = false;
        return;
      }
      o.cutOff(reason);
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
