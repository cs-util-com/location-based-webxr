// @vitest-environment jsdom
/**
 * Why these tests matter: whoever chooses a sheet of poses wants one figure
 * and not four people who move like a card, and whoever chooses a photo of
 * friends wants all of them. Nobody is asked, so a doubt must leave the picture
 * as it is.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CutWorker } from "../characters/cut-client";
import { createCutService } from "../characters/cut-service";
import { blankImage, type RgbaImage } from "../characters/rgba-image";
import {
  FAMILY,
  peopleSheet,
  type Someone,
} from "../characters/test-support/people-sheet";
import { syntheticSheet } from "../characters/test-support/synthetic-sheet";
import { pixelCanvases } from "../test-support/pixel-canvas";
import { figureOfSheet } from "./sheet-figure";

const WHITE = [250, 250, 250] as const;
const four = (one: Someone) => [one, one, one, one];
let canvases: ReturnType<typeof pixelCanvases>;
let workers: { terminate: ReturnType<typeof vi.fn> }[];

/** The real cut, without a thread of its own. */
function spawn(): CutWorker {
  const terminate = vi.fn();
  const worker: CutWorker = {
    ...{ onmessage: null, onerror: null, terminate },
    postMessage: (request) => void serve(request),
  };
  const serve = createCutService(
    async (file) => {
      const { width, height, data } = await canvases.decode(file);
      return { width, height, data: new Uint8ClampedArray(data) };
    },
    (data) => {
      if (terminate.mock.calls.length > 0) return;
      worker.onmessage?.({ data } as MessageEvent);
    },
  );
  workers.push({ terminate });
  return worker;
}
const fileOf = ({ width, height, data }: RgbaImage) =>
  canvases.fileOf({ width, height, data: new Uint8ClampedArray(data) });
/** The same twice as wide. */
function wide({ width, height, data }: RgbaImage): RgbaImage {
  const twice = blankImage(2 * width, height);
  for (let i = 0; i < 2 * width * height; i++) {
    twice.data.set(data.subarray((i >> 1) * 4, (i >> 1) * 4 + 4), i * 4);
  }
  return twice;
}
const cut = (image: RgbaImage) => {
  const onFound = vi.fn();
  const { signal } = new AbortController();
  const file = fileOf(image);
  const made = figureOfSheet(file, { spawn, signal, onFound });
  return { made, onFound };
};

beforeEach(() => {
  workers = [];
  canvases = pixelCanvases();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a sheet of poses", () => {
  it.each([
    ["on white", false],
    ["cut out", true],
  ])("of one row becomes a figure that speaks, %s", async (_, transparent) => {
    const { image } = syntheticSheet({ width: 900, height: 600, transparent });
    const { made, onFound } = cut(image);
    const figure = (await made)!;
    expect(figure.poses).toBe(4);
    expect(figure.made.look).toMatchObject({ hasMouths: true });
    expect(figure.made.look).not.toHaveProperty("hasBack");
    expect(onFound).toHaveBeenCalledTimes(1);
    expect(workers[0]!.terminate).toHaveBeenCalled();
    // Three pictures side by side, with nothing behind them.
    const { width, height, data } = await canvases.decode(figure.made.file);
    expect(width % 3).toBe(0);
    expect(width / 3).toBeLessThan(height);
    expect([data[3], data[width * 4 - 1]]).toEqual([0, 0]);
  });

  it("of two rows gives it its back", async () => {
    const { made } = cut(peopleSheet([four({}), four({})], WHITE));
    expect(await made).toMatchObject({
      poses: 8,
      made: { look: { hasMouths: true, hasBack: true } },
    });
  });

  it("is made smaller before it is cut when it has very many dots", async () => {
    // Why this test matters: the cut of twelve million dots takes many seconds
    // on a phone, for a picture that is kept with half a million.
    const { image } = syntheticSheet({ width: 3000, height: 1600 });
    expect((await cut(image).made)?.poses).toBe(4);
    const { calls } = canvases.decode.mock;
    const sizes = await Promise.all(
      calls.map(async ([file]) => {
        const view = new DataView(await file.arrayBuffer());
        return view.getUint32(16) * view.getUint32(20);
      }),
    );
    expect(sizes[0]).toBe(3000 * 1600);
    expect(Math.max(...sizes.slice(1))).toBeLessThanOrEqual(2048 * 2048);
  });
});

