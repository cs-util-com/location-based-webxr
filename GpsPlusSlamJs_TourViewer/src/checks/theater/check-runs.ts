/**
 * The steps on the real phone: opens the microphone, AR and the speaker,
 * records, and hands what was recorded to the analysis. The sound and the
 * poses are dropped when a step returns; only its numbers leave.
 *
 * Sidecar: `check-runs.ts.md`.
 */

import { getBuildInfo } from "gps-plus-slam-app-framework/utils/build-info";
import {
  MIC_SCRIPT,
  TAKE_SCRIPT,
  type ScriptPosition,
  type Segment,
} from "./ar-script";
import { runArScript, type ArRun, type XrSystemLike } from "./ar-session";
import type {
  ArFacts,
  DeviceFacts,
  LatencyRunResult,
  MicResult,
  SwingsResult,
} from "./check-results";
import {
  decodeChunks,
  durationMarks,
  openMic,
  recordableFormats,
  startRecording,
  type OpenMic,
  type Recorded,
  type Recording,
} from "./mic-recorder";
import { createCheckScene, createToneCast, tonesOf } from "./placeholder-cast";
import type { AccelerationSample } from "./pose-measures";
import { neededRateForAll, POSE_BOUNDS } from "./pose-rate-sweep";
import {
  analyseLatency,
  analyseMotion,
  analyseRecording,
  analyseTakes,
  analyseVoice,
  CLICKS_AT_MS,
} from "./run-analysis";

export interface RunUi {
  readonly signal: AbortSignal;
  /** Every frame of an AR run; `null` while AR looks for the floor. */
  readonly onTick: (position: ScriptPosition | null) => void;
  /** The AR part is over, the numbers are being worked out. */
  readonly onAnalysing: () => void;
}

export interface CheckHardware {
  /** Asks for the microphone, then plays the tones with it closed. */
  prepare(): Promise<{ readonly arSupported: boolean }>;
  runMic(processing: boolean, ui: RunUi): Promise<MicResult>;
  runSwings(ui: RunUi): Promise<SwingsResult>;
  runLatency(inputShiftMs: number | null): Promise<LatencyRunResult>;
  device(): Promise<DeviceFacts>;
}

/** Both sizes of chunk are recorded side by side, from the same sound. */
const TIMESLICES_MS = [250, 1000] as const;

const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

const xrSystem = (): XrSystemLike | undefined =>
  (navigator as { xr?: unknown }).xr as XrSystemLike | undefined;

async function openSpeaker(): Promise<AudioContext> {
  const context = new AudioContext();
  try {
    await context.resume();
  } catch (error) {
    await context.close();
    throw error;
  }
  return context;
}

/** Both or none: a microphone never stays open without its step. */
async function openSound(
  processing: boolean,
): Promise<{ mic: OpenMic; speaker: AudioContext }> {
  const mic = await openMic(navigator.mediaDevices, processing);
  try {
    return { mic, speaker: await openSpeaker() };
  } catch (error) {
    mic.close();
    throw error;
  }
}

function factsOf(run: ArRun): ArFacts {
  const { complete, longestGapMs, supportedFrameRates } = run;
  const { frameErrors, firstError } = run;
  return {
    complete,
    longestGapMs,
    supportedFrameRates,
    frameErrors,
    firstError,
  };
}

async function runInAr(
  script: readonly Segment[],
  overlayRoot: Element,
  speaker: AudioContext,
  ui: RunUi,
  onSegment: (segment: Segment | null) => void,
): Promise<ArRun> {
  const xr = xrSystem();
  if (xr === undefined) throw new Error("This browser has no AR.");
  // AR starts only within a few seconds of a click, and the microphone,
  // which is opened first, may have taken them.
  if (!navigator.userActivation.isActive) {
    throw new Error(
      "The microphone took too long to open. Press the button again.",
    );
  }
  return runArScript({
    xr,
    overlayRoot,
    scene: createCheckScene(speaker),
    script,
    signal: ui.signal,
    onTick: ui.onTick,
    onSegment,
  });
}

