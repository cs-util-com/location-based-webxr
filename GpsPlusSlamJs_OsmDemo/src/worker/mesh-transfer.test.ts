import { describe, expect, it } from "vitest";
import { NearModelBuilder } from "osm-h3";

import { transferablesOf } from "./mesh-transfer.js";

/** What the worker moves of these details near the camera. */
const movedOf = (built: object) =>
  transferablesOf("cityPart", {
    kind: "built",
    city: { near: { key: "n", built } },
  });

describe("transferablesOf, the details near the camera", () => {
  const all = new NearModelBuilder();
  const post = all.kind("post", { reachM: 50, most: 9 })((b) =>
    b.box({ x: 0, y: 0, h: 0 }, { x: 1, y: 0 }, [1, 1, 1], 0x777777),
  );
  all.put(post, { x: 0, y: 0, h: 0 });
  const models = all.build()!;
  const mesh = {
    positions: new Float32Array(9),
    paint: new Uint8Array(12),
    indices: new Uint32Array(3),
    blocks: new Float32Array(8),
  };

  // Why this test matters: a buffer left out is copied without a word, and the
  // page stops for it. The fields are read from the build itself, and one that
  // nobody has heard of yet stands for the next detail.
  it("moves every typed array of a build with models", () => {
    const later = { deep: [{ heights: new Float32Array(3) }] };
    const moved = movedOf({ mesh, models, later });
    const arrays = [
      ...Object.values(mesh),
      ...Object.values(models).filter((v) => ArrayBuffer.isView(v)),
      later.deep[0]!.heights,
    ];
    expect(arrays).toHaveLength(9);
    for (const { buffer } of arrays) expect(moved).toContain(buffer);
    expect(moved).toHaveLength(arrays.length);
  });

  // Why this test matters: `postMessage` throws for a buffer that is listed
  // twice, and the page then gets no city at all.
  it("lists a buffer once that two fields share", () => {
    const shared = new Float32Array(8);
    const built = { mesh, later: [shared, shared.subarray(4)] };
    const moved = movedOf(built);
    expect(new Set(moved).size).toBe(moved.length);
    expect(moved).toContain(shared.buffer);
    expect(() => structuredClone(built, { transfer: moved })).not.toThrow();
  });
});
