/**
 * The characters that the character maker saved on this device, as the
 * theater takes them: who is there, their pictures and their faces.
 *
 * Sidecar: `saved-characters.ts.md`.
 */

import type {
  CharacterAction,
  CharacterLibrary,
} from "../characters/character-library";
import { createDeviceLibrary } from "../characters/device-library";
import { characterOf } from "./characters";
import {
  faceBoxIn,
  faceBoxOf,
  idleOf,
  pixelsOf,
  type Box,
  type SavedPictures,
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
  /** The sheet of one, and its lower row. Rejects when it is gone. */
  picturesOf(id: string): Promise<SavedPictures>;
  /** One of the eight drawings below those, 0 for the strike; `null` when it
   *  is not there. Rejects when the character is gone. */
  actionOf(id: string, i: number): Promise<CharacterAction | null>;
  /** Drawing `index` of `POSE_NAMES`, when a person left it out and can take it
   *  in again, else `null`: one of the lower row with the whole row. Rejects
   *  when the character is gone. */
  leftOutOf(id: string, index: number): Promise<CharacterAction | null>;
  /** Paints head and shoulders over the whole of `face`, also of one that this
   *  page paints itself. Nothing is painted when nobody is in the picture. */
  paintFace(id: string, face: HTMLCanvasElement): Promise<void>;
}

/** Reads only: nothing here saves, renames or removes. */
export function createSavedCharacters(
  open?: () => Promise<CharacterLibrary>,
): SavedCharacters {
  const opened = createDeviceLibrary(open);
  const picturesOf = async (id: string): Promise<SavedPictures> => {
    const { frames, bottom } = await (await opened()).files(id);
    return { frames, ...(bottom && { bottom }) };
  };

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
    picturesOf,
    actionOf: async (id, i) => (await opened()).action(id, i),
    leftOutOf: async (id, index) => (await opened()).leftOut(id, index),
    async paintFace(id, face) {
      const painted = characterOf(id);
      if (painted !== undefined) {
        const { pictures, layout } = painted.paint();
        const { idle } = pictures;
        paint(face, idle, faceBoxOf(pixelsOf(idle), layout));
        return;
      }
      const idle = await idleOf((await picturesOf(id)).frames);
      const box = idle && faceBoxIn(pixelsOf(idle));
      if (idle && box) paint(face, idle, box);
    },
  };
}
