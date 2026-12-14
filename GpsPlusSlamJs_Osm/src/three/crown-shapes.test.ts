import * as THREE from "three";
import { describe, expect, it } from "vitest";

import {
  clusterCrown,
  detailCrown,
  detailFir,
  tieredFir,
} from "./crown-shapes.js";

/**
 * WHY THESE TESTS MATTER. The forest renderer scales every crown by the
 * tree's width and crown height and multiplies its grey shade by the tree's
 * tone, so a crown that leaves the unit box, loses its shade or opens a hole
 * would show as a tree too wide, a flat colour or a see-through crown, on
 * every tree that wears it. The triangle counts are what each tree costs.
 */

const SHAPES = [
  ["tieredFir", tieredFir, 42],
  ["detailFir", detailFir, 72],
  ["clusterCrown", clusterCrown, 60],
  ["detailCrown", detailCrown, 100],
] as const;

const key = (g: THREE.BufferAttribute, i: number): string =>
  [g.getX(i), g.getY(i), g.getZ(i)].map((v) => v.toFixed(5)).join(",");

describe.each(SHAPES)("%s", (_name, build, triangles) => {
  const crown = build();
  const position = crown.getAttribute("position") as THREE.BufferAttribute;

  // WHY: the triangles a tree draws are the ring's vertex cost per tree.
  it(`has ${triangles} triangles, non-indexed, with normals and a shade`, () => {
    expect(crown.index).toBeNull();
    expect(position.count).toBe(triangles * 3);
    expect(crown.getAttribute("normal").count).toBe(position.count);
    expect(crown.getAttribute("color").count).toBe(position.count);
  });

  // WHY: the shader takes the crown as unit sized (foot 0, top 1, radius
  // 0.5); outside it a tree would stand wider or taller than its record.
  it("fills the unit box", () => {
    let minY = Infinity;
    let maxY = -Infinity;
    let maxR = 0;
    for (let i = 0; i < position.count; i++) {
      minY = Math.min(minY, position.getY(i));
      maxY = Math.max(maxY, position.getY(i));
      maxR = Math.max(maxR, Math.hypot(position.getX(i), position.getZ(i)));
    }
    expect(minY).toBeCloseTo(0, 5);
    expect(maxY).toBeCloseTo(1, 5);
    expect(maxR).toBeCloseTo(0.5, 5);
  });

  // WHY: the tone multiplies this grey, so the crown reads darker
  // underneath exactly as today's crowns do.
  it("shades each vertex 0.86 + 0.18 y", () => {
    const colour = crown.getAttribute("color");
    for (let i = 0; i < position.count; i++) {
      const shade = 0.86 + 0.18 * position.getY(i);
      expect(colour.getX(i)).toBeCloseTo(shade, 5);
      expect(colour.getZ(i)).toBeCloseTo(shade, 5);
    }
  });

  // WHY: a hole or an inside-out face would show through the crown. Each
  // edge of a closed surface wound one way is used once in each direction,
  // and an outward winding encloses a positive volume.
  it("is closed and wound outward", () => {
    const edges = new Map<string, number>();
    let volume = 0;
    const p = new THREE.Vector3();
    const q = new THREE.Vector3();
    const r = new THREE.Vector3();
    for (let t = 0; t < position.count; t += 3) {
      const ids = [
        key(position, t),
        key(position, t + 1),
        key(position, t + 2),
      ];
      for (let k = 0; k < 3; k++) {
        const e = `${ids[k]}>${ids[(k + 1) % 3]}`;
        edges.set(e, (edges.get(e) ?? 0) + 1);
      }
      p.fromBufferAttribute(position, t);
      q.fromBufferAttribute(position, t + 1);
      r.fromBufferAttribute(position, t + 2);
      volume += p.dot(q.clone().cross(r)) / 6;
    }
    for (const [e, n] of edges) {
      const [a, b] = e.split(">");
      expect(n, e).toBe(1);
      expect(edges.get(`${b}>${a}`), e).toBe(1);
    }
    expect(volume).toBeGreaterThan(0);
  });

  // WHY: every tree wears the one shared crown; the same seed must give
  // the same crown on every load, and the seed must be what varies it.
  it("is the same crown for the same seed and another for another", () => {
    expect(Array.from(build(1).getAttribute("position").array)).toEqual(
      Array.from(position.array),
    );
    expect(Array.from(build(2).getAttribute("position").array)).not.toEqual(
      Array.from(position.array),
    );
  });
});
