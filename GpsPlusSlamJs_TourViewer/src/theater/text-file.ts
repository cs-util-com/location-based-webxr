/**
 * The text in a file that somebody chose.
 *
 * Sidecar: `text-file.ts.md`.
 */

import { MOST_CHARACTERS } from "./script-text";

/** A letter takes at most so many bytes. */
const WIDEST = 4;

function decoded(bytes: Uint8Array): string {
  const [a, b] = bytes;
  if (a === 0xff && b === 0xfe)
    return new TextDecoder("utf-16le").decode(bytes);
  if (a === 0xfe && b === 0xff)
    return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // What older programs write; any bytes are a text in it.
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** The text of `file`. Rejects with an `Error` whose words can be shown, and
 *  as the browser does when it cannot read it. */
export async function textInFile(file: Blob): Promise<string> {
  if (file.size > WIDEST * MOST_CHARACTERS) {
    throw new Error("This file is too long for a play. Nothing was opened.");
  }
  const text = decoded(new Uint8Array(await file.arrayBuffer()));
  if (text.includes("\0")) {
    throw new Error("This is no plain text. Save it as a .txt file first.");
  }
  if (text.trim() === "") throw new Error("There is nothing in this file.");
  return text;
}
