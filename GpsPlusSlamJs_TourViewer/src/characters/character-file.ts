/**
 * A character of the library as one file, given away: shared on a phone when
 * the browser can, else downloaded.
 *
 * @see character-file.ts.md
 */

import { exchangeBytes, exchangeFileName } from "./character-exchange.js";
import {
  actionSizes,
  type CharacterAction,
  type CharacterLibrary,
} from "./character-library.js";
import { stackRows } from "./character-rows.js";

interface MadeFile {
  readonly file: File;
  /** The record tells of a lower row whose picture is gone. */
  readonly isRowLost: boolean;
}

/** The exchange file with all that the library has of the character. */
export async function characterFile(
  lib: Pick<CharacterLibrary, "files" | "action">,
  id: string,
): Promise<MadeFile> {
  const { record, frames, bottom, skeleton } = await lib.files(id);
  const actions: (CharacterAction | null)[] = [];
  for (const i of (record.actions ?? []).keys()) {
    actions.push(await lib.action(id, i));
  }
  // The record of the file tells of those that are there.
  const { actions: _told, ...told } = record;
  const drawn = actionSizes(actions);
  const picture =
    bottom || drawn.actions
      ? await stackRows(
          frames,
          bottom?.picture,
          drawn.actions && actions,
          bottom?.sizes,
        )
      : frames;
  const bytes = exchangeBytes(
    new Uint8Array(await picture.arrayBuffer()),
    { ...told, ...drawn },
    skeleton,
  );
  return {
    file: new File([bytes as BlobPart], exchangeFileName(record.name), {
      type: "image/png",
    }),
    isRowLost: record.bottomRow !== undefined && !bottom,
  };
}

/** Whether it was handed over: false when the person closed the share sheet. */
async function handOver(file: File): Promise<boolean> {
  if (
    matchMedia("(pointer: coarse)").matches &&
    navigator.canShare?.({ files: [file] })
  ) {
    try {
      await navigator.share({ files: [file] });
      return true;
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return false;
    }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return true;
}

/** Gives the file of a character away and says so. Never rejects. */
export async function giveCharacterFile(
  library: () => Promise<Pick<CharacterLibrary, "files" | "action">>,
  { libraryId, name }: { readonly libraryId: string; readonly name: string },
  toast: (message: string, error?: boolean) => void,
): Promise<void> {
  try {
    const { file, isRowLost } = await characterFile(await library(), libraryId);
    if (!(await handOver(file))) return;
    if (isRowLost) {
      toast(
        `Only the upper four poses of ${name} are in the file: its lower row is missing on this device.`,
        true,
      );
      return;
    }
    toast(
      `${name} saved as a file. Send it as a file, not as a photo, so it keeps its see-through background.`,
    );
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    toast(`The file could not be made: ${reason}`, true);
  }
}
