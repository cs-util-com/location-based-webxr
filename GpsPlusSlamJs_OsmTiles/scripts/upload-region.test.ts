import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { getPlatformProxy } from "wrangler";
import type { ManifestEntry } from "./region-store";
import {
  bucketTarget,
  uploadTiles,
  type StoredTile,
  type UploadBucket,
  type UploadTarget,
} from "./upload-region";

// Why these tests matter: the upload is the one step that changes what every
// client reads. It must write nothing unless told to, never put older data
// over newer, and lose no tile when it is stopped and started again.

const BASE = "2026-12-16T21:21:18Z";
const NEWER = "2026-12-17T00:00:00Z";
const OLDER = "2026-11-01T00:00:00Z";
const CELLS = ["871f8309bffffff", "871f832adffffff", "871f832a5ffffff"];
const entry = (cell: string): ManifestEntry => ({
  cell,
  bytes: 3,
  rawBytes: 3,
  ms: 1,
  sha256: "",
  options: {
    httpMetadata: { contentEncoding: "gzip" },
    customMetadata: { osmBase: BASE },
  },
});
const ENTRIES = CELLS.map(entry);
const keyOf = (cell: string): string => `osm/v3/${cell}.json.gz`;
const read = (): Uint8Array => new Uint8Array([1, 2, 3]);

function fakeStore(stored: Record<string, StoredTile> = {}) {
  const objects = new Map(Object.entries(stored));
  const puts: string[] = [];
  const target: UploadTarget = {
    head: (key) => Promise.resolve(objects.get(key) ?? null),
    put: (key, _bytes, options) => {
      puts.push(key);
      objects.set(key, {
        etag: "new",
        osmBase: options.customMetadata?.["osmBase"],
      });
      return Promise.resolve(true);
    },
  };
  return { target, puts };
}
const run = { go: true, limit: 10, parallel: 2 };

describe("uploadTiles", () => {
  it("writes nothing in a dry run and counts what it would put", async () => {
    const { target, puts } = fakeStore();
    const counts = await uploadTiles(ENTRIES, read, target, {
      ...run,
      go: false,
    });
    expect(puts).toEqual([]);
    expect(counts).toMatchObject({ put: 3, putBytes: 9 });
  });

  it("replaces older data only, never newer, equal or undated data", async () => {
    const { target, puts } = fakeStore({
      [keyOf(CELLS[0] as string)]: { etag: "a", osmBase: OLDER },
      [keyOf(CELLS[1] as string)]: { etag: "b", osmBase: NEWER },
      [keyOf(CELLS[2] as string)]: { etag: "c", osmBase: undefined },
    });
    const counts = await uploadTiles(ENTRIES, read, target, run);
    expect(puts).toEqual([keyOf(CELLS[0] as string)]);
    expect(counts).toMatchObject({
      put: 1,
      replaced: 1,
      kept: 1,
      unknownAge: 1,
    });
  });

  it("stops at the limit, and the next run goes on behind it", async () => {
    const { target, puts } = fakeStore();
    await uploadTiles(ENTRIES, read, target, { ...run, limit: 1 });
    expect(puts.length).toBe(1);
    const counts = await uploadTiles(ENTRIES, read, target, run);
    expect(counts).toMatchObject({ put: 2, kept: 1 });
    expect(new Set(puts).size).toBe(3);
  });

  it("stops after five failures in a row, as when the login is gone", async () => {
    let asked = 0;
    const gone: UploadTarget = {
      head: () => {
        asked++;
        return Promise.reject(new Error("403"));
      },
      put: () => Promise.resolve(true),
    };
    const many = Array.from({ length: 50 }, () => ENTRIES[0] as ManifestEntry);
    const counts = await uploadTiles(many, read, gone, { ...run, parallel: 1 });
    expect(asked).toBe(5);
    expect(counts.failed).toBe(5);
  });
});

describe("bucketTarget", () => {
  // Against wrangler's local bucket, not a fake: the conditions are R2's own
  // semantics (the unquoted etag, `*` for "no object yet").
  it("puts with the metadata, and only over the object that was seen", async () => {
    const proxy = await getPlatformProxy<{ TILES: UploadBucket }>({
      configPath: fileURLToPath(
        new URL("upload-region.wrangler.toml", import.meta.url),
      ),
      persist: false,
      remoteBindings: false,
    });
    try {
      const bucket = proxy.env.TILES;
      const target = bucketTarget(bucket);
      const key = keyOf(CELLS[0] as string);
      const options = entry(CELLS[0] as string).options;
      const none = { etagDoesNotMatch: "*" };
      expect(await target.head(key)).toBeNull();
      expect(await target.put(key, read(), options, none)).toBe(true);
      expect(await target.put(key, read(), options, none)).toBe(false);
      const seen = await target.head(key);
      expect(seen?.osmBase).toBe(BASE);
      expect(await bucket.head(key)).toMatchObject(options);
      const etagMatches = seen?.etag ?? "";
      const other = new Uint8Array([4]);
      expect(await target.put(key, other, options, { etagMatches })).toBe(true);
      expect(await target.put(key, read(), options, { etagMatches })).toBe(
        false,
      );
    } finally {
      await proxy.dispose();
    }
  }, 60_000);
});
