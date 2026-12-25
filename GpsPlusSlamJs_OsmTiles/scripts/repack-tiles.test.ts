import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, brotliDecompressSync, gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { twinObjectKey } from "../src/brotli-twin";
import { handleRequest } from "../src/routes";
import { FakeQueue } from "../src/testing/fake-bindings";
import { tileObjectKey } from "../src/tile-cell";
import { repackTiles, type RepackBucket } from "./repack-tiles";
import { withTileBucket } from "./upload-region";

// Why these tests matter: a twin is served in place of the tile it was made
// from. So it must hold the very same content, name that very tile, and be
// written only when somebody asked for writing.

const CELL = "871f8309bffffff";
const OTHER = "871f832adffffff";
const BASE = "2026-12-16T21:21:18Z";
const body = (elements: number, extra = ""): Buffer =>
  Buffer.from(
    `{\n  "version": 0.6,\n  "osm3s": {\n    "timestamp_osm_base": "${BASE}"\n  },\n  "elements": [\n` +
      Array.from(
        { length: elements },
        (_, i) => `{"type":"node","id":${i * 7919},"lat":47.${i},"lon":8.${i}}`,
      ).join(",\n") +
      `\n\n  ]${extra}\n}\n`,
  );
const options = {
  httpMetadata: {
    contentType: "application/json",
    contentEncoding: "gzip",
    cacheControl: "public, max-age=86400",
  },
  customMetadata: { osmBase: BASE, endpoint: "example.org" },
};

/** Wrangler's own local bucket, empty at the start, never the real one. */
const withLocal = (use: (bucket: RepackBucket) => Promise<void>) =>
  withTileBucket<RepackBucket, void>(use, { remote: false });

const apply = { apply: true, parallel: 2 };
const none = {
  written: 0,
  current: 0,
  missing: 0,
  notSmaller: 0,
  refused: 0,
  overtaken: 0,
  failed: 0,
};

