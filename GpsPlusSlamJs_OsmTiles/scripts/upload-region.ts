/**
 * Uploads a folder of built tiles to the tile bucket. A dry run unless
 * `--go` is given. It keeps no record of its own: a tile whose stored object
 * is as new is skipped, so a stopped upload is simply started again.
 *
 * @see upload-region.ts.md
 */

import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { OSM_TILES_BASE_URL } from "osm-h3/source/osm-tiles-routes";
import type { TilePutOptions } from "../src/bindings";
import { REFRESH_AGE_MS } from "../src/fill-tile";
import { tileObjectKey } from "../src/tile-cell";
import {
  readDoubts,
  readManifest,
  readTile,
  type FolderDoubts,
  type ManifestEntry,
} from "./region-store";

/** Uploads that fail in a row before the run stops. */
const FAILURES_IN_A_ROW = 5;

/** Cells a refusal names, enough to look at on a map. */
const CELLS_NAMED = 5;

/** What the upload must know of a stored object. */
export interface StoredTile {
  readonly osmBase: string | undefined;
  readonly etag: string;
}

/** Puts only when the stored object is still the one `head` described. */
interface UploadCondition {
  readonly etagMatches?: string;
  readonly etagDoesNotMatch?: string;
}

export interface UploadTarget {
  head(key: string): Promise<StoredTile | null>;
  /** False when the condition no longer held and nothing was written. */
  put(
    key: string,
    bytes: Uint8Array,
    options: TilePutOptions,
    onlyIf: UploadCondition,
  ): Promise<boolean>;
}

/** The slice of an R2 binding the upload uses. */
export interface UploadBucket {
  head(key: string): Promise<{
    readonly etag: string;
    readonly customMetadata?: Record<string, string>;
  } | null>;
  put(
    key: string,
    value: Uint8Array,
    options: TilePutOptions & { readonly onlyIf: UploadCondition },
  ): Promise<object | null>;
}

export interface UploadCounts {
  /** Written, or in a dry run what would be. */
  readonly put: number;
  readonly putBytes: number;
  /** Of those, the ones that replace an older object. */
  readonly replaced: number;
  /** The stored object's data is as new or newer. */
  readonly kept: number;
  /** The stored object names no data time, so it is left alone. */
  readonly unknownAge: number;
  /** Somebody else wrote the object between the look and the put. */
  readonly overtaken: number;
  readonly failed: number;
}

export function bucketTarget(bucket: UploadBucket): UploadTarget {
  return {
    async head(key) {
      const object = await bucket.head(key);
      if (object === null) return null;
      return { osmBase: object.customMetadata?.["osmBase"], etag: object.etag };
    },
    async put(key, bytes, options, onlyIf) {
      return (await bucket.put(key, bytes, { ...options, onlyIf })) !== null;
    },
  };
}

/**
 * Runs `use` with the tile bucket, reached with wrangler's own login; with
 * `remote` false with an empty local one, for tests. Each caller says which:
 * a default would let a test write to the live bucket.
 */
export async function withTileBucket<Bucket, Result>(
  use: (bucket: Bucket) => Promise<Result>,
  { remote }: { readonly remote: boolean },
): Promise<Result> {
  const { getPlatformProxy } = await import("wrangler");
  const proxy = await getPlatformProxy<{ TILES: Bucket }>({
    configPath: fileURLToPath(
      new URL("upload-region.wrangler.toml", import.meta.url),
    ),
    persist: false,
    remoteBindings: remote,
  });
  try {
    return await use(proxy.env.TILES);
  } finally {
    await proxy.dispose();
  }
}

/** The public tile host: it answers what is stored, and can write nothing. */
export function publicTarget(fetchImpl: typeof fetch): UploadTarget {
  return {
    async head(key) {
      const response = await fetchImpl(`${OSM_TILES_BASE_URL}/${key}`, {
        method: "HEAD",
      });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return {
        osmBase: response.headers.get("x-osm-base") ?? undefined,
        etag: response.headers.get("etag") ?? "",
      };
    },
    put: () => Promise.reject(new Error("the public host takes no uploads")),
  };
}

/**
 * Uploads the entries in order, `parallel` at a time, until `limit` tiles
 * were put. Never replaces an object whose data is as new or newer, or of
 * unknown age, and the put itself is conditional on what was seen. Stops
 * early after {@link FAILURES_IN_A_ROW} failures in a row (the login or the
 * network is gone, not one tile). With `go` false nothing is written.
 */
