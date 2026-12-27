/**
 * The built tiles on disk: one file per tile under its storage key, and a
 * manifest line per tile with the metadata the upload needs, and per cell
 * whose answer had no elements and was not kept.
 *
 * @see region-store.ts.md
 */

import { createHash } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import type { TilePutOptions } from "../src/bindings";
import { parseTileCell, tileObjectKey } from "../src/tile-cell";
import type { BuiltTile } from "./region-tile";

export interface ManifestEntry {
  readonly cell: string;
  readonly bytes: number;
  readonly rawBytes: number;
  /** Wall time of the query, the checks and the gzip. */
  readonly ms: number;
  readonly sha256: string;
  /** The answer had no elements. Absent in a line of an older build. */
  readonly empty?: boolean;
  readonly options: TilePutOptions;
}

/** The manifest's line for a cell without elements that was not kept. */
interface NotKeptLine {
  readonly notKept: string;
}

/** What speaks against the database a folder was built from. */
export interface FolderDoubts {
  /** Cells that any build of the folder got without elements, kept or not. */
  readonly withoutElements: ReadonlySet<string>;
  /** Tiles of an older build, which did not record whether they were empty. */
  readonly unrecorded: number;
}

const MANIFEST = "manifest.jsonl";

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/**
 * Removes a last line that a killed run left cut, so that the next line does
 * not join it. Only for the build: it is the folder's one writer.
 */
export function trimCutLine(folder: string): void {
  const file = path.join(folder, MANIFEST);
  if (!existsSync(file)) return;
  const bytes = readFileSync(file);
  // Cut in place: writing the file anew would empty it first.
  const whole = bytes.lastIndexOf("\n") + 1;
  if (whole < bytes.length) truncateSync(file, whole);
}

/**
 * Every line of the manifest. Changes nothing, so it is safe while a build
 * runs: a last line without its end is ignored. A damaged line elsewhere
 * throws.
 */
function readLines(folder: string): (ManifestEntry | NotKeptLine)[] {
  const file = path.join(folder, MANIFEST);
  if (!existsSync(file)) return [];
  // What follows the last newline is empty, or a line without its end.
  const whole = readFileSync(file, "utf8").split("\n").slice(0, -1);
  return whole.map((text) => {
    const line = JSON.parse(text) as ManifestEntry | NotKeptLine;
    const cell = "notKept" in line ? line.notKept : line.cell;
    if (parseTileCell(cell) === undefined) {
      throw new Error(`${file}: not a tile cell: ${cell}`);
    }
    return line;
  });
}

/** The tiles built so far, by cell. Safe while a build runs. */
export function readManifest(folder: string): Map<string, ManifestEntry> {
  const entries = new Map<string, ManifestEntry>();
  for (const line of readLines(folder)) {
    if (!("notKept" in line)) entries.set(line.cell, line);
  }
  return entries;
}

/**
 * What the folder's builds, all of them and not only the last, recorded
 * against their database: a later build with the right one skips the tiles
 * an earlier one cut, so it must not clear the record.
 */
export function readDoubts(folder: string): FolderDoubts {
  const withoutElements = new Set<string>();
  let unrecorded = 0;
  for (const line of readLines(folder)) {
    if ("notKept" in line) withoutElements.add(line.notKept);
    else if (line.empty === undefined) unrecorded++;
    else if (line.empty) withoutElements.add(line.cell);
  }
  return { withoutElements, unrecorded };
}

function appendLine(folder: string, line: ManifestEntry | NotKeptLine): void {
  appendFileSync(path.join(folder, MANIFEST), `${JSON.stringify(line)}\n`);
}

/** Records that `cell` came back without elements and was not kept. */
export function saveNotKept(folder: string, cell: string): void {
  mkdirSync(folder, { recursive: true });
  appendLine(folder, { notKept: cell });
}

/** Writes the file first and its manifest line second, so a line is proof. */
export function saveTile(
  folder: string,
  cell: string,
  tile: BuiltTile,
  ms: number,
): ManifestEntry {
  const file = path.join(folder, tile.key);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(`${file}.part`, tile.bytes);
  renameSync(`${file}.part`, file);
  const entry: ManifestEntry = {
    cell,
    bytes: tile.bytes.length,
    rawBytes: tile.rawBytes,
    ms,
    sha256: sha256(tile.bytes),
    empty: tile.empty,
    options: tile.options,
  };
  appendLine(folder, entry);
  return entry;
}

/** The tile's bytes; throws when they are not the ones the manifest names. */
export function readTile(folder: string, entry: ManifestEntry): Uint8Array {
  const bytes = readFileSync(path.join(folder, tileObjectKey(entry.cell)));
  if (sha256(bytes) !== entry.sha256) {
    throw new Error(`${entry.cell}: the file is not the one that was built`);
  }
  return bytes;
}
