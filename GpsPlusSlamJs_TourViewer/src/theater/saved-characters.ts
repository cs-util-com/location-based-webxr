/**
 * The characters that the character maker saved on this device, as the
 * theater takes them: who is there, their pictures and their faces.
 *
 * Sidecar: `saved-characters.ts.md`.
 */

import {
  createCharacterLibrary,
  type CharacterLibrary,
} from "../characters/character-library";
import { opfsLibraryStore } from "../characters/opfs-library-store";
import { characterOf } from "./characters";
import {
  faceBoxIn,
  faceBoxOf,
  idleOf,
  pixelsOf,
  type Box,
} from "./library-sheet";

/** One of them, by the id of the library. */
export interface SavedCharacter {
  readonly id: string;
  readonly name: string;
}

export interface SavedCharacters {
  /** Newest first. Rejects, with words to show, when the browser keeps none
   *  for the page. */
  list(): Promise<readonly SavedCharacter[]>;
  /** The sheet of one. Rejects when it is gone. */
  framesOf(id: string): Promise<Blob>;
  /** Paints head and shoulders over the whole of `face`, also of one that this
   *  page paints itself. Nothing is painted when nobody is in the picture. */
  paintFace(id: string, face: HTMLCanvasElement): Promise<void>;
}

/** Reads only: nothing here saves, renames or removes. */
export function createSavedCharacters(
  open: () => Promise<CharacterLibrary> = async () =>
    createCharacterLibrary(await opfsLibraryStore()),
): SavedCharacters {
  let library: Promise<CharacterLibrary> | null = null;
  // One that could not be opened is asked for again the next time.
  const opened = (): Promise<CharacterLibrary> =>
    (library ??= open().catch((e: unknown) => {
      library = null;
      throw e;
    }));
  const framesOf = async (id: string): Promise<Blob> =>
    (await (await opened()).files(id)).frames;

  function paint(face: HTMLCanvasElement, from: HTMLCanvasElement, box: Box) {
    const pen = face.getContext("2d")!;
    pen.imageSmoothingQuality = "high";
    const { x, y, w, h } = box;
    pen.drawImage(from, x, y, w, h, 0, 0, face.width, face.height);
  }

  return {
    async list() {
      const { entries } = await (await opened()).list();
      return entries.map(({ libraryId, name }) => ({ id: libraryId, name }));
    },
    framesOf,
    async paintFace(id, face) {
      const painted = characterOf(id);
      if (painted !== undefined) {
        const { pictures, layout } = painted.paint();
        const { idle } = pictures;
        paint(face, idle, faceBoxOf(pixelsOf(idle), layout));
        return;
      }
      const idle = await idleOf(await framesOf(id));
      const box = idle && faceBoxIn(pixelsOf(idle));
      if (idle && box) paint(face, idle, box);
    },
  };
}
