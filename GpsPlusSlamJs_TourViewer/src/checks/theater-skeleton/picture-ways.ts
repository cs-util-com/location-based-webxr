/**
 * The ways a picture comes to the page: a file that is chosen, a paste, a drop.
 *
 * Sidecar: `picture-ways.ts.md`.
 */

import {
  PASTED_TEXT,
  pictureInClipboard,
  pictureInPaste,
} from "../../characters/clipboard-picture";
import { busy } from "../../characters/busy-and-undo";
import { elementIn } from "../../theater/page-elements";
import { pastedFile } from "./picture-figures";

const holdsFiles = ({ dataTransfer }: DragEvent): boolean =>
  dataTransfer?.types.includes("Files") ?? false;

/** `open` takes whatever a person brings: a picture, or the file of a
 *  character. */
export function listenForPictures(
  root: Document,
  {
    open,
    say,
  }: {
    readonly open: (files: readonly File[]) => void;
    readonly say: (words: string, isError?: boolean) => void;
  },
): { readonly chooseFile: () => void } {
  const picked = elementIn<HTMLInputElement>(root, "#file");
  const chooseFile = (): void => picked.click();
  for (const id of ["#open-file", "#open-made"]) {
    elementIn(root, id).addEventListener("click", chooseFile);
  }
  picked.addEventListener("change", () => {
    const file = picked.files?.[0];
    picked.value = "";
    if (file !== undefined) open([file]);
  });

  for (const id of ["#paste", "#paste-made"]) {
    const paste = elementIn<HTMLButtonElement>(root, id);
    paste.addEventListener("click", () => void pasteBy(paste));
  }
  const pasteBy = (paste: HTMLButtonElement): Promise<void> =>
    busy(paste, "Reading the clipboard…", async () => {
      try {
        open([pastedFile(await pictureInClipboard())]);
      } catch (e) {
        say(e instanceof Error ? e.message : String(e), true);
      }
    });
  root.addEventListener("paste", (event) => {
    const picture = pictureInPaste(event);
    if (picture === "for a field") return;
    if (picture === null) {
      say(PASTED_TEXT, true);
      return;
    }
    event.preventDefault();
    open([pastedFile(picture)]);
  });

  /** Without this the browser would leave the page for the picture. */
  const mark = (isOver: boolean) => (event: DragEvent) => {
    if (!holdsFiles(event)) return;
    event.preventDefault();
    root.body.toggleAttribute("data-drop", isOver);
  };
  root.addEventListener("dragover", mark(true));
  root.addEventListener("dragleave", mark(false));
  root.addEventListener("drop", (event) => {
    mark(false)(event);
    const files = Array.from(event.dataTransfer?.files ?? []);
    if (files.length > 0) open(files);
  });
  return { chooseFile };
}
