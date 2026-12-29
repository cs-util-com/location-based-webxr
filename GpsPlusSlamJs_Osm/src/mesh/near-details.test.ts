import { describe, expect, it } from "vitest";

import { trianglesOf } from "../test-utils/enu-features.js";
import {
  NEAR_BLOCK_FIELDS,
  NearDetailBuilder,
  REACH_UNIT_M,
  shade,
} from "./near-details.js";

const square = (x: number, y: number, h = 0) => [
  { x, y, h },
  { x: x + 1, y, h },
  { x: x + 1, y: y + 1, h },
  { x, y: y + 1, h },
];

describe("NearDetailBuilder", () => {
  // Why this test matters: the page draws whole blocks from these numbers. A
  // block that names another one's triangles, or a sphere that leaves some
  // out, makes things vanish while one stands in front of them.
  it("sorts what it gets into blocks of ground that hold it", () => {
    const out = new NearDetailBuilder();
    for (const [x, reach, onRoad] of [
      [0, 100, false],
      [900, 100, false],
      [2, 100, false],
      [3, 300, false],
      // APART, though it is seen as far: a page can draw no roads.
      [4, 100, true],
    ] as const) {
      out.at({ x, y: 5 }, reach, onRoad).face(square(x, 5, 2), 0x102030);
    }
    const mesh = out.build();
    const blocks = Array.from(
      { length: mesh.blocks.length / NEAR_BLOCK_FIELDS },
      (_, i) => [...mesh.blocks.subarray(i * NEAR_BLOCK_FIELDS).slice(0, 8)],
    );
    expect(blocks.map(([, , , , ...rest]) => rest)).toEqual([
      [100, 0, 0, 12],
      [100, 0, 12, 6],
      [300, 0, 18, 6],
      [100, 1, 24, 6],
    ]);
    for (const [x, y, z, radius, , , start, count] of blocks) {
      for (const v of mesh.indices.subarray(start, start! + count!)) {
        const [px, py, pz] = mesh.positions.subarray(v * 3, v * 3 + 3);
        const away = Math.hypot(px! - x!, py! - y!, pz! - z!);
        expect(away).toBeLessThanOrEqual(radius! + 1e-3);
      }
    }
  });

  // Why this test matters: each vertex carries its own colour and reach; the
  // shader dissolves it by them, and a face the wrong way round is not drawn.
  it("keeps the colour, the reach and the side of a face", () => {
    const out = new NearDetailBuilder();
    out.at({ x: 0, y: 0 }, 120).face(square(0, 0), 0x0a0b0c);
    const mesh = out.build();
    expect([...mesh.paint.subarray(0, 4)]).toEqual([
      10,
      11,
      12,
      120 / REACH_UNIT_M,
    ]);
    expect(trianglesOf(mesh).every(({ up }) => up > 0)).toBe(true);
  });

  // Why this test matters: one NaN deletes the whole draw in three.js without
  // an error, so one broken height would take every detail of the city.
  it("leaves out a face with a broken number", () => {
    const out = new NearDetailBuilder();
    out.at({ x: 0, y: 0 }, 120).face(square(0, 0, Number.NaN), 1);
    expect(out.build()).toEqual({
      positions: new Float32Array(0),
      paint: new Uint8Array(0),
      indices: new Uint32Array(0),
      blocks: new Float32Array(0),
    });
    expect(() => new NearDetailBuilder().face(square(0, 0), 1)).toThrow("at()");
  });

  // Why this test matters: a box is seen from every side but below.
  it("closes a box all round and on top", () => {
    const out = new NearDetailBuilder();
    out.at({ x: 0, y: 0 }, 40);
    out.box({ x: 1, y: 2, h: 3 }, { x: 0, y: 1 }, [4, 2, 5], 0xffffff);
    const mesh = out.build();
    expect(mesh.indices.length / 3).toBe(10);
    const corners = trianglesOf(mesh).flatMap((t) => t.corners);
    const span = (k: "x" | "y" | "h") => [
      Math.min(...corners.map((c) => c[k])),
      Math.max(...corners.map((c) => c[k])),
    ];
    expect([span("x"), span("y"), span("h")]).toEqual([
      [0, 2],
      [0, 4],
      [3, 8],
    ]);
    // OUTWARD: seen from its middle every face turns its back.
    for (const {
      corners: [a, b, c],
    } of trianglesOf(mesh)) {
      const [u, v] = [b, c].map((p) => [p.x - a.x, p.y - a.y, p.h - a.h]);
      const n = [
        u![1]! * v![2]! - u![2]! * v![1]!,
        u![2]! * v![0]! - u![0]! * v![2]!,
        u![0]! * v![1]! - u![1]! * v![0]!,
      ];
      const out = [a.x - 1, a.y - 2, a.h - 5.5];
      expect(
        n[0]! * out[0]! + n[1]! * out[1]! + n[2]! * out[2]!,
      ).toBeGreaterThan(0);
    }
  });

  it("shades a colour without leaving its range", () => {
    expect(shade(0x804020, 0.5)).toBe(0x402010);
    expect(shade(0xf0f0f0, 2)).toBe(0xffffff);
  });
});
