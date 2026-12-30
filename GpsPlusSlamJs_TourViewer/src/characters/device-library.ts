/**
 * The character library of this device, opened when it is first needed.
 *
 * @see device-library.ts.md
 */

import {
  type CharacterLibrary,
  createCharacterLibrary,
} from "./character-library.js";
import { opfsLibraryStore } from "./opfs-library-store.js";

/** Rejects, with words to show, when the browser keeps none for the page. One
 *  that could not be opened is asked for again the next time. */
export function createDeviceLibrary(
  open: () => Promise<CharacterLibrary> = async () =>
    createCharacterLibrary(await opfsLibraryStore()),
): () => Promise<CharacterLibrary> {
  let library: Promise<CharacterLibrary> | null = null;
  return () =>
    (library ??= open().catch((e: unknown) => {
      library = null;
      throw e;
    }));
}
