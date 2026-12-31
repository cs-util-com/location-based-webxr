/**
 * Test-only: a phone for the theater page. The test moves it, lets time pass,
 * taps nothing by itself, and sees what was written, played and handed over.
 * The movement is made up: the phone slides along a line, a metre a second,
 * unless the test holds it.
 */
import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { Group, PerspectiveCamera, Texture } from "three";
import type { ArView } from "../ar-edit/ar-view";
import { vi, type Mock } from "vitest";
import type { ArStage, ArStageHandlers } from "../theater/ar-stage";
import type { MicHealth, OpenMic } from "../theater/mic-recorder";
import type { Character } from "../theater/characters";
import type { TheaterDevice } from "../theater/theater-device";
import type { CastPictures } from "../theater/cast-pictures";
import type { FigureShow } from "../theater/figure-show";
import type { SavedCharacters } from "../theater/saved-characters";
import type { TheaterFigure } from "../theater/theater-figure";
import { FakeWorker } from "../theater/voice/test-support/fake-voice-worker";
import { createVoiceWorkshop } from "../theater/voice/voice-workshop";
import { FakeAudioContext } from "./theater-audio";
import type { TheaterPage } from "./theater-bed";
import { FakeRecorder, fakeMicStream } from "./theater-recorder";

const FRAME_S = 0.1;
/** The picture is that of a camera high over the way that the phone walks,
 *  which begins at x 50 and goes on by a metre a second. */
const EYE = { x: 70, y: 10, z: 5 };
const PICTURE_PX = 2000;

function viewFromAbove(): ArView {
  const camera = new PerspectiveCamera(140, 1, 0.1, 1000);
  camera.position.set(EYE.x, EYE.y, EYE.z);
  camera.lookAt(EYE.x, 0, 0);
  camera.updateMatrixWorld();
  const { projectionMatrix, matrixWorldInverse } = camera;
  return {
    viewProjection: projectionMatrix
      .clone()
      .multiply(matrixWorldInverse)
      .toArray(),
    eye: EYE,
    ...{ widthPx: PICTURE_PX, heightPx: PICTURE_PX },
  };
}

interface PhoneFigure {
  readonly object: Group;
  readonly update: Mock<TheaterFigure["update"]>;
  readonly jump: Mock<TheaterFigure["jump"]>;
  readonly showPicture: Mock<TheaterFigure["showPicture"]>;
  readonly takeFront: Mock<TheaterFigure["takeFront"]>;
  readonly ghost: Mock<TheaterFigure["ghost"]>;
  readonly dispose: Mock<TheaterFigure["dispose"]>;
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
      takeFront: vi.fn(),
      ghost: vi.fn(() => ({
        object: new Group(),
        stand: vi.fn(),
        dispose: vi.fn(),
      })),
      dispose: vi.fn(),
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
    readRoom: vi.fn<ArStage["readRoom"]>(),
    room: vi.fn<ArStage["room"]>(() => null),
    view: vi.fn((): ArView | null => viewFromAbove()),
    place: vi.fn(() => true),
    aim: vi.fn<ArStage["aim"]>(),
    stay: vi.fn<() => void>(),
    unplace: vi.fn<() => void>(),
  };
  /** A place is looked for since it was placed or left alone last. */
  function isPlacing(): boolean {
    const last = ({ mock }: { mock: { invocationCallOrder: number[] } }) =>
      mock.invocationCallOrder.at(-1) ?? 0;
    const { aim, place, stay, unplace } = stage;
    return last(aim) > Math.max(last(place), last(stay), last(unplace));
  }
  const files: { name: string; blob: Blob }[] = [];
  const large = {
    show: vi.fn<FigureShow["show"]>(),
    prove: vi.fn<FigureShow["prove"]>(),
    yOf: (heightM: number) => 400 - 100 * heightM,
    neckXAt: vi.fn<FigureShow["neckXAt"]>(() => 0),
    dispose: vi.fn<FigureShow["dispose"]>(),
  };

  const self = {
    page,
    context,
    large,
    /** The king. */
    figure: figureOf("builtin:king"),
    figureOf,
    stage,
    /** Where the phone is in the frame at a second of the page's clock. */
    poseAt: (timeS: number): Pose => phoneAt(timeS),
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
        const pose = lost ? null : self.poseAt(self.x);
        const frame = { timeMs: nowMs, dt: FRAME_S, aimed: null };
        // While a place is looked for the phone is seen from there.
        const isAimed = Boolean(stage.aim.mock.lastCall?.[0]) && isPlacing();
        handlers?.onFrame(
          isAimed ? { ...frame, pose: null, aimed: pose } : { ...frame, pose },
        );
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
      openAr: vi.fn((...[, given]: Parameters<TheaterDevice["openAr"]>) => {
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
      createFigure: vi.fn((libraryId: string, _own?: Character) =>
        figureOf(libraryId),
      ),
      pictureOf: vi.fn((libraryId: string, _own?: Character) =>
        Promise.resolve(`picture:${libraryId}`),
      ),
      /** Any file is a picture. */
      readFigure: vi.fn<TheaterDevice["readFigure"]>(() =>
        Promise.resolve({ idle: document.createElement("canvas") }),
      ),
      /** Any file is a cut-out person. */
      castPictures: {
        make: vi.fn<CastPictures["make"]>((source) =>
          Promise.resolve({
            file: "frames" in source ? source.frames : source.picture,
            look: { crownTop: 0, neck: 0.25 },
            sure: "neck",
          }),
        ),
        /** None is a sheet of poses. */
        ofSheet: vi.fn<CastPictures["ofSheet"]>(() => Promise.resolve(null)),
        behind: vi.fn<CastPictures["behind"]>(() => Promise.resolve("none")),
        withoutBehind: vi.fn<CastPictures["withoutBehind"]>(() =>
          Promise.resolve(new Blob(["cut out"])),
        ),
      },
      characters: {
        list: vi.fn<SavedCharacters["list"]>(() => Promise.resolve([])),
        picturesOf: vi.fn<SavedCharacters["picturesOf"]>((id) =>
          Promise.resolve({ frames: new Blob([`frames of ${id}`]) }),
        ),
        actionOf: vi.fn<SavedCharacters["actionOf"]>(() =>
          Promise.resolve(null),
        ),
        leftOutOf: vi.fn<SavedCharacters["leftOutOf"]>(() =>
          Promise.resolve(null),
        ),
        paintFace: vi.fn<SavedCharacters["paintFace"]>(() => Promise.resolve()),
      },
      /** The figure that is shown large before AR. Its picture is 100 px high
       *  for a metre. */
      showFigure: vi.fn<TheaterDevice["showFigure"]>(() => large),
      clipboard: {
        read: vi.fn(() => Promise.resolve("")),
        write: vi.fn((_text: string) => Promise.resolve()),
      },
      controlPictures: vi.fn(() => {
        const [dot, knob, move, bend, point, handle] = Array.from(
          { length: 6 },
          () => new Texture(),
        ) as [Texture, Texture, Texture, Texture, Texture, Texture];
        return { gizmo: { dot, knob, move, bend, point }, handle };
      }),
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
