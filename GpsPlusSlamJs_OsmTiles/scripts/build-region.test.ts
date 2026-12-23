import { execFile } from "node:child_process";
import {
  appendFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cellToLatLng } from "h3-js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildCells, spread } from "./build-region";
import { readDoubts, readManifest, readTile } from "./region-store";

// Why these tests matter: a region takes hours, so a stopped run must go on
// where it was, and a tile on disk must be provably the one that was built.

const CELLS = ["871f8309bffffff", "871f832adffffff", "871f832a5ffffff"];
const answer = (elements: string): string =>
  `{\n  "osm3s": {\n    "timestamp_osm_base": "2026-12-16T21:21:18Z"\n  },\n  "elements": [\n\n${elements}  ]\n}\n`;
const ANSWER = answer('{\n  "type": "node",\n  "id": 1\n}\n\n');

let folder = "";
beforeEach(() => {
  folder = mkdtempSync(path.join(tmpdir(), "region-"));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

/** A server that answers from `statuses` in turn, then always 200. */
function deps(statuses: number[] = [], body = ANSWER) {
  let asked = 0;
  const fetchImpl = (() =>
    Promise.resolve(
      new Response(body, { status: statuses[asked++] ?? 200 }),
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
    expect(result).toEqual({ built: 2, empty: 0, failures: [] });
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

  // A database of another region, or none, answers every cell with a valid
  // answer without elements. Kept, such a tile could replace a good one. The
  // cells that database covers in part look whole and are kept, so only the
  // record of the empty ones can tell a later upload about the folder.
  it("keeps no tile without elements, and a later good build does not hide that there were some", async () => {
    const empty = deps([], answer(""));
    const result = await buildCells(CELLS, folder, 2, empty.deps);
    expect(result.built).toBe(0);
    expect(result.empty).toBe(3);
    expect(result.failures.map(({ reason }) => reason)).toEqual(
      CELLS.map(() => "no elements"),
    );
    expect(empty.asked()).toBe(3);
    expect(readManifest(folder).size).toBe(0);
    const right = await buildCells(CELLS, folder, 2, deps().deps);
    expect(right).toEqual({ built: 3, empty: 0, failures: [] });
    expect([...readDoubts(folder).withoutElements].sort()).toEqual(
      [...CELLS].sort(),
    );
  });

  it("keeps tiles without elements when told to, and still counts them", async () => {
    const result = await buildCells(
      CELLS,
      folder,
      2,
      deps([], answer("")).deps,
      { allowEmpty: true },
    );
    expect(result).toEqual({ built: 3, empty: 3, failures: [] });
    expect(readManifest(folder).size).toBe(3);
    expect(readDoubts(folder).withoutElements.size).toBe(3);
  });

  // A folder in doubt needs a person's word before an upload, so a build with
  // elements everywhere must not ask for it.
  it("leaves no doubt when every cell had elements", async () => {
    await buildCells(CELLS, folder, 2, deps().deps);
    expect(readDoubts(folder)).toEqual({
      withoutElements: new Set(),
      unrecorded: 0,
    });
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

describe("the command", () => {
  // Building again into the same folder keeps the cells a wrong database
  // covered in part, so the message must not send the person back into it.
  it("says after an empty answer that a wrong database needs a new folder", async () => {
    const [lat, lng] = cellToLatLng(CELLS[0] as string);
    const corners = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
      [-1, -1],
    ].map(([x = 0, y = 0]) => `  ${lng + x * 0.1}  ${lat + y * 0.1}`);
    const polyFile = path.join(folder, "region.poly");
    writeFileSync(polyFile, ["r", "1", ...corners, "END", "END"].join("\n"));
    const server = createServer((_, response) => response.end(answer("")));
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const { port } = server.address() as AddressInfo;
    const here = (name: string): string =>
      fileURLToPath(new URL(name, import.meta.url));
    const args = [
      ...["--import", new URL("ts-resolve.mjs", import.meta.url).href],
      ...[here("build-region.ts"), "--poly", polyFile, "--out", folder],
      ...["--endpoint", `http://127.0.0.1:${port}/`],
      ...["--cells", CELLS[0] as string],
    ];
    const run = await new Promise<{ code: unknown; stderr: string }>((done) => {
      execFile(process.execPath, args, (error, _, stderr) =>
        done({ code: error?.code, stderr }),
      );
    });
    server.close();
    expect(run.stderr).toContain("use a new folder after a wrong database");
    expect(run.code).toBe(1);
  }, 30_000);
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
