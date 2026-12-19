/**
 * Compares built tiles with the ones the tile host serves, element by
 * element, to show that a local build answers what the public servers do.
 *
 * @see compare-tiles.ts.md
 */

import { gunzipSync } from "node:zlib";
import { parseArgs } from "node:util";
import { OSM_TILES_BASE_URL } from "osm-h3/source/osm-tiles-routes";
import { tileObjectKey } from "../src/tile-cell";
import { readManifest, readTile } from "./region-store";

/** What the comparison reads of an Overpass element. */
interface Element {
  readonly type: string;
  readonly id: number;
  readonly [part: string]: unknown;
}

export interface TileDiff {
  /** Elements in both, equal in every part. */
  readonly equal: number;
  readonly onlyBuilt: readonly string[];
  readonly onlyStored: readonly string[];
  /** Elements in both that differ, with the names of the parts that do. */
  readonly changed: readonly { id: string; parts: readonly string[] }[];
}

function byId(elements: readonly Element[]): Map<string, Element> {
  return new Map(elements.map((e) => [`${e.type}/${e.id}`, e]));
}

/** Compares two answers as sets of elements; their order does not count. */
export function diffElements(
  built: readonly Element[],
  stored: readonly Element[],
): TileDiff {
  const ours = byId(built);
  const theirs = byId(stored);
  const changed: { id: string; parts: string[] }[] = [];
  let equal = 0;
  for (const [id, element] of ours) {
    const other = theirs.get(id);
    if (other === undefined) continue;
    const parts = [
      ...new Set([...Object.keys(element), ...Object.keys(other)]),
    ].filter(
      (part) => JSON.stringify(element[part]) !== JSON.stringify(other[part]),
    );
    if (parts.length === 0) equal++;
    else changed.push({ id, parts });
  }
  return {
    equal,
    onlyBuilt: [...ours.keys()].filter((id) => !theirs.has(id)),
    onlyStored: [...theirs.keys()].filter((id) => !ours.has(id)),
    changed,
  };
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: { tiles: { type: "string" }, cells: { type: "string" } },
  });
  if (values.tiles === undefined || values.cells === undefined) {
    console.error(
      "usage: compare-tiles.ts --tiles <folder> --cells <cell,cell>",
    );
    return 2;
  }
  const manifest = readManifest(values.tiles);
  for (const cell of values.cells.split(",")) {
    const entry = manifest.get(cell);
    const answer = await fetch(`${OSM_TILES_BASE_URL}/${tileObjectKey(cell)}`);
    if (entry === undefined || !answer.ok) {
      console.log(
        JSON.stringify({
          cell,
          built: entry !== undefined,
          stored: answer.status,
        }),
      );
      continue;
    }
    const bytes = gunzipSync(readTile(values.tiles, entry));
    const built = JSON.parse(bytes.toString("utf8")) as {
      elements: Element[];
    };
    const stored = (await answer.json()) as { elements: Element[] };
    console.log(
      JSON.stringify({
        cell,
        builtBase: entry.options.customMetadata?.["osmBase"],
        storedBase: answer.headers.get("x-osm-base"),
        ...diffElements(built.elements, stored.elements),
      }),
    );
  }
  return 0;
}

if (import.meta.main) process.exitCode = await main();
