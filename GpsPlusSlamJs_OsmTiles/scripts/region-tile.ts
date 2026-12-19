/**
 * One tile built from a local Overpass server: the Worker's own fill, run
 * against an empty in-memory bucket, so the query, the checks, the limits,
 * the key and the metadata are the Worker's and not a copy of them.
 *
 * @see region-tile.ts.md
 */

import { gzipSync } from "node:zlib";
import type {
  TileBucket,
  TileObjectBody,
  TilePutOptions,
} from "../src/bindings";
import { fillTile } from "../src/fill-tile";
import { checkOverpassBody } from "../src/overpass-body-check";
import { tileObjectKey } from "../src/tile-cell";

/** The stored object's custom metadata that says it came from this build. */
const REGION_BUILD_ENDPOINT = "region-build";

export interface BuiltTile {
  readonly key: string;
  readonly bytes: Uint8Array;
  readonly options: TilePutOptions;
  readonly rawBytes: number;
  /** The answer is valid and holds no element. */
  readonly empty: boolean;
}

/** An empty answer is its short preamble and then this. */
const NO_ELEMENTS = /"elements":\s*\[\s*\]/;
const EMPTY_ANSWER_MAX_BYTES = 4096;

export interface RegionTileDeps {
  readonly endpoint: string;
  readonly fetchImpl: typeof fetch;
  readonly now: () => number;
}

/** A bucket that is empty and keeps only what is put under `key`. */
function catchPut(key: string): {
  readonly bucket: TileBucket;
  readonly caught: () => { bytes: Uint8Array; options: TilePutOptions } | null;
} {
  let caught: { bytes: Uint8Array; options: TilePutOptions } | null = null;
  const bucket: TileBucket = {
    head: () => Promise.resolve(null),
    get: () => Promise.resolve<TileObjectBody | null>(null),
    put: (at, value, options = {}) => {
      if (at === key) caught = { bytes: value as Uint8Array, options };
      return Promise.resolve();
    },
    delete: () => Promise.resolve(),
    list: () => Promise.resolve({ objects: [], truncated: false }),
  };
  return { bucket, caught: () => caught };
}

/**
 * Builds the tile of `cell`, or names why not (the failed attempt's result
 * from the Worker's fill, with the HTTP status when there was one).
 *
 * The local server is asked for the plain answer, so the whole of it is
 * checked here, its end included; the fill alone checks only the start of a
 * gzip answer. A bad answer is handed on as it came and the fill refuses it.
 */
export async function buildRegionTile(
  cell: string,
  deps: RegionTileDeps,
): Promise<BuiltTile | { readonly failed: string }> {
  const key = tileObjectKey(cell);
  const { bucket, caught } = catchPut(key);
  // One reading for both checks, so that they cannot disagree on a data time.
  const at = deps.now();
  let empty = false;
  const fetchChecked = async (
    url: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> => {
    const headers = new Headers(init?.headers);
    headers.set("Accept-Encoding", "identity");
    const response = await deps.fetchImpl(url, { ...init, headers });
    if (response.status !== 200) return response;
    const raw = new Uint8Array(await response.arrayBuffer());
    if (!checkOverpassBody(raw, at).ok) return new Response(raw);
    empty =
      raw.length <= EMPTY_ANSWER_MAX_BYTES &&
      NO_ELEMENTS.test(new TextDecoder().decode(raw));
    return new Response(gzipSync(raw, { level: 9 }), {
      headers: { "content-encoding": "gzip" },
    });
  };
  const outcome = await fillTile(
    { cell, kind: "fill", at },
    {
      bucket,
      fetchImpl: fetchChecked as typeof fetch,
      now: () => at,
      userAgent: "osm-tiles region build",
      endpoints: [deps.endpoint],
      dailyUpstreamCap: Number.POSITIVE_INFINITY,
    },
  );
  const tile = caught();
  if (outcome.outcome !== "filled" || tile === null) {
    const last = outcome.attempts.at(-1);
    const status = last?.status === undefined ? "" : ` ${last.status}`;
    return { failed: `${last?.result ?? outcome.outcome}${status}` };
  }
  return {
    key,
    bytes: tile.bytes,
    rawBytes: outcome.rawBytes ?? 0,
    empty,
    options: {
      ...tile.options,
      customMetadata: {
        ...tile.options.customMetadata,
        // What differs from a fill: who answered, that the gzip was made
        // here, and that the end of the answer was checked too.
        endpoint: REGION_BUILD_ENDPOINT,
        storedAs: "build-gzip",
        checked: "full",
      },
    },
  };
}
