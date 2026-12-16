/**
 * The perf log's `forests` block: what a phone check reads about the
 * forests, built from the renderer's and the layer's numbers.
 *
 * PURE, like `woods-readout.ts`: the view hands in the numbers, the lines
 * and the JSON are built here, so the block is pinned without a GPU.
 * Nothing here sees a location or a tile key, so the block keeps the
 * report's privacy promise.
 *
 * @see forest-perf.ts.md
 */

import type { PerfSection } from "gps-plus-slam-app-framework/utils/perf-recorder";
import { percentileOfSorted } from "gps-plus-slam-app-framework/utils/percentile";
import type {
  ForestCrownSet,
  ForestRendererStats,
  ForestRung,
} from "osm-h3/three";

import type { ForestLayerState, ForestLayerStats } from "osm-h3/three";

/** The JS heap, where the browser reports it (Chrome's `performance.memory`). */
export interface HeapMemory {
  readonly usedBytes: number;
  readonly totalBytes: number;
  readonly limitBytes: number;
}

export interface ForestsPerfInput {
  /** The forests switch. */
  readonly enabled: boolean;
  readonly state: ForestLayerState;
  readonly rung: number;
  readonly setting: ForestRung;
  /** Undefined before the renderer exists. */
  readonly renderer: ForestRendererStats | undefined;
  /** Undefined before the layer exists. */
  readonly layer: ForestLayerStats | undefined;
  /**
   * The boot knobs in force: trees a hectare, the near ring, the far trees'
   * edge from the eye, the crown set and its detail radius.
   */
  readonly knobs: {
    readonly densityPerHa: number;
    readonly nearM: number;
    readonly farM: number;
    readonly crowns: ForestCrownSet;
    readonly detailM: number;
  };
  readonly memory: HeapMemory | undefined;
}

const tenth = (value: number | undefined): number | null =>
  value === undefined || !Number.isFinite(value)
    ? null
    : Math.round(value * 10) / 10;

const ms = (value: number | undefined): string =>
  value === undefined || !Number.isFinite(value) ? "-" : value.toFixed(1);

/** Bytes as MB with one decimal (2^20 bytes, as the browsers count). */
export const mb = (bytes: number): string => (bytes / 1_048_576).toFixed(1);

const count = (value: number): string => value.toLocaleString("en-US");

/** `performance.memory` when it is there and whole, else undefined. */
export function readHeapMemory(perf: object): HeapMemory | undefined {
  const memory = ("memory" in perf ? perf.memory : undefined) as
    | {
        usedJSHeapSize?: unknown;
        totalJSHeapSize?: unknown;
        jsHeapSizeLimit?: unknown;
      }
    | undefined;
  if (typeof memory !== "object" || memory === null) return undefined;
  const { usedJSHeapSize, totalJSHeapSize, jsHeapSizeLimit } = memory;
  if (
    typeof usedJSHeapSize !== "number" ||
    typeof totalJSHeapSize !== "number" ||
    typeof jsHeapSizeLimit !== "number"
  ) {
    return undefined;
  }
  return {
    usedBytes: usedJSHeapSize,
    totalBytes: totalJSHeapSize,
    limitBytes: jsHeapSizeLimit,
  };
}

/** The `forests` section: four lines and the same numbers as JSON. */
export function forestsPerfSection(input: ForestsPerfInput): PerfSection {
  const { renderer, layer, memory } = input;
  const times = [...(layer?.generationMs ?? [])].sort((a, b) => a - b);
  const p50 = percentileOfSorted(times, 0.5);
  const p95 = percentileOfSorted(times, 0.95);
  const farTiles =
    renderer === undefined ? undefined : renderer.tiles - renderer.nearTiles;
  // The renderer caps the close ring at the rung's own and its near ring.
  const detailInForceM = Math.min(
    input.knobs.detailM,
    input.setting.detailM ?? Number.POSITIVE_INFINITY,
    input.setting.nearM,
  );
  const crowns =
    input.knobs.crowns === "detail"
      ? `crowns detail ${detailInForceM} m`
      : `crowns ${input.knobs.crowns}`;
  const lines = [
    `switch ${input.enabled ? "on" : "off"} · ${input.state} · rung ${input.rung} · density ${input.knobs.densityPerHa} /ha · near ${input.knobs.nearM} m · far ${input.knobs.farM} m · ${crowns}`,
    renderer === undefined
      ? "tiles - · trees -"
      : `tiles ${renderer.nearTiles} near, ${farTiles} far · trees ${count(renderer.nearTreesDrawn)} near, ${count(renderer.standInsDrawn)} stand-ins · near vertices ${count(renderer.nearVertices)}, ${count(renderer.nearCloseTrees)} in close crowns · ${renderer.draws} draws · GPU ${mb(renderer.gpuBytes)} MB`,
    `generation ${times.length} tiles, p50 ${ms(p50)} ms, p95 ${ms(p95)} ms · first near tiles at ${ms(layer?.firstNearMs)} ms · worker cache ${layer === undefined ? "-" : mb(layer.cacheBytes)} MB · ${layer?.requests ?? 0} requests, ${layer?.pending ?? 0} pending`,
    memory === undefined
      ? "JS heap -"
      : `JS heap ${mb(memory.usedBytes)} MB used of ${mb(memory.totalBytes)} MB`,
  ];
  return {
    lines,
    json: {
      on: input.enabled,
      state: input.state,
      rung: input.rung,
      setting: input.setting,
      densityPerHa: input.knobs.densityPerHa,
      nearM: input.knobs.nearM,
      farM: input.knobs.farM,
      crowns: input.knobs.crowns,
      detailM: input.knobs.detailM,
      detailInForceM,
      nearTiles: renderer?.nearTiles ?? null,
      farTiles: farTiles ?? null,
      nearTreesDrawn: renderer?.nearTreesDrawn ?? null,
      standInsDrawn: renderer?.standInsDrawn ?? null,
      draws: renderer?.draws ?? null,
      gpuBytes: renderer?.gpuBytes ?? null,
      nearVertices: renderer?.nearVertices ?? null,
      nearCloseTrees: renderer?.nearCloseTrees ?? null,
      requests: layer?.requests ?? null,
      pending: layer?.pending ?? null,
      generationMs: { count: times.length, p50: tenth(p50), p95: tenth(p95) },
      firstNearMs: tenth(layer?.firstNearMs),
      workerCacheBytes: layer?.cacheBytes ?? null,
      memory: memory ?? null,
    },
  };
}
