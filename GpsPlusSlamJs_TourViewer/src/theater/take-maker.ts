/**
 * One take from the tap that asks for it to its last slice: the microphone,
 * the count, the recording, and every way it can end. Whatever ends it, the
 * microphone closes and a take that had begun waits for its decision.
 *
 * Sidecar: `take-maker.ts.md`.
 */

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import type { StageFrame } from "./ar-stage";
import type { Joint } from "../theater-document";
import type { FigureLead, LeadFacts } from "./figure-lead";
import { isCarried, startPoint, type FigureStand } from "./figure-place";
import type { FigureSize } from "./head-body-map";
import { recordLed, type LedFrame, type LedRecorder } from "./led-track";
import type { OpenMic } from "./mic-recorder";
import type { OpenScene } from "./open-scene";
import { recordTrack, type TrackRecorder } from "./pose-track";
import {
  prepareTake,
  type Reached,
  type ReadyTake,
  type TakeRecording,
} from "./take-recording";
import type { TakeStart } from "./take-files";
import { errorFields, type TheaterLog } from "./theater-log";
import { ownKept, roleOf } from "./script-turns";
import type {
  FlowEvent,
  RunAction,
  TheaterState,
} from "./theater-session-slice";
import { createVoiceMeter, type VoiceMeter } from "./voice-meter";
import type { VoiceSpan } from "./voice-span";

/** Time to walk to the mark. */
const COUNT_S = 3;
/** So far behind the second it is meant for a take may begin: two frames of a
 *  phone that draws 15 a second. Later it counts again. */
const LATE_S = 0.15;
/** The page's clock is so far ahead of the sound's only when that one stands
 *  still, as in a call. */
const STILL_S = 0.5;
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
  /** The take that one at the scene's second `headS` goes on from, and the
   *  second of its recording at which it leaves it. */
  readonly goesOnFrom: (
    headS: number,
  ) => Required<Pick<TakeStart, "continuesId" | "leftAtS">> | null;
  /** How a take that begins now with the phone at `pose` is joined to that
   *  one; `null` when it goes on from nothing, or that cannot be seen. `led`:
   *  its figure, when it is led. */
  readonly jointAt: (
    pose: Pose,
    stand: FigureStand,
    led: LedFrame | null,
  ) => Joint | null;
  /** Leads the figure of a small one like a puppet, from each count on.
   *  Without this, and from where it fails on, a small figure is carried. */
  readonly lead?: FigureLead;
  /** The height of the surface below a small figure that is carried and whose
   *  take would begin now; `null`: none is seen. */
  readonly surfaceY: () => number | null;
  /** The small figure of this take stands on the floor for want of one. */
  readonly floored: (takeId: string) => void;
  /** Resolves when those who play along can be played. Never rejects. */
  readonly ready: () => Promise<void>;
  /** Lets them play from `leadS` before the scene's second `headS`, and gives
   *  the seconds until `headS` is heard; `null` when nobody plays along. */
  readonly runUp: (headS: number, leadS: number) => number | null;
  /** The second of the scene that is heard now, below 0 before its start;
   *  `null` when nobody plays. */
  readonly heardS: () => number | null;
  /** Silences them, back at the second the take is meant for. */
  readonly hush: () => void;
  /** The microphone is asked for ... */
  readonly begun: () => void;
  /** ... and has answered, or why there is no take. */
  readonly ended: (reason?: string) => void;
  /** A take or its count was cut off. */
  readonly cutOff: (reason: string) => void;
  /** The microphone gave silence for at least part of this take. */
  readonly muted: (takeId: string) => void;
  /** What happens in the text of a take that is acted with it. */
  readonly inText?: (action: RunAction) => void;
}

/** What a tap does to the text. */
export type TextTap = "said" | "again" | "cut" | { readonly backTo: number };