describe("a picture that is none", () => {
  it.each<[string, () => RgbaImage]>([
    ["a photo of four people", () => peopleSheet([FAMILY], WHITE)],
    ["four people that were cut out", () => peopleSheet([FAMILY])],
    [
      "somebody with a wide cape",
      () => wide(peopleSheet([[{ cape: 0.4 }]], WHITE)),
    ],
    ["the same, cut out", () => wide(peopleSheet([[{ cape: 0.4 }]]))],
    [
      "one with very broad shoulders",
      () => wide(peopleSheet([[{ broad: 2 }]])),
    ],
    ["three of the same", () => peopleSheet([[{}, {}, {}]], WHITE)],
    ["eight in one row", () => peopleSheet([[...four({}), ...four({})]])],
  ])("stays whole: %s", async (_, draw) => {
    expect(await cut(draw()).made).toBeNull();
    expect(workers[0]!.terminate).toHaveBeenCalled();
  });

  // Why this test matters: most pictures are of one person who stands. They
  // need no cut, and none of its seconds.
  it("is not even tried when it is higher than wide, or cannot be read", async () => {
    expect(await cut(peopleSheet([[{}]], WHITE)).made).toBeNull();
    const { signal } = new AbortController();
    const broken = new Blob(["GIF89a"]);
    expect(await figureOfSheet(broken, { spawn, signal })).toBeNull();
    expect(workers).toHaveLength(0);
  });
});

describe("a cut", () => {
  it("ends at once when it is called off", async () => {
    const calls = new AbortController();
    const { signal } = calls;
    const file = fileOf(peopleSheet([four({})]));
    const waits = () => Object.assign(spawn(), { postMessage: vi.fn() });
    const made = figureOfSheet(file, { spawn: waits, signal });
    await vi.waitFor(() => expect(workers).toHaveLength(1));
    expect(workers[0]!.terminate).not.toHaveBeenCalled();
    calls.abort();
    expect(workers[0]!.terminate).toHaveBeenCalledTimes(1);
    expect(await made).toBeNull();
  });

  it("does not begin after it was called off", async () => {
    const file = fileOf(peopleSheet([four({})]));
    const signal = AbortSignal.abort();
    expect(await figureOfSheet(file, { spawn, signal })).toBeNull();
    expect(workers).toHaveLength(0);
  });

  // Why this test matters: a Worker that is stopped by the phone says nothing.
  // The page would read the picture for good, and can take it whole instead.
  it("is given up when it does not answer", async () => {
    const file = fileOf(peopleSheet([four({})]));
    const { signal } = new AbortController();
    const waits = () => Object.assign(spawn(), { postMessage: vi.fn() });
    vi.useFakeTimers();
    try {
      const made = figureOfSheet(file, { spawn: waits, signal });
      const isOver = vi.fn();
      const over = made.catch(isOver);
      await vi.advanceTimersByTimeAsync(29_000);
      expect(workers).toHaveLength(1);
      expect(workers[0]!.terminate).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1_500);
      await over;
      expect(isOver).toHaveBeenCalledWith(
        expect.objectContaining({
          message: "The cut did not answer in 30 seconds.",
        }),
      );
      expect(workers[0]!.terminate).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("leaves no clock behind", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      expect((await cut(peopleSheet([four({})])).made)?.poses).toBe(4);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  // Why this test matters: "no sheet" would hide that the page cannot cut at
  // all.
  it("says when it broke down", async () => {
    const file = fileOf(peopleSheet([FAMILY]));
    const { signal } = new AbortController();
    const dies = (): CutWorker => {
      const worker = spawn();
      return Object.assign(worker, {
        postMessage: () => worker.onerror?.(new Event("error")),
      });
    };
    await expect(figureOfSheet(file, { spawn: dies, signal })).rejects.toThrow(
      "The cut stopped",
    );
  });
});
