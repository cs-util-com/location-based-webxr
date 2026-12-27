/**
 * What the try-out page takes from the browser: the saved characters, their
 * figures and faces, the stage, the sensor.
 *
 * Sidecar: `try-out-device.ts.md`.
 */

import { createCharacterLibrary } from "../../characters/character-library";
import { opfsLibraryStore } from "../../characters/opfs-library-store";
import { characterOf, isPainted } from "../../theater/characters";
import {
  faceBoxIn,
  faceBoxOf,
  idleOf,
  performerOf,
  PERSON_M,
  pixelsOf,
  type Box,
  type Performer,
} from "../../theater/library-sheet";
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

/** Paints `box` of `picture` over the whole of `face`. */
function paintBox(
  face: HTMLCanvasElement,
  picture: CanvasImageSource,
  { x, y, w, h }: Box,
): void {
  face
    .getContext("2d")!
    .drawImage(picture, x, y, w, h, 0, 0, face.width, face.height);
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
    const { size, paint } = characterOf(id)!;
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
      isPainted(id) ? painted(id) : performerOf(await framesOf(id)),
    async paintFace(id, face) {
      if (isPainted(id)) {
        const { pictures, layout } = painted(id).sheet;
        paintBox(
          face,
          pictures.idle,
          faceBoxOf(pixelsOf(pictures.idle), layout),
        );
        return;
      }
      const idle = await idleOf(await framesOf(id));
      const box = idle && faceBoxIn(pixelsOf(idle));
      if (idle && box) paintBox(face, idle, box);
    },
    stage: createTryOutStage,
    sensor: createPhoneSensor,
  };
}