describe("repackTiles", () => {
  it("writes a twin the Worker serves, with the tile's content and metadata", async () => {
    await withLocal(async (bucket) => {
      const raw = body(500);
      const packed = gzipSync(raw, { level: 1 });
      await bucket.put(tileObjectKey(CELL), packed, options);
      const counts = await repackTiles([CELL], bucket, apply);
      expect(counts).toMatchObject({
        ...none,
        written: 1,
        storedBytes: packed.length,
      });
      const twin = await bucket.get(twinObjectKey(CELL));
      const bytes = Buffer.from(await twin!.arrayBuffer());
      expect(counts.twinBytes).toBe(bytes.length);
      expect(brotliDecompressSync(bytes).equals(raw)).toBe(true);
      expect(twin!.httpMetadata).toMatchObject({
        ...options.httpMetadata,
        contentEncoding: "br",
      });
      expect(twin!.customMetadata).toMatchObject(options.customMetadata);
      // The two sides agree on key, metadata and ETag form: the real route
      // picks this twin, and the tile itself is as it was.
      const request = Object.assign(
        new Request(`https://tiles.example/${tileObjectKey(CELL)}`),
        { cf: { clientAcceptEncoding: "br" } },
      );
      const served = await handleRequest(request, {
        env: {
          TILES: bucket as never,
          FILL_QUEUE: new FakeQueue(),
          BROTLI_TWINS: "on",
        },
        now: () => Date.parse(BASE),
        waitUntil: () => undefined,
      });
      expect(served.headers.get("content-encoding")).toBe("br");
      expect(Buffer.from(await served.arrayBuffer()).equals(bytes)).toBe(true);
      const tile = await bucket.get(tileObjectKey(CELL));
      expect(Buffer.from(await tile!.arrayBuffer()).equals(packed)).toBe(true);
    });
  }, 60_000);

  it("writes nothing in a dry run, and says what it would save", async () => {
    await withLocal(async (bucket) => {
      await bucket.put(tileObjectKey(CELL), gzipSync(body(500)), options);
      const counts = await repackTiles([CELL, OTHER], bucket, {
        ...apply,
        apply: false,
      });
      expect(counts).toMatchObject({ ...none, written: 1, missing: 1 });
      expect(counts.twinBytes).toBeLessThan(counts.storedBytes);
      expect(await bucket.head(twinObjectKey(CELL))).toBeNull();
    });
  }, 60_000);

  it("keeps a twin that is up to date, and replaces one of an older tile", async () => {
    await withLocal(async (bucket) => {
      await bucket.put(tileObjectKey(CELL), gzipSync(body(500)), options);
      await repackTiles([CELL], bucket, apply);
      expect(await repackTiles([CELL], bucket, apply)).toMatchObject({
        ...none,
        current: 1,
      });
      await bucket.put(tileObjectKey(CELL), gzipSync(body(600)), options);
      expect(await repackTiles([CELL], bucket, apply)).toMatchObject({
        ...none,
        written: 1,
      });
    });
  }, 60_000);

  it("writes no twin of a tile that changed while it was packed", async () => {
    await withLocal(async (bucket) => {
      const key = tileObjectKey(CELL);
      await bucket.put(key, gzipSync(body(500)), options);
      const racing: RepackBucket = {
        head: (k) => bucket.head(k),
        put: (k, bytes, o) => bucket.put(k, bytes, o),
        get: async (k) => {
          const object = await bucket.get(k);
          await bucket.put(key, gzipSync(body(501)), options);
          return object;
        },
      };
      expect(await repackTiles([CELL], racing, apply)).toMatchObject({
        ...none,
        overtaken: 1,
      });
      expect(await bucket.head(twinObjectKey(CELL))).toBeNull();
    });
  }, 60_000);

  it("leaves a partial tile, a damaged one and one that does not shrink", async () => {
    // Why: a report deletes the first two, and a twin would only be in the
    // way; the third would cost bytes. One bad tile must not end the run.
    await withLocal(async (bucket) => {
      const key = tileObjectKey(CELL);
      const partial = body(50, ',\n  "remark": "runtime error"');
      await bucket.put(key, gzipSync(partial), options);
      expect(await repackTiles([CELL], bucket, apply)).toMatchObject({
        ...none,
        refused: 1,
      });
      await bucket.put(key, gzipSync(body(500)).subarray(0, 300), options);
      const said: string[] = [];
      const say = (line: string) => void said.push(line);
      await bucket.put(tileObjectKey(OTHER), gzipSync(body(9)), options);
      expect(
        await repackTiles([CELL, OTHER], bucket, apply, say),
      ).toMatchObject({ ...none, failed: 1, written: 1 });
      // No output names a cell: together they would list what is stored.
      expect(said.length).toBeGreaterThan(0);
      expect(said.join("\n")).not.toContain(CELL);
      expect(await bucket.head(twinObjectKey(CELL))).toBeNull();
    });
  }, 60_000);

  it("writes no twin of other content, and none that is not smaller", async () => {
    await withLocal(async (bucket) => {
      await bucket.put(tileObjectKey(CELL), gzipSync(body(500)), options);
      const counts = await repackTiles(
        [CELL],
        bucket,
        apply,
        undefined,
        (raw) => Promise.resolve(brotliCompressSync(raw.subarray(1))),
      );
      // The packer above gives sound brotli of other content. Written as a
      // twin it would be served in the tile's place, so it is a failure.
      expect(counts).toMatchObject({ ...none, failed: 1 });
      expect(await bucket.head(twinObjectKey(CELL))).toBeNull();
      await bucket.put(tileObjectKey(CELL), Buffer.from(body(0)), {
        ...options,
        httpMetadata: { contentType: "application/json" },
      });
      const stuffed = await repackTiles(
        [CELL],
        bucket,
        apply,
        undefined,
        (raw) => packBadly(raw),
      );
      expect(stuffed).toMatchObject({ ...none, notSmaller: 1 });
    });
  }, 60_000);
});

/** Valid brotli that is larger than its input: stored, not compressed. */
function packBadly(raw: Buffer): Promise<Buffer> {
  // Uncompressed meta-block (RFC 7932 9.2) of up to 64 KiB, then the end.
  const n = raw.length - 1;
  const bits = (n << 4) | (1 << 20);
  const head = Buffer.from([bits & 255, (bits >> 8) & 255, (bits >> 16) & 255]);
  return Promise.resolve(Buffer.concat([head, raw, Buffer.from([3])]));
}

describe("the command", () => {
  it("refuses a call without cells or with a value that is no cell", () => {
    const run = (...args: string[]) =>
      spawnSync(
        process.execPath,
        [
          ...["--import", new URL("ts-resolve.mjs", import.meta.url).href],
          fileURLToPath(new URL("repack-tiles.ts", import.meta.url)),
          ...args,
        ],
        { encoding: "utf8" },
      );
    for (const args of [[], ["--cells", "nonsense"], ["--cells", ""]]) {
      const { status, stderr } = run(...args);
      expect(stderr).toContain("usage:");
      expect(status).toBe(2);
    }
  }, 30_000);
});
