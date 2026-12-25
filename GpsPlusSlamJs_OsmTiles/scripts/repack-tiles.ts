/**
 * Makes the brotli twins of given tiles: reads each stored tile, packs its
 * content with brotli at the highest level, checks the result byte by byte,
 * and stores it beside the tile. A dry run unless `--apply` is given.
 *
 * @see repack-tiles.ts.md
 */

import { parseArgs, promisify } from "node:util";
import { brotliCompress, brotliDecompress, constants, gunzip } from "node:zlib";
import type { TileObjectHead, TilePutOptions } from "../src/bindings";
import { isTwinOf, twinObjectKey } from "../src/brotli-twin";
import { checkOverpassBody } from "../src/overpass-body-check";
import { parseTileCell, tileObjectKey } from "../src/tile-cell";
import { withTileBucket } from "./upload-region";

/** The slice of an R2 binding the repack uses. */
export interface RepackBucket {
  head(key: string): Promise<TileObjectHead | null>;
  get(
    key: string,
  ): Promise<(TileObjectHead & { arrayBuffer(): Promise<ArrayBuffer> }) | null>;
  put(
    key: string,
    value: Uint8Array,
    options: TilePutOptions,
  ): Promise<unknown>;
}

export interface RepackCounts {
  /** Twins written, or in a dry run what would be. */
  readonly written: number;
  /** Bytes of the tiles those twins were made from, as stored. */
  readonly storedBytes: number;
  readonly twinBytes: number;
  /** Tiles whose twin was made from the file that is stored now. */
  readonly current: number;
  readonly missing: number;
  readonly notSmaller: number;
  /** Tiles that are no complete answer; a report deletes those. */
  readonly refused: number;
  /** Tiles that were replaced while their twin was made. */
  readonly overtaken: number;
  readonly failed: number;
}

/** Brotli at its highest level, with a window a whole tile fits into. */
function pack(raw: Buffer): Promise<Buffer> {
  return promisify(brotliCompress)(raw, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY,
      [constants.BROTLI_PARAM_LGWIN]: constants.BROTLI_MAX_WINDOW_BITS,
      [constants.BROTLI_PARAM_SIZE_HINT]: raw.length,
    },
  });
}

/**
 * Makes the twins of `cells`, `parallel` at a time. A tile whose twin is up
 * to date is skipped, so a stopped run is simply started again. A failed
 * tile does not stop the others, and is named by its place in the list only.
 */
export async function repackTiles(
  cells: readonly string[],
  bucket: RepackBucket,
  run: { readonly apply: boolean; readonly parallel: number },
  say: (line: string) => void = () => undefined,
  packer = pack,
): Promise<RepackCounts> {
  const counts = {
    written: 0,
    storedBytes: 0,
    twinBytes: 0,
    current: 0,
    missing: 0,
    notSmaller: 0,
    refused: 0,
    overtaken: 0,
    failed: 0,
  };

  const one = async (cell: string): Promise<void> => {
    const key = tileObjectKey(cell);
    const [head, old] = await Promise.all([
      bucket.head(key),
      bucket.head(twinObjectKey(cell)),
    ]);
    if (head !== null && old !== null && isTwinOf(old, head)) {
      counts.current++;
      return;
    }
    const tile = head === null ? null : await bucket.get(key);
    if (tile === null) {
      counts.missing++;
      return;
    }
    const stored = Buffer.from(await tile.arrayBuffer());
    const gzip = tile.httpMetadata?.contentEncoding === "gzip";
    const raw = gzip ? await promisify(gunzip)(stored) : stored;
    if (!checkOverpassBody(raw).ok) {
      counts.refused++;
      return;
    }
    const packed = await packer(raw);
    if (!(await promisify(brotliDecompress)(packed)).equals(raw)) {
      throw new Error("the packed bytes do not unpack to the tile");
    }
    if (packed.length >= stored.length) {
      counts.notSmaller++;
      return;
    }
    // The Worker compares the ETags too, so this only saves a useless write.
    if ((await bucket.head(key))?.httpEtag !== tile.httpEtag) {
      counts.overtaken++;
      return;
    }
    if (run.apply) {
      await bucket.put(twinObjectKey(cell), packed, {
        httpMetadata: { ...tile.httpMetadata, contentEncoding: "br" },
        customMetadata: {
          ...tile.customMetadata,
          storedAs: "br",
          sourceEtag: tile.httpEtag,
        },
      });
    }
    counts.written++;
    counts.storedBytes += stored.length;
    counts.twinBytes += packed.length;
  };

  let next = 0;
  const work = async (): Promise<void> => {
    while (next < cells.length) {
      const at = next++;
      try {
        await one(cells[at] as string);
      } catch (error) {
        counts.failed++;
        say(`failed, number ${at + 1} of the list: ${String(error)}`);
      }
    }
  };
  await Promise.all(Array.from({ length: run.parallel }, work));
  return counts;
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      cells: { type: "string", default: "" },
      apply: { type: "boolean", default: false },
      parallel: { type: "string", default: "4" },
    },
  });
  const { apply } = values;
  const cells = [...new Set(values.cells.trim().split(","))];
  const parallel = Number(values.parallel);
  if (
    cells.some((cell) => parseTileCell(cell) === undefined) ||
    !Number.isInteger(parallel) ||
    parallel < 1
  ) {
    console.error(
      "usage: repack-tiles.ts --cells <cell,cell> [--parallel 4] [--apply]\n" +
        "Without --apply nothing is written.",
    );
    return 2;
  }
  const counts = await withTileBucket(
    (bucket: RepackBucket) =>
      repackTiles(cells, bucket, { apply, parallel }, console.log),
    { remote: true },
  );
  console.log(
    `${apply ? "WRITTEN" : "DRY RUN, nothing written"}: ${JSON.stringify({ cells: cells.length, ...counts })}`,
  );
  return counts.failed === 0 ? 0 : 1;
}

if (import.meta.main) process.exitCode = await main();