async function runMic(
  overlayRoot: Element,
  processing: boolean,
  ui: RunUi,
): Promise<MicResult> {
  const { mic, speaker } = await openSound(processing);
  let recordings: Recording[] = [];
  let run: ArRun;
  let recorded: Recorded[];
  let health;
  try {
    run = await runInAr(MIC_SCRIPT, overlayRoot, speaker, ui, (segment) => {
      if (segment === null || recordings.length > 0) return;
      recordings = TIMESLICES_MS.map((ms) => startRecording(mic.stream, ms));
    });
    health = mic.health();
  } finally {
    recorded = await Promise.all(recordings.map((r) => r.stop()));
    mic.close();
    await speaker.close();
  }
  ui.onAnalysing();
  const inputs = [];
  for (const one of recorded) {
    inputs.push({
      ...one,
      chunkTimes: one.chunks.map((c) => c.t),
      marks: await durationMarks(one),
      sound: await decodeChunks(one),
    });
  }
  const listening = MIC_SCRIPT.find((s) => s.kind === "listen")!;
  return {
    kind: "mic",
    ar: factsOf(run),
    mic: health,
    formats: recordableFormats(),
    motion: analyseMotion(
      run,
      POSE_BOUNDS.map((bound) => ({ bound, hz: neededRateForAll(bound) })),
    ),
    recordings: inputs.map(analyseRecording),
    voice: analyseVoice(
      inputs[0] ?? { sound: null, startedMs: 0 },
      run.segments,
      tonesOf(listening.characters),
    ),
  };
}

/** Collects the phone's acceleration until the returned function is called. */
function watchAcceleration(into: AccelerationSample[]): () => void {
  const listener = (event: DeviceMotionEvent): void => {
    const a = event.accelerationIncludingGravity;
    if (a === null || a.x === null || a.y === null || a.z === null) return;
    into.push({ t: event.timeStamp, x: a.x, y: a.y, z: a.z });
  };
  window.addEventListener("devicemotion", listener);
  return () => window.removeEventListener("devicemotion", listener);
}

async function runSwings(
  overlayRoot: Element,
  ui: RunUi,
): Promise<SwingsResult> {
  const { mic, speaker } = await openSound(false);
  const acceleration: AccelerationSample[] = [];
  const unwatch = watchAcceleration(acceleration);
  const takes = new Map<string, Promise<Recorded>>();
  let current: { id: string; recording: Recording } | null = null;
  let run: ArRun;
  let health;
  try {
    run = await runInAr(TAKE_SCRIPT, overlayRoot, speaker, ui, (segment) => {
      if (current !== null) {
        takes.set(current.id, current.recording.stop());
        current = null;
      }
      if (segment?.kind === "swing") {
        current = {
          id: segment.id,
          recording: startRecording(mic.stream, TIMESLICES_MS[0]),
        };
      }
    });
    health = mic.health();
    await Promise.all(takes.values());
  } finally {
    unwatch();
    mic.close();
    await speaker.close();
  }
  ui.onAnalysing();
  const inputs = [];
  for (const time of run.segments) {
    const recorded = await takes.get(time.segment.id);
    if (recorded === undefined) continue;
    inputs.push({
      time,
      startedMs: recorded.startedMs,
      sound: await decodeChunks(recorded),
      error: recorded.error,
    });
  }
  return {
    kind: "swings",
    ar: factsOf(run),
    mic: health,
    shifts: analyseTakes(run, acceleration, inputs),
  };
}

/** Ten milliseconds that start at once and die away. */
function clickBuffer(context: AudioContext): AudioBuffer {
  const rate = context.sampleRate;
  const buffer = context.createBuffer(1, Math.round(0.01 * rate), rate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) {
    samples[i] =
      0.9 *
      Math.exp(-i / (0.002 * rate)) *
      Math.cos((2 * Math.PI * 2000 * i) / rate);
  }
  return buffer;
}

