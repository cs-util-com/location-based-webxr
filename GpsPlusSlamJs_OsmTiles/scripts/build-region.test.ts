import {
  appendFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildCells, spread } from "./build-region";
import { readManifest, readTile } from "./region-store";

// Why these tests matter: a region takes hours, so a stopped run must go on
// where it was, and a tile on disk must be provably the one that was built.

const CELLS = ["871f8309bffffff", "871f832adffffff", "871f832a5ffffff"];
const ANSWER =
  '{\n  "osm3s": {\n    "timestamp_osm_base": "2026-12-16T21:21:18Z"\n  },\n  "elements": [\n\n  ]\n}\n';

let folder = "";
beforeEach(() => {
  folder = mkdtempSync(path.join(tmpdir(), "region-"));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

/** A server that answers from `statuses` in turn, then always 200. */
function deps(statuses: number[] = []) {
  let asked = 0;
  const fetchImpl = (() =>
    Promise.resolve(
      new Response(ANSWER, { status: statuses[asked++] ?? 200 }),
    )) as unknown as typeof fetch;
  return {
    deps: { endpoint: "http://127.0.0.1:1/api", fetchImpl, now: Date.now },
    asked: () => asked,
  };
}

describe("buildCells", () => {
  it("goes on where a stopped run was, building again a tile whose line was cut", async () => {
    await buildCells(CELLS.slice(0, 1), folder, 1, deps().deps);
    appendFileSync(path.join(folder, "manifest.jsonl"), '{"cell":"871f83');
    const second = deps();
    const result = await buildCells(CELLS, folder, 2, second.deps);
    expect(result).toEqual({ built: 2, failures: [] });
    expect(second.asked()).toBe(2);
    expect([...readManifest(folder).keys()].sort()).toEqual([...CELLS].sort());
  });

  // An upload or a comparison may look while a build is writing a line. If
  // the look changed the file, it would lose the lines written meanwhile.
  it("reads past a line that is still being written, and leaves it", async () => {
    await buildCells(CELLS.slice(0, 1), folder, 1, deps().deps);
    const file = path.join(folder, "manifest.jsonl");
    appendFileSync(file, '{"cell":"871f83');
    const before = readFileSync(file, "utf8");
    expect([...readManifest(folder).keys()]).toEqual([CELLS[0]]);
    expect(readFileSync(file, "utf8")).toBe(before);
  });

  it("asks a failing cell three times, names it, and builds the others", async () => {
    const server = deps([504, 504, 504, 504]);
    const result = await buildCells(CELLS, folder, 1, server.deps);
    expect(result.built).toBe(2);
    expect(result.failures).toEqual([{ cell: CELLS[0], reason: "status 504" }]);
    expect(server.asked()).toBe(3 + 2 + 1);
  });

  it("refuses to read a tile that is not the built one", async () => {
    await buildCells(CELLS.slice(0, 1), folder, 1, deps().deps);
    const [entry] = [...readManifest(folder).values()];
    if (entry === undefined) throw new Error("nothing built");
    expect(readTile(folder, entry).length).toBe(entry.bytes);
    writeFileSync(path.join(folder, `osm/v3/${CELLS[0]}.json.gz`), "other");
    expect(() => readTile(folder, entry)).toThrow(/not the one/);
  });
});

describe("spread", () => {
  // The nearest-rank rule names a value that was measured, never a mean.
  it("gives the median, the 95th percentile, the worst and the sum", () => {
    const values = Array.from({ length: 100 }, (_, i) => 100 - i);
    expect(spread(values)).toEqual({
      median: 50,
      p95: 95,
      worst: 100,
      sum: 5050,
    });
    expect(spread([])).toEqual({ median: 0, p95: 0, worst: 0, sum: 0 });
  });
});
