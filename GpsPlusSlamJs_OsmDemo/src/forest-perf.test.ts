import { describe, expect, it } from "vitest";

import { FOREST_RUNGS } from "osm-h3/three";

import { forestsPerfSection, readHeapMemory } from "./forest-perf.js";

const RENDERER = {
  tiles: 30,
  nearTiles: 6,
  nearTreesDrawn: 4_200,
  standInsDrawn: 18_000,
  draws: 19,
  gpuBytes: 422_400,
  nearVertices: 806_400,
  nearCloseTrees: 0,
  detailM: 120,
};

const LAYER = {
  requests: 41,
  pending: 2,
  generationMs: [30, 10, 20, 50, 40],
  firstNearMs: 2_345.67,
  cacheBytes: 1_048_576,
};

describe("forestsPerfSection", () => {
  // WHY THIS TEST MATTERS. A phone check is read from this block alone:
  // the switch, the rung and its setting, what was drawn near and far, the
  // tile generation cost, the time to the first near forest and memory.
  // A field missing here is a measurement the phone run cannot repeat.
  it("reports the switch, the rung, the tiles, the trees, the generation times and memory", () => {
    const section = forestsPerfSection({
      enabled: true,
      state: "ready",
      rung: 1,
      setting: FOREST_RUNGS[1]!,
      renderer: RENDERER,
      layer: LAYER,
      knobs: {
        densityPerHa: 60,
        nearM: 400,
        farM: 4800,
        crowns: "plain",
        detailM: 120,
      },
      memory: {
        usedBytes: 50_000_000,
        totalBytes: 80_000_000,
        limitBytes: 2e9,
      },
    });
    expect(section.json).toEqual({
      on: true,
      state: "ready",
      rung: 1,
      setting: FOREST_RUNGS[1],
      densityPerHa: 60,
      nearM: 400,
      farM: 4800,
      crowns: "plain",
      detailM: 120,
      detailInForceM: 120,
      nearTiles: 6,
      farTiles: 24,
      nearTreesDrawn: 4_200,
      standInsDrawn: 18_000,
      draws: 19,
      gpuBytes: 422_400,
      nearVertices: 806_400,
      nearCloseTrees: 0,
      requests: 41,
      pending: 2,
      generationMs: { count: 5, p50: 30, p95: 50 },
      firstNearMs: 2_345.7,
      workerCacheBytes: 1_048_576,
      memory: {
        usedBytes: 50_000_000,
        totalBytes: 80_000_000,
        limitBytes: 2e9,
      },
    });
    expect(section.lines).toEqual([
      "switch on · ready · rung 1 · density 60 /ha · near 400 m · far 4800 m · crowns plain",
      "tiles 6 near, 24 far · trees 4,200 near, 18,000 stand-ins · near vertices 806,400, 0 in close crowns · 19 draws · GPU 0.4 MB",
      "generation 5 tiles, p50 30.0 ms, p95 50.0 ms · first near trees at 2345.7 ms · worker cache 1.0 MB · 41 requests, 2 pending",
      "JS heap 47.7 MB used of 76.3 MB",
    ]);
  });

  // WHY THIS TEST MATTERS. The stretch with the forests off is the baseline
  // the same file carries, and a desktop browser has no `performance.memory`:
  // both must read as missing values, never as a crash or a made-up zero.
  it("reports the forests off and no memory as dashes and nulls", () => {
    const section = forestsPerfSection({
      enabled: false,
      state: "off",
      rung: 0,
      setting: FOREST_RUNGS[0]!,
      renderer: undefined,
      layer: undefined,
      knobs: {
        densityPerHa: 60,
        nearM: 400,
        farM: 4800,
        crowns: "plain",
        detailM: 120,
      },
      memory: undefined,
    });
    expect(section.json).toMatchObject({
      on: false,
      state: "off",
      detailInForceM: null,
      nearTiles: null,
      generationMs: { count: 0, p50: null, p95: null },
      firstNearMs: null,
      memory: null,
    });
    expect(section.lines[0]).toBe(
      "switch off · off · rung 0 · density 60 /ha · near 400 m · far 4800 m · crowns plain",
    );
    expect(section.lines.at(-1)).toBe("JS heap -");
  });
});

