import { afterEach, describe, expect, it, vi } from "vitest";

import { GSTrainer } from "./splat-js/trainer.js";

/** A buffer that says how much of it was asked for. */
const buffer = (bytes: number) => {
  const memory = new ArrayBuffer(bytes);
  new Float32Array(memory).forEach((_, i, all) => (all[i] = i));
  return {
    memory,
    asked: [] as (number | undefined)[],
    mapAsync: (_mode: number, _from?: number, _size?: number) =>
      Promise.resolve(),
    getMappedRange(from = 0, size?: number) {
      this.asked.push(size);
      return memory.slice(from, from + (size ?? bytes));
    },
    unmap() {},
    destroy() {},
  };
};

afterEach(() => vi.unstubAllGlobals());

describe("reading the splats off the card", () => {
  // Why this test matters: the shown splat is renewed again and again, and the
  // buffer has room for several times the splats there are. Copied whole, each
  // renewal takes tens of megabytes of a phone's memory for nothing.
  it("copies the splats there are, not the room there is for more", async () => {
    vi.stubGlobal("GPUMapMode", { READ: 1 });
    const bufParamsRead = buffer(100 * 16 * 4);
    const trainer = {
      ...{ n: 3, shK: 0, dcMode: "sigmoid", bufParams: {}, bufParamsRead },
      device: {
        createCommandEncoder: () => ({
          copyBufferToBuffer() {},
          finish: () => ({}),
        }),
        queue: { submit() {} },
      },
    };
    const read = await GSTrainer.prototype.readGaussians.call(
      trainer as unknown as GSTrainer,
    );
    expect(read.n).toBe(3);
    expect(read.data).toHaveLength(48);
    expect(read.data[47]).toBe(47);
    expect(bufParamsRead.asked).toEqual([3 * 16 * 4]);
  });
});