/**
 * What to add to a time of `context` to get the page's clock, ms. The
 * context's clock moves in steps, so it is read many times; right after a
 * step the difference is smallest, and that one is the true one.
 */
async function pageClockOffsetMs(context: AudioContext): Promise<number> {
  let offset = Infinity;
  for (let i = 0; i < 50; i++) {
    offset = Math.min(offset, performance.now() - context.currentTime * 1000);
    await wait(4);
  }
  return offset;
}

async function runLatency(
  inputShiftMs: number | null,
): Promise<LatencyRunResult> {
  const { mic, speaker } = await openSound(false);
  try {
    const recording = startRecording(mic.stream, TIMESLICES_MS[0]);
    const offsetMs = await pageClockOffsetMs(speaker);
    const buffer = clickBuffer(speaker);
    const firstS = speaker.currentTime + 1;
    const playedMs = CLICKS_AT_MS.map((ms) => {
      const atS = firstS + ms / 1000;
      const source = speaker.createBufferSource();
      source.buffer = buffer;
      source.connect(speaker.destination);
      source.start(atS);
      return offsetMs + atS * 1000;
    });
    // A second before the first click and one after the last.
    await wait(CLICKS_AT_MS.at(-1)! + 2000);
    const { baseLatency, outputLatency } = speaker;
    const recorded = await recording.stop();
    return {
      kind: "latency",
      mic: mic.health(),
      latency: analyseLatency({
        sound: await decodeChunks(recorded),
        error: recorded.error,
        startedMs: recorded.startedMs,
        playedMs,
        baseMs: baseLatency * 1000,
        // 0 is what the browser says while it does not know.
        outputMs: outputLatency > 0 ? outputLatency * 1000 : null,
        inputShiftMs,
      }),
    };
  } finally {
    mic.close();
    await speaker.close();
  }
}

interface BrandedNavigator {
  readonly userAgentData?: {
    getHighEntropyValues(hints: string[]): Promise<{
      model?: string;
      platform?: string;
      platformVersion?: string;
      fullVersionList?: { brand: string; version: string }[];
    }>;
  };
}

async function deviceFacts(): Promise<DeviceFacts> {
  const { commitHash, buildTime } = getBuildInfo();
  const facts = {
    userAgent: navigator.userAgent,
    commit: commitHash ?? "unknown",
    built: buildTime ?? "unknown",
  };
  const known = await (navigator as BrandedNavigator).userAgentData
    ?.getHighEntropyValues(["model", "platformVersion", "fullVersionList"])
    // The browser may refuse; the numbers count without the model too.
    .catch(() => undefined);
  if (known === undefined) return facts;
  return {
    ...facts,
    model: known.model ?? "unknown",
    system: `${known.platform ?? "unknown"} ${known.platformVersion ?? ""}`,
    browser: (known.fullVersionList ?? [])
      .map((b) => `${b.brand} ${b.version}`)
      .join(", "),
  };
}

const TONES_PLAYED_MS = 5000;

async function prepare(): Promise<{ arSupported: boolean }> {
  const mic = await openMic(navigator.mediaDevices, false);
  mic.close();
  const arSupported =
    (await xrSystem()
      ?.isSessionSupported("immersive-ar")
      .catch(() => false)) ?? false;
  const speaker = await openSpeaker();
  const tones = createToneCast(speaker);
  tones.sound(2);
  await wait(TONES_PLAYED_MS);
  tones.stop();
  await speaker.close();
  return { arSupported };
}

export function createCheckHardware(overlayRoot: Element): CheckHardware {
  return {
    prepare,
    runMic: (processing, ui) => runMic(overlayRoot, processing, ui),
    runSwings: (ui) => runSwings(overlayRoot, ui),
    runLatency,
    device: deviceFacts,
  };
}
