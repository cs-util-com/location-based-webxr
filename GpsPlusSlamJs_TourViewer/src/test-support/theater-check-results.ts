/**
 * Results of the check page's steps for its tests, made by the real
 * analysis from synthetic input.
 *
 * Sidecar: `theater-check-results.ts.md`.
 */

import type {
  CheckRun,
  LatencyRunResult,
  MeasuredStep,
  MicResult,
  StepResult,
  SwingsResult,
} from "../checks/theater/check-results";
import type { MicHealth } from "../checks/theater/mic-recorder";
import { POSE_BOUNDS } from "../checks/theater/pose-rate-sweep";
import {
  analyseMotion,
  analyseRecording,
} from "../checks/theater/run-analysis";
import {
  judgeLatency,
  summarizeShifts,
} from "../checks/theater/timing-measures";

const AR = {
  complete: true,
  supportedFrameRates: null,
  longestGapMs: 34,
  frameErrors: 0,
  firstError: null,
};
const MIC: MicHealth = {
  kind: "phone",
  endedEarly: false,
  timesMuted: 0,
  mutes: [],
  mutedAtEnd: false,
  processing: {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
  },
};

/** A hard nod: 15 degrees each way, four times a second. */
const nod = (t: number): number =>
  (15 * Math.PI * Math.sin((2 * Math.PI * 4 * t) / 1000)) / 180;

/** A run in which everything worked, with 30 poses a second throughout. */
export function micResult(): MicResult {
  const fast = [0, 2, 5].map((characters, i) => ({
    segment: {
      id: `fast-${characters}`,
      kind: "fast" as const,
      characters,
      seconds: 8,
      title: "",
    },
    fromMs: i * 8000,
    toMs: (i + 1) * 8000 - 1,
  }));
  return {
    kind: "mic",
    ar: AR,
    mic: MIC,
    formats: ["audio/webm;codecs=opus"],
    motion: analyseMotion(
      {
        segments: fast,
        samples: Array.from({ length: 727 }, (_, i) => ({
          t: i * 33,
          pose: {
            position: [i, 0, 0],
            rotation: [
              Math.sin(nod(i * 33) / 2),
              0,
              0,
              Math.cos(nod(i * 33) / 2),
            ],
          },
        })),
      },
      POSE_BOUNDS.map((bound, i) => ({ bound, hz: [60, 25, 20][i]! })),
    ),
    recordings: [
      analyseRecording({
        timesliceMs: 250,
        format: "audio/webm;codecs=opus",
        startedMs: 0,
        error: null,
        chunkTimes: [250, 500],
        marks: [
          { wallMs: 250, decodedMs: 240 },
          { wallMs: 500, decodedMs: 490 },
        ],
        sound: { samples: new Float32Array(480).fill(0.1), rate: 48_000 },
      }),
    ],
    voice: {
      roomDb: -60,
      speechDb: -30,
      marginDb: 30,
      live: [3, 6, 10].map((limit) => ({ limit, holds: true })),
      leak: { toneDb: -40, overRoomDb: 20, overRoomAtPitchDb: 40 },
      speakerHeard: [3, 6, 10].map((limit) => ({ limit, holds: true })),
    },
  };
}

/** `null` for a swing that could not be read. */
export function swingsResult(
  shiftsMs: readonly (number | null)[],
): SwingsResult {
  return {
    kind: "swings",
    ar: AR,
    mic: MIC,
    shifts: {
      takes: shiftsMs.map((byPoseMs) => ({
        byPoseMs,
        byAccelerationMs: null,
        poseResolutionMs: 33,
        accelerationResolutionMs: null,
        knockDb: 40,
        swingMPerS: 2,
        hitMPerS2: null,
        error: null,
      })),
      byPose: summarizeShifts(shiftsMs.filter((s) => s !== null)),
      byAcceleration: null,
    },
  };
}

export function latencyResult(): LatencyRunResult {
  const reading = {
    baseMs: 10,
    outputMs: 40,
    heardMs: [170, 175, 180, 180, 180, 180, 185, 190],
    corrected: true,
  };
  return {
    kind: "latency",
    mic: MIC,
    latency: {
      ...judgeLatency(reading),
      ...reading,
      clicksPlayed: 8,
      readable: true,
      error: null,
      inputShiftMs: -60,
    },
  };
}

export function run(step: MeasuredStep, result: StepResult): CheckRun {
  return { step, at: "2030-05-06T07:08:00.000Z", result, answer: null };
}
