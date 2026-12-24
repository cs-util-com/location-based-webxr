/**
 * The user's map cell, fetched beside the rule sheet.
 *
 * Why these tests matter: every start waits for the rule sheet, and the map
 * cell is the longest wait after it. Fetched beside the sheet it costs the
 * start nothing, but only if the first scoring gets exactly that request: a
 * second one would download or read tens of megabytes twice.
 *
 * @see early-cell.ts.md
 */

import { describe, expect, it, vi } from "vitest";
import type { OsmDataSource, OsmTileResult } from "osm-h3";

import { startEarlyCell } from "./early-cell.js";

const HERE = "871fa199affffff";
const NEXT = "871fa1998ffffff";

function result(tile: string): OsmTileResult {
  return {
    tile,
    features: [],
    skipped: [],
    schemaVersion: 1,
    fetchedAt: 0,
    sourceId: "test",
    timings: {
      servedBy: "network",
      slotWaitMs: 1,
      transportMs: 900,
      decodeMs: 50,
      parseMs: 40,
      attempts: 1,
      probeMs: 3,
    },
  };
}

/** A source whose answers the test gives, with every request it was sent. */
function heldSource() {
  const asked: {
    tile: string;
    signal: AbortSignal | undefined;
    answer: () => void;
    refuse: () => void;
  }[] = [];
  const source: OsmDataSource = {
    attribution: "test",
    sourceId: "test",
    fetchTile: (tile, options) =>
      new Promise((resolve, reject) => {
        const signal = options?.signal;
        signal?.addEventListener("abort", () => {
          reject(new DOMException("Aborted", "AbortError"));
        });
        asked.push({
          tile,
          signal,
          answer: () => resolve(result(tile)),
          refuse: () => reject(new Error("refused")),
        });
      }),
  };
  return { source, asked };
}

describe("startEarlyCell", () => {
  it("asks at once and hands the running request to the first caller", async () => {
    const { source, asked } = heldSource();
    const taken = vi.fn();
    const early = startEarlyCell(source, HERE, taken);
    expect(asked.map((a) => a.tile)).toEqual([HERE]);

    const got = early.fetchTile(HERE);
    expect(taken).toHaveBeenCalledExactlyOnceWith(true);
    asked[0]!.answer();
    expect((await got).timings?.transportMs).toBe(900);
    expect(asked).toHaveLength(1);
  });

  it("counts no wait for a cell that was there before it was asked for", async () => {
    // The caller sums these times into its own fetch stage, which would
    // otherwise be longer than the stage took.
    const { source, asked } = heldSource();
    const taken = vi.fn();
    const early = startEarlyCell(source, HERE, taken);
    asked[0]!.answer();
    await Promise.resolve();
    await Promise.resolve();

    expect((await early.fetchTile(HERE)).timings).toEqual({
      servedBy: "network",
      slotWaitMs: 0,
      transportMs: 0,
      decodeMs: 0,
      parseMs: 0,
      attempts: 1,
    });
    expect(taken).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("serves only the first request, and no other cell", () => {
    const { source, asked } = heldSource();
    const early = startEarlyCell(source, HERE, () => {});
    void early.fetchTile(NEXT);
    void early.fetchTile(HERE);
    void early.fetchTile(HERE);
    expect(asked.map((a) => a.tile)).toEqual([HERE, NEXT, HERE]);
  });

  it("stops the download when the caller gives up", async () => {
    // The user moved on: tens of megabytes for a place nobody looks at.
    const { source, asked } = heldSource();
    const early = startEarlyCell(source, HERE, () => {});
    const caller = new AbortController();
    const got = early.fetchTile(HERE, { signal: caller.signal });
    caller.abort();
    await expect(got).rejects.toMatchObject({ name: "AbortError" });
    expect(asked[0]!.signal?.aborted).toBe(true);
  });

  it("stops it for a caller that had already given up", async () => {
    const { source, asked } = heldSource();
    const early = startEarlyCell(source, HERE, () => {});
    const got = early.fetchTile(HERE, { signal: AbortSignal.abort() });
    await expect(got).rejects.toMatchObject({ name: "AbortError" });
    expect(asked[0]!.signal?.aborted).toBe(true);
  });

  it("gives the caller a refusal, and asks afresh the next time", async () => {
    // A refusal nobody has taken yet must not surface as an unhandled one.
    const { source, asked } = heldSource();
    const early = startEarlyCell(source, HERE, () => {});
    asked[0]!.refuse();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await expect(early.fetchTile(HERE)).rejects.toThrow("refused");
    void early.fetchTile(HERE);
    expect(asked).toHaveLength(2);
  });
});
