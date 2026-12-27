/**
 * What the try-out page takes from the browser: the saved characters, their
 * figures and faces, the stage, the sensor.
 *
 * Sidecar: `try-out-device.ts.md`.
 */

import { sheetCells } from "../../character-canvas";
import { createCharacterLibrary } from "../../characters/character-library";
import { opfsLibraryStore } from "../../characters/opfs-library-store";
import { characterOf, isOffered } from "../../theater/characters";
import { performerOf, PERSON_M, type Performer } from "./library-sheet";
import { createPhoneSensor } from "./phone-sensor";
import type { Candidate } from "./try-out-slice";
import { createTryOutStage } from "./try-out-stage";

export interface TryOutDevice {
  /** The characters saved here, newest first. Throws when the browser keeps
   *  none for the page. */
  saved(): Promise<readonly Candidate[]>;
  /** Throws when its pictures cannot be read. */
  performer(id: string): Promise<Performer>;
  /** Paints the head of `id` over the whole of `face`. */
  paintFace(id: string, face: HTMLCanvasElement): Promise<void>;
  readonly stage: typeof createTryOutStage;
  readonly sensor: typeof createPhoneSensor;
}

/** The upper part of a figure in which its face is. */
const FACE_PART = 0.42;

function paintTop(
  face: HTMLCanvasElement,
  picture: CanvasImageSource,
  w: number,
  h: number,
): void {
  const side = h * FACE_PART;
  face
    .getContext("2d")!
    .drawImage(
      picture,
      ...([w / 2 - side / 2, 0, side, side] as const),
      ...([0, 0, face.width, face.height] as const),
    );
}

export function tryOutDevice(): TryOutDevice {
  // Reads only: nothing here saves, renames or removes.
  const library = opfsLibraryStore().then((store) =>
    createCharacterLibrary(store),
  );
  // Told to whoever asks for the characters, not to nobody.
  library.catch(() => undefined);
  const framesOf = async (id: string): Promise<Blob> =>
    (await (await library).files(id)).frames;
  const builtIn = new Map<string, Performer>();
  function painted(id: string): Performer {
    const known = builtIn.get(id);
    if (known !== undefined) return known;
    const { size, paint } = characterOf(id);
    const scale = PERSON_M / size.sizeM;
    const performer: Performer = {
      ...{ size, scale, sheet: paint(), sure: "neck" },
    };
    builtIn.set(id, performer);
    return performer;
  }

  return {
    async saved() {
      const { entries } = await (await library).list();
      return entries.map(({ libraryId, name }) => ({ id: libraryId, name }));
    },
    performer: async (id) =>
      isOffered(id) ? painted(id) : performerOf(await framesOf(id)),
    async paintFace(id, face) {
      if (isOffered(id)) {
        const { idle } = painted(id).sheet.pictures;
        paintTop(face, idle, idle.width, idle.height);
        return;
      }
      const bitmap = await createImageBitmap(await framesOf(id));
      const [cell] = sheetCells(bitmap.width, bitmap.height);
      if (cell !== undefined) paintTop(face, bitmap, cell.w, cell.h);
      bitmap.close();
    },
    stage: createTryOutStage,
    sensor: createPhoneSensor,
  };
}