export interface TakeMaker {
  /** Asks for the microphone and counts, for a take that starts at the
   *  scene's second `headS`. Never rejects. */
  record(headS: number): Promise<void>;
  /** Every frame of AR. */
  frame(frame: Omit<StageFrame, "aimed">): void;
  /** A tap during the count. Does nothing to a take. */
  cancel(): void;
  /** A thumb rests ... */
  press(): void;
  /** ... or not any more. */
  release(): void;
  /** A tap in the text of a take that is acted with it. */
  tap(tap: TextTap): void;
  /** Ends a take that is acted with the text. */
  stop(): void;
  /** Whether the microphone hears a voice; only while the text is acted. */
  hears(): boolean;
  /** Ends a take or its count at once, without waiting for anything. */
  interrupt(reason: string): void;
  /** The same, as AR ends. */
  arEnded(): void;
  /** Seconds until the take begins; below 0 while it waits for the phone to
   *  know its place, `null` when nothing is counted. */
  leftS(): number | null;
  /** Whether the figure that is counted down or recorded is led. */
  leads(): boolean;
  /** That figure in the last frame; `null` when it is not led, and before the
   *  phone knew its place. */
  led(): LedFrame | null;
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

/** A take that is counted down. */
interface Count {
  readonly take: ReadyTake;
  /** When its second 0 is meant to be, on the page's clock. */
  readonly endsMs: number;
  /** Somebody plays along, and the sound's clock says when it begins. */
  readonly isAlong: boolean;
  /** The moment has passed and the phone was lost: it counts again once the
   *  phone knows its place. */
  readonly isMissed: boolean;
}

export function createTakeMaker(o: MakerOptions): TakeMaker {
  const { device, log, step } = o;
  /** Counts the ends: what began before one of them is called off. */
  let ends = 0;
  let isOpening = false;
  /** While the files of the next take are made. */
  let isPreparing = false;
  let mic: OpenMic | null = null;
  let count: Count | null = null;
  /** Runs from the end of the count on. */
  let track: TrackRecorder | null = null;
  /** Of the take that runs, when its figure is led. */
  let led: LedRecorder | null = null;
  /** What was known of the room as that take began. */
  let ledSince: LeadFacts | null = null;
  /** The figure of this take cannot be led any more. */
  let isLeadLost = false;
  let ledNow: LedFrame | null = null;
  let live: TakeRecording | null = null;
  /** Only while the text is acted. */
  let meter: VoiceMeter | null = null;
  let liveSinceMs = 0;
  let press: { readonly atMs: number; readonly reached: Reached } | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;
  let finished: Promise<void> = Promise.resolve();

  function closeMic(): void {
    if (mic === null) return;
    mic.close();
    mic = null;
    step({ type: "mic closed", recordedS: 0 });
  }

  /** Ends the count; gives whether there was one. The track of a take that
   *  runs is not its own. */
  function endCount(event: FlowEvent): boolean {
    if (count === null) return false;
    ends += 1;
    letGo(count.take);
    count = track = led = null;
    step(event);
    closeMic();
    return true;
  }

  /** Nobody acts it. */
  const letGo = (take: ReadyTake): void =>
    void take
      .cancel()
      .catch((e: unknown) => log.add("error", errorFields("cancel a take", e)));

  /** Calls off a take before its count; gives whether one was asked for. */
  function callOff(reason?: string): boolean {
    // A microphone that opens later is not wanted any more.
    ends += 1;
    if (!isOpening) return false;
    isOpening = false;
    if (isPreparing) closeMic();
    isPreparing = false;
    if (reason !== undefined) o.ended(reason);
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

  /** `times`: when the phone gave a pose, in seconds of the page's clock. */
  function tellLead(takeId: string, times: readonly number[]): void {
    if (o.lead === undefined || ledSince === null) return;
    const { meshAgeS, surfaceS, surfaceFrom } = o.lead.facts();
    log.add("take led", {
      takeId,
      framesPerS: (times.length - 1) / (times.at(-1)! - times[0]!),
      standsOn: ledSince.standsOn,
      meshAgeAtStartS: ledSince.meshAgeS,
      meshAgeAtEndS: meshAgeS,
      ...{ surfaceS, surfaceFrom },
    });
  }

  /** The take ends now, or where it was `at`. */
  function endTake(
    type: "stop" | "timeout" | "interrupt" | "ar ended" | "mic closed",
    at?: Reached,
  ): void {
    const take = live!;
    const times = track?.from(0).times ?? [];
    ends += 1;
    live = track = led = press = null;
    clearInterval(timer);
    meter?.read(take.elapsedS());
    const recordedS = take.end(at);
    finished = take.finish().then(closeMic);
    const text = type === "timeout" ? {} : { voice: voiceAtHand(recordedS) };
    meter?.close();
    meter = null;
    step({ type, recordedS, ...(o.session().script && text) });
    tellLead(take.takeId, times);
    tellMutes(take.takeId);
  }

  /** Where the voice lies in the own line at hand, that is over at `now`;
   *  `null` when nothing was heard, and in the line of another one. */
  function voiceAtHand(now: number): VoiceSpan | null {
    const { script } = o.session();
    if (!script || script.beganS === null) return null;
    const { at, beganS, cutS } = script;
    if (roleOf(script, at) !== "own") return null;
    // Nobody can tell: all of it may be the voice.
    if (meter === null) return { fromS: beganS, toS: now };
    const isAfterVoice =
      cutS !== null || (at > 0 && roleOf(script, at - 1) === "voiced");
    return meter.voiceIn({ beganS, tapS: now, isAfterVoice });
  }

  function lookAtText(): void {
    const { script } = o.session();
    if (live === null || script === undefined) return;
    o.inText?.({ type: "tick", now: live.elapsedS() });
    if (o.session().script?.phase === "done") endTake("stop");
  }

  function tapText(tap: TextTap): void {
    if (live === null || o.session().script === undefined) return;
    const now = live.elapsedS();
    meter?.read(now);
    // The clock may be past the line that is still shown.
    o.inText?.({ type: "tick", now });
    const voice = voiceAtHand(now);
    if (typeof tap === "object") {
      o.inText?.({ type: "back", index: tap.backTo, now, voice });
    } else if (tap === "again") {
      o.inText?.({ type: tap, now, hasSpoken: voice !== null });
    } else if (tap === "said") o.inText?.({ type: tap, now, voice });
    else o.inText?.({ type: tap, now });
    lookAtText();
  }

  function lost(isMic: boolean): void {
    const reason = isMic
      ? "The microphone was taken away."
      : "The recorder stopped.";
    if (isPreparing) return void callOff(reason);
    if (live !== null) endTake(isMic ? "mic closed" : "interrupt");
    // Nothing runs: it was the microphone of the last take.
    else if (!endCount({ type: "mic closed", recordedS: 0 })) return;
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

  /** The files of a take that starts at `headS`. */
  function prepare(headS: number): Promise<ReadyTake> {
    const { actorId, againId } = o.session();
    const from = o.goesOnFrom(headS);
    return prepareTake({
      scene: o.scene(),
      stream: mic!.stream,
      context: o.context(),
      start: {
        actorId: actorId!,
        startS: Math.max(0, headS),
        againId,
        ...from,
      },
      onLost: (reason) => lost(reason === "microphone ended"),
    });
  }

  /** Counts from three, while the others play up to the take's start. */
  function startCount(take: ReadyTake): void {
    isLeadLost = false;
    ledNow = null;
    o.lead?.anew();
    const waitS = o.runUp(o.session().headS, COUNT_S);
    const endsMs = performance.now() + (waitS ?? COUNT_S) * 1000;
    count = { take, endsMs, isAlong: waitS !== null, isMissed: false };
  }

  const leads = (): boolean =>
    o.lead !== undefined &&
    !isLeadLost &&
    (count !== null || led !== null) &&
    isCarried(o.sizeOf(o.session().actorId ?? "").sizeM);

  /** The figure as it is led in this frame; `null` when it is not. Nothing
   *  that goes wrong in here may end the take. */
  function leadOn(timeMs: number, pose: Pose | null): LedFrame | null {
    if (!leads()) return null;
    try {
      return o.lead!.step(timeMs, pose);
    } catch (e) {
      isLeadLost = true;
      log.add("error", errorFields("lead a figure", e));
      return null;
    }
  }

  /** Looks at the count in a frame with the phone at `pose`. The take begins
   *  at the second it is meant for, or it is counted again: its voice is
   *  never stored beside that second. */
  function countOn(
    timeMs: number,
    pose: Pose | null,
    now: LedFrame | null,
  ): void {
    if (count === null) return;
    const { take, endsMs, isAlong, isMissed } = count;
    const overS = (performance.now() - endsMs) / 1000;
    if (isMissed) {
      if (pose !== null) startCount(take);
      return;
    }
    if (!isAlong) {
      if (overS >= 0 && pose !== null) begin(take, timeMs, pose, now);
      return;
    }
    const heardS = o.heardS();
    const offsetS = heardS === null ? null : heardS - o.session().headS;
    if (overS > STILL_S || (offsetS ?? 0) > LATE_S) {
      log.add("counted again", { isLost: pose === null, offsetS });
      o.hush();
      if (pose === null) count = { ...count, isMissed: true };
      else startCount(take);
    } else if (offsetS !== null && offsetS >= 0 && pose !== null) {
      begin(take, timeMs, pose, now);
    }
  }

  /** Where a figure that is led stands as its take begins ... */
  const ledStand = ({ feet: [x, , z], groundY }: LedFrame) => ({
    stand: { surfaceY: groundY, startPoint: [x, z] } as const,
    isFound: ledSince!.standsOn !== "floor",
  });
  /** ... and any other one, with the phone at `pose`. */
  function standOf(pose: Pose, sizeM: number) {
    const surfaceY = isCarried(sizeM) ? o.surfaceY() : 0;
    const point = startPoint(pose, sizeM);
    const stand: FigureStand = { surfaceY: surfaceY ?? 0, startPoint: point };
    return { stand, isFound: surfaceY !== null };
  }

  /** The count is over and the phone is at `pose`. */
  function begin(
    ready: ReadyTake,
    timeMs: number,
    pose: Pose,
    now: LedFrame | null,
  ): void {
    const { actorId, headS } = o.session();
    const { sizeM } = o.sizeOf(actorId!);
    track = recordTrack(timeMs, pose);
    const way = recordLed();
    way.add(timeMs, now);
    // What cannot be recorded is carried.
    const first = way.from(timeMs).frames[0] ?? null;
    led = first && way;
    ledSince = first && o.lead!.facts();
    const { stand, isFound } = first ? ledStand(first) : standOf(pose, sizeM);
    try {
      const joint = o.jointAt(pose, stand, first);
      const joined = joint === null ? {} : { joint };
      const isLed = led === null ? {} : ({ isLed: true } as const);
      const take = ready.begin({
        ...{ track, stand, ...joined },
        ...(led && { led }),
      });
      const { takeId } = take;
      logStart(takeId, headS);
      if (!step({ type: "countdown end", takeId, ...joined, ...isLed })) {
        throw new Error("the take was refused");
      }
      count = null;
      live = take;
      liveSinceMs = performance.now();
      if (o.session().script) {
        meter = createVoiceMeter(o.context(), mic!.stream);
      }
      timer = setInterval(tick, TICK_MS);
      tellSurface(takeId, isCarried(sizeM), isFound);
    } catch (e) {
      log.add("error", errorFields("begin a take", e));
      endCount({ type: "back" });
      o.cutOff("The recording did not start. Try again.");
    }
  }

  function tick(): void {
    if (live === null) return;
    // AR may draw nothing for a while, and what is not read in time is lost.
    meter?.read(live.elapsedS());
    if (press !== null && performance.now() - press.atMs >= HOLD_MS) {
      endTake("stop", press.reached);
      return;
    }
    const overS = live.elapsedS() - LONGEST_TAKE_S;
    if (overS < 0) return;
    const { trackS } = live.reached();
    // The frame that finds it may come late: both go back by as much.
    const { script } = o.session();
    const isOwn = script !== undefined && ownKept(script).length > 0;
    endTake("timeout", {
      recordedS: LONGEST_TAKE_S,
      trackS: trackS === null ? null : trackS - overS,
    });
    if (script) {
      o.cutOff(
        isOwn
          ? "A take is 3 minutes at most. It ends with your last line that was done."
          : "A take is 3 minutes at most, and none of your lines was done by then.",
      );
    }
  }

  /** The sound of the others takes a moment to come out: until then it
   *  says three. */
  const leftS = (): number | null =>
    count && Math.min(COUNT_S, (count.endsMs - performance.now()) / 1000);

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
      } catch (e) {
        log.add("permission", { name: "microphone", answer: nameOf(e) });
        if (before === ends) callOff(micWords(e));
        return;
      }
      isPreparing = true;
      try {
        const take = await prepare(headS);
        if (before !== ends) return letGo(take);
        isOpening = isPreparing = false;
        o.ended();
        if (step({ type: "record", headS })) return startCount(take);
        letGo(take);
        closeMic();
      } catch (e) {
        log.add("error", errorFields("prepare a take", e));
        if (before !== ends) return;
        callOff(diskWords(e, "The recording did not start. Try again."));
      }
    },
    frame({ timeMs, pose }) {
      const now = leadOn(timeMs, pose);
      ledNow = now;
      track?.add(timeMs, pose);
      led?.add(timeMs, now);
      countOn(timeMs, pose, now);
      tick();
      lookAtText();
    },
    tap: tapText,
    stop: () => {
      if (live !== null) endTake("stop");
    },
    hears: () => meter?.hears() ?? false,
    cancel: () => void endCount({ type: "back" }),
    press() {
      if (live === null) return;
      press ??= { atMs: performance.now(), reached: live.reached() };
    },
    release: () => void (press = null),
    interrupt(reason) {
      if (live !== null) endTake("interrupt");
      else if (!endCount({ type: "interrupt", recordedS: 0 })) {
        callOff(reason);
        return;
      }
      o.cutOff(reason);
    },
    arEnded() {
      if (live !== null) return endTake("ar ended");
      callOff();
      if (count !== null) letGo(count.take);
      count = track = led = null;
      step({ type: "ar ended", recordedS: 0 });
      closeMic();
    },
    leftS,
    leads,
    led: () => (leads() ? ledNow : null),
    ranS: () => live?.elapsedS() ?? 0,
    held: () =>
      press === null
        ? 0
        : Math.min(1, (performance.now() - press.atMs) / HOLD_MS),
    finished: () => finished,
  };
}
