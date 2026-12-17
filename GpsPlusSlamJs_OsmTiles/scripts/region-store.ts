/**
 * The built tiles on disk: one file per tile under its storage key, and a
 * manifest line per tile with the metadata the upload needs.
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
  readonly options: TilePutOptions;
}

const MANIFEST = "manifest.jsonl";

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/**
 * The tiles built so far, by cell. A last line cut by a killed run is
 * dropped (that tile is built again); a damaged line elsewhere throws.
 */
export function readManifest(folder: string): Map<string, ManifestEntry> {
  const file = path.join(folder, MANIFEST);
  const entries = new Map<string, ManifestEntry>();
  if (!existsSync(file)) return entries;
  const text = readFileSync(file, "utf8");
  const lines = text.split("\n");
  // What follows the last newline is empty, or a line that was cut.
  const cut = lines.pop() ?? "";
  if (cut !== "") writeFileSync(file, text.slice(0, -cut.length));
  for (const line of lines) {
    const entry = JSON.parse(line) as ManifestEntry;
    if (parseTileCell(entry.cell) === undefined) {
      throw new Error(`${file}: not a tile cell: ${entry.cell}`);
    }
    entries.set(entry.cell, entry);
  }
  return entries;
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
    options: tile.options,
  };
  appendFileSync(path.join(folder, MANIFEST), `${JSON.stringify(entry)}\n`);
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
