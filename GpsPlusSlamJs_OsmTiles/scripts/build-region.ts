/**
 * Builds every tile of a region from a local Overpass server into a folder.
 * Resumable: a tile the folder's manifest names is not built again.
 *
 * @see build-region.ts.md
 */

import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { parsePoly, regionCells } from "./region-cells";
import {
  readManifest,
  saveNotKept,
  saveTile,
  trimCutLine,
  type ManifestEntry,
} from "./region-store";
import { buildRegionTile, type RegionTileDeps } from "./region-tile";

/** Asks of one cell before it counts as failed. */
const ATTEMPTS = 3;

/** Median, 95th percentile, worst and sum, by the nearest-rank rule. */
export function spread(values: readonly number[]): {
  readonly median: number;
  readonly p95: number;
  readonly worst: number;
  readonly sum: number;
} {
  const sorted = [...values].sort((a, b) => a - b);
  const rank = (share: number): number =>
    sorted[Math.max(0, Math.ceil(share * sorted.length) - 1)] ?? 0;
  return {
    median: rank(0.5),
    p95: rank(0.95),
    worst: rank(1),
    sum: sorted.reduce((total, value) => total + value, 0),
  };
}

export interface BuildResult {
  readonly built: number;
  /** Tiles without elements, kept or not. */
  readonly empty: number;
  readonly failures: readonly { cell: string; reason: string }[];
}

/**
 * Builds `cells` into `folder`, `parallel` at a time, each asked up to three
 * times. A failed cell is reported and the others go on. A tile without
 * elements fails too, unless `allowEmpty`: it is what a database of another
 * region, or an empty one, answers for every cell. The folder records it
 * either way, for the upload.
 */
export async function buildCells(
  cells: readonly string[],
  folder: string,
  parallel: number,
  deps: RegionTileDeps,
  options: {
    readonly allowEmpty?: boolean;
    readonly onTile?: (built: number, total: number) => void;
  } = {},
): Promise<BuildResult> {
  trimCutLine(folder);
  const done = readManifest(folder);
  const todo = cells.filter((cell) => !done.has(cell));
  const failures: { cell: string; reason: string }[] = [];
  let next = 0;
  let built = 0;
  let empty = 0;
  const work = async (): Promise<void> => {
    for (;;) {
      const cell = todo[next++];
      if (cell === undefined) return;
      let reason = "";
      for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
        const started = performance.now();
        const tile = await buildRegionTile(cell, deps);
        if ("failed" in tile) {
          reason = tile.failed;
          continue;
        }
        if (tile.empty) {
          empty++;
          if (options.allowEmpty !== true) {
            saveNotKept(folder, cell);
            reason = "no elements";
            break;
          }
        }
        saveTile(folder, cell, tile, Math.round(performance.now() - started));
        reason = "";
        break;
      }
      if (reason === "") {
        built++;
        options.onTile?.(built, todo.length);
      } else failures.push({ cell, reason });
    }
  };
  await Promise.all(Array.from({ length: parallel }, work));
  return { built, empty, failures };
}

function report(entries: readonly ManifestEntry[]): void {
  console.log(
    JSON.stringify({
      tiles: entries.length,
      milliseconds: spread(entries.map((entry) => entry.ms)),
      gzipBytes: spread(entries.map((entry) => entry.bytes)),
      rawBytes: spread(entries.map((entry) => entry.rawBytes)),
      dataTimes: [
        ...new Set(entries.map((e) => e.options.customMetadata?.["osmBase"])),
      ],
    }),
  );
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      poly: { type: "string" },
      out: { type: "string" },
      endpoint: {
        type: "string",
        default: "http://127.0.0.1:12345/api/interpreter",
      },
      parallel: { type: "string", default: "4" },
      cells: { type: "string" },
      "allow-empty": { type: "boolean", default: false },
    },
  });
  const parallel = Number(values.parallel);
  if (
    values.poly === undefined ||
    values.out === undefined ||
    !Number.isInteger(parallel) ||
    parallel < 1
  ) {
    console.error(
      "usage: build-region.ts --poly <file> --out <folder> [--endpoint <url>] [--parallel 4] [--cells <cell,cell>] [--allow-empty]",
    );
    return 2;
  }
  const { hostname } = new URL(values.endpoint);
  if (hostname !== "127.0.0.1" && hostname !== "localhost") {
    console.error("only a server on this computer: never a public one");
    return 2;
  }
  const region = regionCells(parsePoly(readFileSync(values.poly, "utf8")));
  console.log(
    `${region.inside.length} cells inside, ${region.border.length} on the border skipped`,
  );
  const inside = new Set(region.inside);
  const wanted = values.cells?.split(",") ?? region.inside;
  const outside = wanted.filter((cell) => !inside.has(cell));
  if (outside.length > 0) {
    console.error(`not wholly inside the region: ${outside.join(" ")}`);
    return 2;
  }
  const started = performance.now();
  const { built, empty, failures } = await buildCells(
    wanted,
    values.out,
    parallel,
    { endpoint: values.endpoint, fetchImpl: fetch, now: Date.now },
    {
      allowEmpty: values["allow-empty"],
      onTile: (count, total) => {
        if (count % 100 === 0) {
          const seconds = Math.round((performance.now() - started) / 1000);
          console.log(`${count}/${total} in ${seconds} s`);
        }
      },
    },
  );
  for (const { cell, reason } of failures) {
    console.log(`failed ${cell}: ${reason}`);
  }
  const seconds = Math.round((performance.now() - started) / 1000);
  console.log(
    `built ${built}, failed ${failures.length}, without elements ${empty}, in ${seconds} s`,
  );
  if (empty > 0 && !values["allow-empty"]) {
    console.error(
      "Tiles without elements were not kept. Does the server hold this region?\n" +
        "If not, use a new folder after a wrong database: cells it covers in part were kept, and a build with the right one skips them.\n" +
        "If the cells are truly empty (open sea), start again with --allow-empty.",
    );
  }
  report([...readManifest(values.out).values()]);
  return failures.length === 0 ? 0 : 1;
}

if (import.meta.main) process.exitCode = await main();
