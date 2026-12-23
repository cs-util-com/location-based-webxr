import { spawnSync } from "node:child_process";
import { appendFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { getPlatformProxy } from "wrangler";
import type { ManifestEntry } from "./region-store";
import {
  bucketTarget,
  uploadRefusal,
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
  empty: false,
  options: {
    httpMetadata: { contentEncoding: "gzip" },
    customMetadata: { osmBase: BASE },
  },
});
const ENTRIES = CELLS.map(entry);
const keyOf = (cell: string): string => `osm/v3/${cell}.json.gz`;
const read = (): Uint8Array => new Uint8Array([1, 2, 3]);

/** A store that honours the put's condition, as the bucket does. */
function fakeStore(stored: Record<string, StoredTile> = {}) {
  const objects = new Map(Object.entries(stored));
  const puts: string[] = [];
  const target: UploadTarget = {
    head: (key) => Promise.resolve(objects.get(key) ?? null),
    put: (key, _bytes, options, onlyIf) => {
      const etag = objects.get(key)?.etag;
      const { etagMatches, etagDoesNotMatch } = onlyIf ?? {};
      if (etagDoesNotMatch === "*" && etag !== undefined) {
        return Promise.resolve(false);
      }
      if (etagMatches !== undefined && etagMatches !== etag) {
        return Promise.resolve(false);
      }
      puts.push(key);
      objects.set(key, {
        etag: "new",
        osmBase: options.customMetadata?.["osmBase"],
      });
      return Promise.resolve(true);
    },
  };
  return { target, puts, objects };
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

  // The promise that matters most: a fill that lands between the look and the
  // put is newer than what was seen, and must survive.
  it.each([
    ["nothing was there", undefined],
    ["an older tile was there", { etag: "old", osmBase: OLDER }],
  ])("leaves a tile written after the look, when %s", async (_, before) => {
    const key = keyOf(CELLS[0] as string);
    const { target, puts, objects } = fakeStore(
      before === undefined ? {} : { [key]: before },
    );
    const fill = { etag: "fill", osmBase: NEWER };
    const racing: UploadTarget = {
      ...target,
      head: async (at) => {
        const seen = await target.head(at);
        objects.set(at, fill);
        return seen;
      },
    };
    const counts = await uploadTiles(ENTRIES.slice(0, 1), read, racing, run);
    expect(counts).toMatchObject({ overtaken: 1, put: 0, replaced: 0 });
    expect(puts).toEqual([]);
    expect(objects.get(key)).toEqual(fill);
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

const FLAG = "--every-build-had-the-right-database";

describe("uploadRefusal", () => {
  const none = { withoutElements: new Set<string>(), unrecorded: 0 };

  it("lets a folder without doubts through", () => {
    expect(uploadRefusal(none)).toBeUndefined();
  });

  // A wrong database answers some cells empty and cuts others, and only the
  // empty ones can be recognised. Cut tiles must not reach the bucket.
  it("refuses cells without elements, naming some of them and the flag", () => {
    const refusal = uploadRefusal({ ...none, withoutElements: new Set(CELLS) });
    expect(refusal).toContain("3 cells");
    expect(refusal).toContain(CELLS[0]);
    expect(refusal).toContain(FLAG);
  });

  // A folder of an earlier version of the build cannot say whether a cell was
  // empty. Unknown must not pass for good.
  it("refuses tiles whose build recorded nothing about empty cells", () => {
    const refusal = uploadRefusal({ ...none, unrecorded: 2 });
    expect(refusal).toContain("2 tiles");
    expect(refusal).toContain(FLAG);
  });
});

describe("the command", () => {
  // Proves that the refusal is wired in and that the flag is the way through,
  // for a region with open sea. The folder holds no tile, so that the run
  // with the flag has nothing to ask the public host for.
  it("refuses a folder in doubt, and takes it with the flag", () => {
    const folder = mkdtempSync(path.join(tmpdir(), "upload-"));
    try {
      appendFileSync(
        path.join(folder, "manifest.jsonl"),
        `{"notKept":"${CELLS[0]}"}\n`,
      );
      const upload = (...flags: string[]) =>
        spawnSync(
          process.execPath,
          [
            ...["--import", new URL("ts-resolve.mjs", import.meta.url).href],
            fileURLToPath(new URL("upload-region.ts", import.meta.url)),
            ...["--tiles", folder, ...flags],
          ],
          { encoding: "utf8" },
        );
      const refused = upload();
      expect(refused.stderr).toContain(FLAG);
      expect(refused.stdout).toBe("");
      expect(refused.status).toBe(2);
      const taken = upload(FLAG);
      expect(taken.stdout).toContain('DRY RUN, nothing written: {"built":0');
      expect(taken.status).toBe(0);
    } finally {
      rmSync(folder, { recursive: true });
    }
  }, 30_000);
});

describe("bucketTarget", () => {
  // Against wrangler's local bucket, not a fake: the conditions are R2's own
  // semantics (the unquoted etag, `*` for "no object yet"). The key is none
  // the Worker serves, should the bucket ever not be the local one.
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
      const key = "upload-region-test/tile";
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