export async function uploadTiles(
  entries: readonly ManifestEntry[],
  read: (entry: ManifestEntry) => Uint8Array,
  target: UploadTarget,
  run: {
    readonly go: boolean;
    readonly limit: number;
    readonly parallel: number;
  },
  say: (line: string) => void = () => undefined,
): Promise<UploadCounts> {
  const counts = {
    put: 0,
    putBytes: 0,
    replaced: 0,
    kept: 0,
    unknownAge: 0,
    overtaken: 0,
    failed: 0,
  };
  let next = 0;
  let started = 0;
  let failedInARow = 0;

  const one = async (entry: ManifestEntry): Promise<void> => {
    const key = tileObjectKey(entry.cell);
    const osmBase = entry.options.customMetadata?.["osmBase"];
    if (osmBase === undefined) throw new Error("built without a data time");
    const stored = await target.head(key);
    if (stored !== null && stored.osmBase === undefined) {
      counts.unknownAge++;
      return;
    }
    // ISO-8601 UTC strings of one format compare correctly as text.
    if (stored?.osmBase !== undefined && stored.osmBase >= osmBase) {
      counts.kept++;
      return;
    }
    // Taken before the first await below, so parallel puts cannot pass it.
    if (started >= run.limit) return;
    started++;
    const bytes = read(entry);
    if (run.go) {
      const onlyIf =
        stored === null
          ? { etagDoesNotMatch: "*" }
          : { etagMatches: stored.etag };
      if (!(await target.put(key, bytes, entry.options, onlyIf))) {
        counts.overtaken++;
        return;
      }
    }
    counts.put++;
    counts.putBytes += bytes.length;
    if (stored !== null) counts.replaced++;
    if (counts.put % 100 === 0) say(`${counts.put} tiles`);
  };

  const work = async (): Promise<void> => {
    while (started < run.limit && failedInARow < FAILURES_IN_A_ROW) {
      const entry = entries[next++];
      if (entry === undefined) return;
      try {
        await one(entry);
        failedInARow = 0;
      } catch (error) {
        counts.failed++;
        failedInARow++;
        say(`failed ${entry.cell}: ${String(error)}`);
      }
    }
  };
  await Promise.all(Array.from({ length: run.parallel }, work));
  return counts;
}

/**
 * Why a folder must not be uploaded without a person's word, or undefined.
 * A database that does not hold the whole region answers some cells empty and
 * cuts others. A cut tile looks whole, so the empty cells are the only sign.
 */
export function uploadRefusal(doubts: FolderDoubts): string | undefined {
  const { withoutElements, unrecorded } = doubts;
  const reasons: string[] = [];
  if (withoutElements.size > 0) {
    const named = [...withoutElements].slice(0, CELLS_NAMED).join(" ");
    reasons.push(
      `${withoutElements.size} cells came back without elements in a build of this folder, for example ${named}`,
    );
  }
  if (unrecorded > 0) {
    reasons.push(
      `${unrecorded} tiles are from an older build that did not record whether cells came back without elements`,
    );
  }
  if (reasons.length === 0) return undefined;
  return (
    `Refused: ${reasons.join("; ")}.\n` +
    "A database that does not hold the whole region also cuts tiles that look whole. If one was used, build into a new folder.\n" +
    "If every build of this folder asked the right database, so that empty cells are truly empty (open sea), add --every-build-had-the-right-database."
  );
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      tiles: { type: "string" },
      go: { type: "boolean", default: false },
      limit: { type: "string" },
      parallel: { type: "string", default: "8" },
      "every-build-had-the-right-database": { type: "boolean", default: false },
    },
  });
  const { tiles, go } = values;
  const limit = values.limit === undefined ? undefined : Number(values.limit);
  const parallel = Number(values.parallel);
  if (
    tiles === undefined ||
    (go && limit === undefined) ||
    (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) ||
    !Number.isInteger(parallel) ||
    parallel < 1
  ) {
    console.error(
      "usage: upload-region.ts --tiles <folder> [--limit <tiles>] [--parallel 8] [--go] [--every-build-had-the-right-database]\n" +
        "Without --go nothing is written; with it --limit is required.",
    );
    return 2;
  }
  const refusal = values["every-build-had-the-right-database"]
    ? undefined
    : uploadRefusal(readDoubts(tiles));
  if (refusal !== undefined) {
    console.error(refusal);
    return 2;
  }
  const entries = [...readManifest(tiles).values()];
  const old = entries.filter(
    ({ options }) =>
      Date.now() - Date.parse(options.customMetadata?.["osmBase"] ?? "") >=
      REFRESH_AGE_MS,
  ).length;
  if (old > 0) {
    console.warn(
      `${old} tiles are old enough that each visit asks for a refresh`,
    );
  }
  const run = { go, limit: limit ?? Number.POSITIVE_INFINITY, parallel };
  const upload = (target: UploadTarget): Promise<UploadCounts> =>
    uploadTiles(entries, (e) => readTile(tiles, e), target, run, console.log);
  const counts = go
    ? await withTileBucket(
        (bucket: UploadBucket) => upload(bucketTarget(bucket)),
        { remote: true },
      )
    : await upload(publicTarget(fetch));
  console.log(
    `${go ? "UPLOADED" : "DRY RUN, nothing written"}: ${JSON.stringify({ built: entries.length, ...counts })}`,
  );
  return counts.failed === 0 ? 0 : 1;
}

if (import.meta.main) process.exitCode = await main();
