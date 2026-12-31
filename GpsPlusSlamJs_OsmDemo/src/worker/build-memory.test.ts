import { describe, expect, it } from "vitest";

import type { HeapMemory } from "../forest-perf.js";
import { BuildMemoryLog, bufferBytes } from "./build-memory.js";
import type { CityUpdate } from "./protocol.js";

/** Runs `build` between the two heap readings. */
function around(log: BuildMemoryLog, build: () => CityUpdate): CityUpdate {
  const stop = log.start();
  const city = build();
  stop(city);
  return city;
}

const heap = (usedBytes: number): HeapMemory => ({
  usedBytes,
  totalBytes: usedBytes * 2,
  limitBytes: 1e9,
});

const built = (bytes: number): CityUpdate =>
  ({
    cells: ["a"],
    owed: 0,
    part: { buildings: [{ mesh: { positions: new Uint8Array(bytes) } }] },
  }) as unknown as CityUpdate;
const nothingBuilt: CityUpdate = { cells: ["a"], owed: 0 };

// WHY: how much a reply copies or moves decides whether a phone survives a
// large city. A buffer missed here makes the log promise room that is not
// there, and one counted twice hides what a smaller reply would win.
describe("bufferBytes", () => {
  it("adds up every typed array, however deep, each buffer once", () => {
    const shared = new Float32Array(10);
    expect(
      bufferBytes({
        buildings: [
          { mesh: { positions: shared, indices: new Uint32Array(3) } },
          { colors: shared, lookColours: [new Uint8Array(7)] },
        ],
        groundTint: { classes: new Uint8Array(100) },
        raw: new ArrayBuffer(8),
        trees: [{ position: { x: 1, y: 2 }, feature: "node/1" }],
        absent: undefined,
        nothing: null,
      }),
    ).toBe(40 + 12 + 7 + 100 + 8);
  });

  // WHY: posting a view copies or moves its whole buffer, not its window.
  it("counts the whole buffer behind a view", () => {
    expect(bufferBytes(new Uint8Array(new ArrayBuffer(64), 8, 4))).toBe(64);
  });
});

describe("BuildMemoryLog", () => {
  // WHY: the two readings only mean something when nothing but the build lies
  // between them, and the size must be the largest, since that is the moment
  // a phone runs out.
  it("reads the heap around a build and keeps the largest reply", () => {
    let used = 100;
    const log = new BuildMemoryLog(() => heap(used));
    const build = (bytes: number) => () => {
      used += bytes;
      return built(bytes);
    };
    expect(log.latest()).toBeUndefined();
    const city = around(log, build(50));
    expect(city).toEqual(built(50));
    log.replied(city);
    log.replied(around(log, build(10)));
    expect(log.latest()).toEqual({
      heapBefore: heap(150),
      heapAfter: heap(160),
      largestReplyBytes: 50,
    });
  });

  // WHY: most passes redraw only the regions; their readings would replace
  // the figures of the build the log is about.
  it("leaves the figures alone when nothing was built", () => {
    const log = new BuildMemoryLog(() => heap(1));
    log.replied(around(log, () => nothingBuilt));
    expect(log.latest()).toBeUndefined();
    log.replied(around(log, () => built(5)));
    const after = log.latest();
    log.replied(around(log, () => nothingBuilt));
    expect(log.latest()).toEqual(after);
  });

  // WHY: Chrome offers no heap reading in a worker; the reply's size is then
  // the one figure left and must not be lost with it.
  it("keeps the reply's size where the browser offers no heap", () => {
    const log = new BuildMemoryLog(() => undefined);
    log.replied(around(log, () => built(5)));
    expect(log.latest()).toEqual({ largestReplyBytes: 5 });
  });

  // WHY: sizing a reply walks all of it. Inside the build that walk counted
  // as build time in the worker's timing line whenever the log was on.
  it("sizes nothing while the build is being timed", () => {
    const log = new BuildMemoryLog(() => undefined);
    const city = around(log, () => built(5));
    expect(log.latest()).toEqual({ largestReplyBytes: 0 });
    log.replied(city);
    expect(log.latest()).toEqual({ largestReplyBytes: 5 });
  });
});
