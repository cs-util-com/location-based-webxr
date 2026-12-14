import fc from "fast-check";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import {
  clusterCrown,
  detailCrown,
  detailFir,
  tieredFir,
} from "./crown-shapes.js";

/**
 * WHY THESE PROPERTIES MATTER. Each crown shape takes a seed, and its jitter
 * and droop come from that seed, so the unit contract must hold for every
 * seed, not only for the one the unit tests build: a seed that opened a
 * hole, turned a face inside out or left the unit box would show on every
 * tree of a forest that loads with it. For the skirted conifers the apex
 * faces must face up and the underside faces down: a rim drooped past the
 * underside's centre would fold the skirt through itself while every edge
 * still pairs up.
 */

const SHAPES = [
  ["tieredFir", tieredFir, true],
  ["detailFir", detailFir, true],
  ["clusterCrown", clusterCrown, false],
  ["detailCrown", detailCrown, false],
] as const;

const seedArb = fc.integer({ min: -1_000_000, max: 1_000_000 });

const key = (g: THREE.BufferAttribute, i: number): string =>
  [g.getX(i), g.getY(i), g.getZ(i)].map((v) => v.toFixed(5)).join(",");

/** Unit box, shade, closed edges and positive volume, or the first breach. */
function contractBreach(crown: THREE.BufferGeometry): string | undefined {
  return boxBreach(crown) ?? closedBreach(crown);
}

/** The unit box and the shade, or the first breach. */
function boxBreach(crown: THREE.BufferGeometry): string | undefined {
  const position = crown.getAttribute("position") as THREE.BufferAttribute;
  const colour = crown.getAttribute("color");
  let minY = Infinity;
  let maxY = -Infinity;
  let maxR = 0;
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
    maxR = Math.max(maxR, Math.hypot(position.getX(i), position.getZ(i)));
    if (Math.abs(colour.getX(i) - (0.86 + 0.18 * y)) > 1e-5) {
      return `shade at ${i}`;
    }
  }
  if (Math.abs(minY) > 1e-5 || Math.abs(maxY - 1) > 1e-5) return "height";
  return Math.abs(maxR - 0.5) > 1e-5 ? "radius" : undefined;
}

/** Each edge once in each direction and a positive volume, or the breach. */
function closedBreach(crown: THREE.BufferGeometry): string | undefined {
  const position = crown.getAttribute("position") as THREE.BufferAttribute;
  const edges = new Map<string, number>();
  let volume = 0;
  const p = new THREE.Vector3();
  const q = new THREE.Vector3();
  const r = new THREE.Vector3();
  for (let t = 0; t < position.count; t += 3) {
    const ids = [key(position, t), key(position, t + 1), key(position, t + 2)];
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
    if (n !== 1 || edges.get(`${b}>${a}`) !== 1) return `edge ${e}`;
  }
  return volume > 0 ? undefined : "volume";
}

/**
 * A skirted crown's faces in build order alternate apex face, underside
 * face; the apex face's normal must point up and the underside's down.
 */
function skirtBreach(crown: THREE.BufferGeometry): string | undefined {
  const position = crown.getAttribute("position") as THREE.BufferAttribute;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let t = 0; t < position.count; t += 3) {
    a.fromBufferAttribute(position, t);
    b.fromBufferAttribute(position, t + 1);
    c.fromBufferAttribute(position, t + 2);
    const ny = b.clone().sub(a).cross(c.clone().sub(a)).y;
    const apexFace = (t / 3) % 2 === 0;
    if (apexFace ? ny <= 0 : ny >= 0) return `face ${t / 3}`;
  }
  return undefined;
}

describe("crown shape properties", () => {
  it.each(SHAPES)(
    "%s meets the unit crown contract for every seed",
    (_name, build, skirted) => {
      fc.assert(
        fc.property(seedArb, (seed) => {
          const crown = build(seed);
          expect(contractBreach(crown)).toBeUndefined();
          expect(skirted ? skirtBreach(crown) : undefined).toBeUndefined();
          crown.dispose();
        }),
        { numRuns: 60 },
      );
    },
  );
});
