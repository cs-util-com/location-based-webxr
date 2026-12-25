/**
 * Test-only: a phone for the theater page. The test moves it, lets time pass,
 * taps nothing by itself, and sees what was written, played and handed over.
 * The movement is made up: the phone slides along a line, a metre a second.
 */
import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { Group } from "three";
import type { ArView } from "../ar-edit/ar-view";
import { vi, type Mock } from "vitest";
import type { ArStageHandlers } from "../theater/ar-stage";
import type { MicHealth, OpenMic } from "../theater/mic-recorder";
import type { TheaterDevice } from "../theater/theater-device";
import type { TheaterFigure } from "../theater/theater-figure";
import { FakeWorker } from "../theater/voice/test-support/fake-voice-worker";
import { createVoiceWorkshop } from "../theater/voice/voice-workshop";
import { FakeAudioContext } from "./theater-audio";
import type { TheaterPage } from "./theater-bed";
import { FakeRecorder, fakeMicStream } from "./theater-recorder";

const FRAME_S = 0.1;
/** The phone walks on and on: the picture shows all of its way, metres. */
export const SEEN_M = 500;

interface PhoneFigure {
  readonly object: Group;
  readonly update: Mock<TheaterFigure["update"]>;
  readonly jump: Mock<TheaterFigure["jump"]>;
  readonly showPicture: Mock<TheaterFigure["showPicture"]>;
  readonly ghost: Mock<TheaterFigure["ghost"]>;
}

const phoneAt = (x: number): Pose => ({
  position: [x, 1.5, 0],
  rotation: [0, 0, 0, 1],
});

/** A phone whose files are those of `page`. Takes over the page's clock until
 *  `vi.restoreAllMocks`. */
export function theaterPhone(page: TheaterPage) {
  let nowMs = 50_000;
  vi.spyOn(performance, "now").mockImplementation(() => nowMs);
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  const context = new FakeAudioContext();
  const voices = new FakeWorker();
  let handlers: ArStageHandlers | null = null;

  const figures = new Map<string, PhoneFigure>();
  /** The figure of one character, made once. */
  function figureOf(libraryId: string): PhoneFigure {
    const known = figures.get(libraryId);
    if (known !== undefined) return known;
    const figure: PhoneFigure = {
      object: new Group(),
      update: vi.fn(),
      jump: vi.fn(),
      showPicture: vi.fn(),
      ghost: vi.fn(() => ({ object: new Group(), stand: vi.fn() })),
    };
    figures.set(libraryId, figure);
    return figure;
  }
  const stage = {
    features: ["hit-test"],
    content: new Group(),
    hasSurface: vi.fn(() => true),
    surfaceBelow: vi.fn(
      (point: Pose["position"] | null): number | null => point && 0,
    ),
    /** The same picture as `toScreen` draws of what is at z 0. */
    view: vi.fn((): ArView | null => ({
      viewProjection: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, -1].concat([
        ...[0, 0, 0, SEEN_M],
      ]),
      eye: { x: 0, y: 0, z: SEEN_M },
      widthPx: 2 * SEEN_M,
      heightPx: 2 * SEEN_M,
    })),
    /** The room is seen from the front and drawn flat, `SEEN_M` from the
     *  middle to each edge. */
    toScreen: vi.fn(([x, y]: Pose["position"]) => ({
      x: x / SEEN_M,
      y: y / SEEN_M,
    })),
    surfaceAt: vi.fn(
      (at: { x: number; y: number } | null): Pose["position"] | null =>
        at && [at.x * SEEN_M, 0, 0],
    ),
    isSurfaceSeen: vi.fn(() => true),
    place: vi.fn(() => true),
    unplace: vi.fn<() => void>(),
  };
  const files: { name: string; blob: Blob }[] = [];

  const self = {
    page,
    context,
    /** The king. */
    figure: figureOf("builtin:king"),
    figureOf,
    stage,
    /** What left the page. */
    files,
    /** The last microphone that was opened. */
    mic: fakeMicStream(),
    closeMic: vi.fn<() => void>(),
    /** Changes voices when the test says so. */
    voices,
    /** What the microphone says of its silences. */
    mutes: { timesMuted: 0, mutedAtEnd: false } as Pick<
      MicHealth,
      "timesMuted" | "mutedAtEnd"
    >,
    get x(): number {
      return nowMs / 1000;
    },
    /** Lets time pass without a frame. */
    wait(seconds: number): void {
      nowMs += seconds * 1000;
      if (context.state === "running") context.currentTime += seconds;
    },
    /** Frames of AR for `seconds`; the recorder gives a slice each second. */
    run(seconds: number, { lost = false } = {}): void {
      for (let i = 0; i < Math.round(seconds / FRAME_S); i++) {
        self.wait(FRAME_S);
        const pose = lost ? null : phoneAt(self.x);
        handlers?.onFrame({ timeMs: nowMs, dt: FRAME_S, pose });
      }
    },
    /** One slice of voice. */
    speak: (...bytes: number[]) =>
      FakeRecorder.last.slice(bytes.length > 0 ? bytes : [1, 2, 3]),
    leaveAr(): void {
      const ending = handlers;
      handlers = null;
      ending?.onEnded("left");
    },
    loseSpace: (isKnown: boolean) => handlers?.onReset(isKnown),
    device: {
      isArThere: vi.fn(() => Promise.resolve(true)),
      openAr: vi.fn((_overlay: HTMLElement, given: ArStageHandlers) => {
        handlers = given;
        return Promise.resolve(stage);
      }),
      isTapFresh: vi.fn(() => true),
      openMic: vi.fn((_processing: boolean): Promise<OpenMic> => {
        self.mic = fakeMicStream();
        const processing = {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        };
        return Promise.resolve({
          stream: self.mic.stream,
          close: self.closeMic,
          health: () => ({
            ...self.mutes,
            processing,
          }),
        });
      }),
      outputDevice: vi.fn(() => Promise.resolve("phone")),
      files: vi.fn(() => Promise.resolve(page.files)),
      locks: page.locks,
      persist: vi.fn(() => Promise.resolve(true)),
      storageFacts: vi.fn(() =>
        Promise.resolve({ usedBytes: 1, quotaBytes: 2, persisted: false }),
      ),
      createContext: () => context as unknown as AudioContext,
      createFigure: vi.fn(figureOf),
      openWorkshop: vi.fn(() => createVoiceWorkshop(() => voices)),
      handOver: vi.fn((file: { name: string; blob: Blob }) => {
        files.push(file);
        return Promise.resolve(true);
      }),
      facts: vi.fn(() =>
        Promise.resolve({ build: "abc", userAgent: "test", phone: null }),
      ),
    } satisfies TheaterDevice,
  };
  return self;
}

export type TheaterPhone = ReturnType<typeof theaterPhone>;