describe("forestsPerfSection crown set", () => {
  // WHY THIS TEST MATTERS. The detail crowns' cost is read from a phone
  // file: it must say which crown set and detail radius it measured, how
  // many trees were close and what the near crowns cost in vertices, or two
  // files of the same place cannot be compared. The close count is of the
  // instances submitted in close crowns, not a share of the near trees: the
  // close lists are sorted from an eye that may lag a step, so trees no
  // ring draws can be counted and the line must not read as a part.
  it("names the detail set, its radius, the close crowns and the near vertices", () => {
    const section = forestsPerfSection({
      enabled: true,
      state: "ready",
      rung: 0,
      setting: FOREST_RUNGS[0]!,
      renderer: {
        ...RENDERER,
        nearVertices: 900_000,
        nearCloseTrees: 5_000,
        detailM: 60,
      },
      layer: LAYER,
      knobs: {
        densityPerHa: 60,
        nearM: 400,
        farM: 4800,
        crowns: "detail",
        detailM: 60,
      },
      memory: undefined,
    });
    expect(section.json).toMatchObject({
      crowns: "detail",
      detailM: 60,
      nearVertices: 900_000,
      nearCloseTrees: 5_000,
    });
    expect(section.lines[0]).toBe(
      "switch on · ready · rung 0 · density 60 /ha · near 400 m · far 4800 m · crowns detail 60 m",
    );
    expect(section.lines[1]).toContain(
      "trees 4,200 near, 18,000 stand-ins · near vertices 900,000, 5,000 in close crowns",
    );
  });
});

describe("forestsPerfSection capped close ring", () => {
  // WHY THIS TEST MATTERS. The renderer owns the cap rule on the close ring;
  // the perf block must report what the renderer says is in force rather than
  // recomputing it from the rung, or a cap change in the renderer would leave
  // the log lying. Without a renderer, the in-force radius is unknown.
  it("reads the close ring in force from the renderer stats", () => {
    const withDetail = (detailM: number | undefined) =>
      forestsPerfSection({
        enabled: true,
        state: "ready",
        rung: 0,
        setting: FOREST_RUNGS[0]!,
        renderer: detailM === undefined ? undefined : { ...RENDERER, detailM },
        layer: LAYER,
        knobs: {
          densityPerHa: 60,
          nearM: 1440,
          farM: 4800,
          crowns: "detail",
          detailM: 1200,
        },
        memory: undefined,
      });
    // Even at rung 0, a smaller radius from the renderer wins over the knob.
    const capped = withDetail(250);
    expect(capped.lines[0]).toContain("· crowns detail 250 m");
    expect(capped.json).toMatchObject({ detailM: 1200, detailInForceM: 250 });
    const full = withDetail(1200);
    expect(full.lines[0]).toContain("· crowns detail 1200 m");
    expect(full.json).toMatchObject({ detailM: 1200, detailInForceM: 1200 });
    const absent = withDetail(undefined);
    expect(absent.lines[0]).toContain("· crowns detail -");
    expect(absent.json).toMatchObject({ detailM: 1200, detailInForceM: null });
  });
});

describe("readHeapMemory", () => {
  // WHY THIS TEST MATTERS. `performance.memory` is Chrome's alone; read
  // anywhere else, or half-filled, it must give nothing rather than NaN.
  it("reads Chrome's heap numbers and nothing elsewhere", () => {
    expect(
      readHeapMemory({
        memory: {
          usedJSHeapSize: 1,
          totalJSHeapSize: 2,
          jsHeapSizeLimit: 3,
        },
      }),
    ).toEqual({ usedBytes: 1, totalBytes: 2, limitBytes: 3 });
    expect(readHeapMemory({})).toBeUndefined();
    expect(readHeapMemory({ memory: { usedJSHeapSize: 1 } })).toBeUndefined();
  });
});
