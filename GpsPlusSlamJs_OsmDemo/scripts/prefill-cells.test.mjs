import { spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { latLngToCell } from "h3-js";
import { afterEach, describe, expect, it } from "vitest";
import { cellsOf, EXAMPLE_PLACES, prefill } from "./prefill-cells.mjs";

const HEIDELBERG = {
  id: "heidelberg",
  position: { lat: 49.4118, lng: 8.7106 },
};

describe("cellsOf", () => {
  it("lists every place's cell first, then each neighbour once", () => {
    // Why this test matters: a run cut short must have stored the cells the
    // visitors stand in, and a cell two places share must not be asked twice.
    const cells = cellsOf(EXAMPLE_PLACES).map(({ cell }) => cell);
    const centres = new Set(
      EXAMPLE_PLACES.map(({ position }) =>
        latLngToCell(position.lat, position.lng, 7),
      ),
    );
    expect(new Set(cells.slice(0, centres.size))).toEqual(centres);
    expect(new Set(cells).size).toBe(cells.length);
    expect(cellsOf([HEIDELBERG])).toHaveLength(7);
  });
});

describe("--print-cells", () => {
  it("prints every example cell in one line and asks no store", () => {
    // Why this test matters: the repack of the tile store takes this line as
    // its --cells. The store named here answers nothing, so a request fails.
    const run = spawnSync(
      process.execPath,
      [
        fileURLToPath(new URL("prefill-cells.mjs", import.meta.url)),
        "--print-cells",
        "--base=http://127.0.0.1:1",
      ],
      { encoding: "utf8" },
    );
    expect(run.status).toBe(0);
    expect(run.stdout.trim().split(",")).toEqual(
      cellsOf(EXAMPLE_PLACES).map(({ cell }) => cell),
    );
  });
});

describe("prefill against a store on localhost", () => {
  let server;
  afterEach(() => new Promise((done) => server.close(done)));

  /** A store that holds `stored` and fills what an app origin asks for. */
  async function startStore(stored, broken = {}) {
    const asks = [];
    server = createServer((request, response) => {
      const cell = request.url.split("/").at(-1).split(".")[0];
      if (broken[request.method] === cell) {
        response.writeHead(500).end();
        return;
      }
      response.writeHead(stored.has(cell) ? 200 : 404).end();
      if (request.method === "GET" && !stored.has(cell)) {
        asks.push({ cell, origin: request.headers.origin });
        stored.add(cell);
      }
    });
    await new Promise((done) => server.listen(0, "127.0.0.1", done));
    return { base: `http://127.0.0.1:${server.address().port}`, asks };
  }

  it("only lists without --fill, and asks for nothing", async () => {
    const all = cellsOf([HEIDELBERG]);
    const { base, asks } = await startStore(new Set([all[0].cell]));
    const lines = [];
    const { missing } = await prefill({
      base,
      places: [HEIDELBERG],
      fill: false,
      max: 100,
      pause: async () => undefined,
      log: (line) => lines.push(line),
    });
    expect(asks).toEqual([]);
    expect(missing).toEqual(all.slice(1));
    expect(lines[0]).toBe(`stored  ${all[0].cell} heidelberg`);
    expect(lines.at(-1)).toBe("1 of 7 stored");
  });

  it("asks for the missing cells only, as an app, with a minute after each, up to the maximum", async () => {
    // Why this test matters: the servers behind the store are donated. The
    // pause and the maximum are what keeps this script from spending a day's
    // budget, and only an app's origin makes the store fill at all.
    const all = cellsOf([HEIDELBERG]);
    const { base, asks } = await startStore(new Set([all[0].cell]));
    const pauses = [];
    const { missing } = await prefill({
      base,
      places: [HEIDELBERG],
      fill: true,
      max: 4,
      pause: async (ms) => void pauses.push(ms),
      log: () => undefined,
    });
    expect(asks.map(({ cell }) => cell)).toEqual(
      all.slice(1, 5).map(({ cell }) => cell),
    );
    expect(new Set(asks.map(({ origin }) => origin))).toEqual(
      new Set(["https://gps.csutil.com"]),
    );
    expect(pauses).toEqual([60_000, 60_000, 60_000, 60_000]);
    expect(missing).toEqual(all.slice(5));
  });

  it("goes on after a cell that could not be read or asked for, and names it at the end", async () => {
    // Why this test matters: a run takes hours. One failed request in the
    // middle must not leave every later place unasked.
    const all = cellsOf([HEIDELBERG]);
    const [unread, unasked] = all.map(({ cell }) => cell);
    const { base, asks } = await startStore(new Set(), {
      HEAD: unread,
      GET: unasked,
    });
    const lines = [];
    const { missing, failed } = await prefill({
      base,
      places: [HEIDELBERG],
      fill: true,
      max: 100,
      pause: async () => undefined,
      log: (line) => lines.push(line),
    });
    expect(asks.map(({ cell }) => cell)).toEqual(
      all.slice(2).map(({ cell }) => cell),
    );
    expect(missing).toEqual([all[1]]);
    expect(failed.map(({ cell }) => cell)).toEqual([unread, unasked]);
    // Why: the final count must stay visible after both failure details.
    expect(lines.at(-4)).toBe("2 requests failed:");
    expect(lines.at(-3)).toContain(unread);
    expect(lines.at(-2)).toContain(unasked);
    expect(lines.at(-1)).toContain(
      "1 still missing, 0 never asked due to --max",
    );
  });
});
