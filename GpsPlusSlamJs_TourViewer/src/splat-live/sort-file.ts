/**
 * Tells what kind of zip a person chose, from its list of entries alone: a
 * recording, a saved splat, or why it is neither.
 *
 * @see sort-file.ts.md
 */

import { ArchiveLimitError } from "gps-plus-slam-app-framework/storage";
import {
  isActionEntryName,
  RECORDING_DIRECTORY_LIMITS,
} from "gps-plus-slam-app-framework/storage/zip-reader";

import { startsAsZip } from "../splat-view/read-splat-package.js";
import { PACKAGE_MANIFEST } from "../splat-view/splat-package-format.js";
import { withZipBlobDirectory } from "../zip-blob.js";

/** `neither`: a file that is no zip, or a zip of something else. `damaged`: a
 *  zip whose end is missing, and its list with it. */
export type BadFile = "neither" | "damaged" | "unreadable" | "too-large";
export type FileKind = "recording" | "saved" | BadFile;

/** Never rejects. Reads the list only, never a photo or a splat. */
export async function sortFile(file: Blob): Promise<FileKind> {
  try {
    return await withZipBlobDirectory(
      file,
      ({ names }): Promise<FileKind> => {
        const kind = names.includes(PACKAGE_MANIFEST)
          ? "saved"
          : names.some(isActionEntryName)
            ? "recording"
            : "neither";
        return Promise.resolve(kind);
      },
      // Of the two kinds a recording has the longer list.
      RECORDING_DIRECTORY_LIMITS,
    );
  } catch (error) {
    if (error instanceof ArchiveLimitError) return "too-large";
    if (error instanceof DOMException) return "unreadable";
    return (await startsAsZip(file)) ? "damaged" : "neither";
  }
}
