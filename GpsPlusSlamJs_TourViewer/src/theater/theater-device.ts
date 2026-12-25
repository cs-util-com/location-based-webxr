/**
 * The phone as the theater page sees it: AR, the microphone, the sound, the
 * files and the way out for a file. A browser test puts others in their
 * place.
 *
 * The override is read only under `import.meta.env.DEV &&
 * !import.meta.env.VITEST`: a production build has no such branch.
 *
 * Sidecar: `theater-device.ts.md`.
 */

import { probeImmersiveArSupport } from "gps-plus-slam-app-framework/ar";
import {
  shareOrDownloadBlob,
  type DownloadFileType,
} from "gps-plus-slam-app-framework/storage";
import {
  drawControlPictures,
  type ControlPictures,
} from "../ar-edit/ar-controls";
import { deviceFacts } from "../checks/device-facts";
import { openArStage, type ArStage, type ArStageHandlers } from "./ar-stage";
import { characterOf } from "./characters";
import { micKind, openMic, type OpenMic } from "./mic-recorder";
import { deviceSceneFiles, type SceneFiles } from "./scene-files";
import type { SceneLocks } from "./scene-store";
import {
  createVoiceWorkshop,
  type VoiceWorkshop,
} from "./voice/voice-workshop";
import { createTheaterFigure, type TheaterFigure } from "./theater-figure";

interface StorageFacts {
  readonly usedBytes: number | null;
  readonly quotaBytes: number | null;
  readonly persisted: boolean | null;
}

export interface TheaterDevice {
  readonly isArThere: () => Promise<boolean>;
  readonly openAr: (
    overlay: HTMLElement,
    handlers: ArStageHandlers,
  ) => Promise<ArStage>;
  /** Whether the last tap still counts: the browser starts AR only from one,
   *  and a question for the microphone may have taken too long. */
  readonly isTapFresh: () => boolean;
  readonly openMic: (processing: boolean) => Promise<OpenMic>;
  readonly outputDevice: () => Promise<string>;
  /** Rejects with words to show. */
  readonly files: () => Promise<SceneFiles>;
  readonly locks: SceneLocks | undefined;
  /** Asks the browser not to clear the storage. */
  readonly persist: () => Promise<boolean>;
  readonly storageFacts: () => Promise<StorageFacts>;
  readonly createContext: () => AudioContext;
  readonly createFigure: (libraryId: string) => TheaterFigure;
  /** How that character looks, as an address for a picture, 1:2. */
  readonly pictureOf: (libraryId: string) => Promise<string>;
  /** Paints what is drawn around the figure at hand. */
  readonly controlPictures: () => ControlPictures;
  /** Where voices are changed. */
  readonly openWorkshop: () => VoiceWorkshop;
  /** Shares or saves a file; `false` when it did not leave the page, which
   *  may have been the person's wish. */
  readonly handOver: (
    file: { readonly name: string; readonly blob: Blob },
    type: DownloadFileType,
  ) => Promise<boolean>;
  readonly facts: () => Promise<{
    readonly build: string | null;
    readonly userAgent: string | null;
    readonly phone: string | null;
  }>;
}

declare global {
  interface Window {
    /** Other parts of the device, for a browser test. */
    __theaterDevice?: Partial<TheaterDevice>;
  }
}

/** The kinds of what can play sound here. Which one plays, the browser does
 *  not say; its names stay here. */
export async function outputKinds(
  devices: Pick<MediaDevices, "enumerateDevices">,
): Promise<string> {
  const outputs = (await devices.enumerateDevices()).filter(
    (device) => device.kind === "audiooutput",
  );
  const kinds = new Set(outputs.map((device) => micKind(device.label)));
  return [...kinds].sort().join(", ") || "unknown";
}

/** `null` for what the browser does not say. */
export async function storageFacts(
  storage: Partial<Pick<StorageManager, "estimate" | "persisted">> | undefined,
): Promise<StorageFacts> {
  const estimate = await storage?.estimate?.().catch(() => null);
  const persisted = await storage?.persisted?.().catch(() => null);
  return {
    usedBytes: estimate?.usage ?? null,
    quotaBytes: estimate?.quota ?? null,
    persisted: persisted ?? null,
  };
}

async function facts(): ReturnType<TheaterDevice["facts"]> {
  const { userAgent, commit, model, system } = await deviceFacts();
  return {
    build: commit ?? null,
    userAgent: userAgent ?? null,
    phone: [model, system].filter(Boolean).join(", ") || null,
  };
}

/** Of a size that is sharp on a phone where the page shows it largest. */
const PICTURE = { width: 256, height: 512 };

async function pictureOf(libraryId: string): Promise<string> {
  // Painting takes a moment: what the page says comes first.
  await new Promise((next) => setTimeout(next));
  const { idle } = characterOf(libraryId).paint().pictures;
  const small = Object.assign(document.createElement("canvas"), PICTURE);
  small.getContext("2d")!.drawImage(idle, 0, 0, PICTURE.width, PICTURE.height);
  return small.toDataURL();
}

const thisDevice = (): TheaterDevice => ({
  isArThere: probeImmersiveArSupport,
  openAr: openArStage,
  isTapFresh: () => navigator.userActivation?.isActive !== false,
  openMic: (processing) => openMic(navigator.mediaDevices, processing),
  outputDevice: () => outputKinds(navigator.mediaDevices),
  files: () => deviceSceneFiles(navigator.storage),
  locks: navigator.locks,
  persist: () => navigator.storage.persist(),
  storageFacts: () => storageFacts(navigator.storage),
  createContext: () => new AudioContext(),
  createFigure(libraryId) {
    const { paint, size } = characterOf(libraryId);
    return createTheaterFigure(paint(), size);
  },
  pictureOf,
  controlPictures: drawControlPictures,
  openWorkshop: () => createVoiceWorkshop(),
  handOver: async ({ name, blob }, type) =>
    (await shareOrDownloadBlob(blob, name, type)).delivered,
  facts,
});

export function theaterDevice(): TheaterDevice {
  if (import.meta.env.DEV && !import.meta.env.VITEST) {
    return { ...thisDevice(), ...window.__theaterDevice };
  }
  return thisDevice();
}
