import fc from "fast-check";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import {
  FOREST_MAX_HEIGHT_M,
  FOREST_MAX_WIDTH_M,
  packForestTrees,
  type ForestTreeFields,
} from "../mesh/forest-tile-pack.js";
import type { ForestTile } from "../mesh/forest-tiles.js";
import {
  FOREST_BROAD_CROWN,
  FOREST_BROAD_LIFT,
  FOREST_NEEDLE_LIFT_M,
  FOREST_TONE_SLOTS,
  forestCrownMatrix,
  forestExtentSphere,
  forestHandOffM,
  forestPlacementUniform,
  forestTileExtent,
  forestTreeInFrame,
  forestTreeRing,
  mixForestTones,
  partitionForestRun,
} from "./forest-geometry.js";

/**
 * Whatever the trees, the eye and the looks: the hand-off stays in its
 * dithered band; a tree inside 0.8 nearM is drawn near, a tree inside the
 * far edge and under the rank cap by some ring, and a tree past the far edge
 * by none; a tree outside the near prefix is never drawn near; the culling
 * sphere holds every crown; and each palette slot lies inside the looks'
 * tones it mixes.
 */

const treeArb: fc.Arbitrary<ForestTreeFields> = fc.record({
  x: fc.integer({ min: -30000, max: 30000 }).map((n) => n / 100),
  y: fc.integer({ min: -30000, max: 30000 }).map((n) => n / 100),
  groundM: fc.integer({ min: -100, max: 3000 }),
  heightM: fc
    .integer({ min: 10, max: FOREST_MAX_HEIGHT_M * 10 })
    .map((n) => n / 10),
  widthM: fc
    .integer({ min: 5, max: FOREST_MAX_WIDTH_M * 20 })
    .map((n) => n / 20),
  leaf: fc.constantFrom("broad" as const, "needle" as const),
  source: fc.constant("wood" as const),
  colourSeed: fc.integer({ min: 0, max: 255 }),
  yawRad: fc.double({ min: 0, max: 6.28, noNaN: true }),
  rank: fc.integer({ min: 0, max: 255 }),
  dither: fc.integer({ min: 0, max: 255 }),
  slot: fc.constant(0),
});

function tileOf(trees: readonly ForestTreeFields[]): ForestTile {
  const { words } = packForestTrees(trees);
  const broadleafCount = trees.filter((t) => t.leaf === "broad").length;
  return {
    key: "16/34000/22000",
    centre: { lat: 50, lng: 8 },
    broadleafCount,
    needleCount: trees.length - broadleafCount,
    words,
    counts: { wood: trees.length, orchard: 0, row: 0, clamped: 0 },
  };
}

describe("forest geometry properties", () => {
  it("hands off within 0.8-1.2 nearM, later for a larger dither byte", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 50, max: 1000 }),
        fc.integer({ min: 0, max: 254 }),
        (nearM, dither) => {
          const h = forestHandOffM(nearM, dither);
          expect(h).toBeGreaterThanOrEqual(0.8 * nearM - 1e-9);
          expect(h).toBeLessThanOrEqual(1.2 * nearM + 1e-9);
          expect(forestHandOffM(nearM, dither + 1)).toBeGreaterThan(h);
        },
      ),
    );
  });

  it("draws a tree near inside the low hand-off, in some ring inside the far edge under the rank cap, and none past the far edge", () => {
    fc.assert(
      fc.property(
        treeArb,
        fc.integer({ min: 100, max: 500 }),
        fc.integer({ min: 1, max: 256 }),
        fc.tuple(
          fc.integer({ min: -3000, max: 3000 }),
          fc.integer({ min: 0, max: 300 }),
          fc.integer({ min: -3000, max: 3000 }),
        ),
        (t, nearM, farRankLimit, [ex, ey, ez]) => {
          const words = tileOf([t]).words;
          const u = forestPlacementUniform({
            offsetX: 10,
            offsetY: -20,
            xScale: 0.7,
          });
          const ring = { nearM, farM: 2500, farRankLimit };
          const eye = new THREE.Vector3(ex, t.groundM + ey, ez);
          const got = forestTreeRing(words, 0, u, eye, ring, true);
          const d = forestTreeInFrame(words, 0, u).distanceTo(eye);
          // Away from the two edges by a float step, the answer is forced.
          const mustDraw = d < ring.farM - 0.01 && t.rank < farRankLimit;
          const mustSkip = d > ring.farM + 0.01;
          const mustNear = d < 0.8 * nearM - 0.01;
          expect(mustNear && got !== "near").toBe(false);
          expect(mustDraw && got === "none").toBe(false);
          expect(mustSkip && got !== "none").toBe(false);
          expect(forestTreeRing(words, 0, u, eye, ring, false)).toBe(
            got === "near" ? "none" : got,
          );
        },
      ),
    );
  });

  it("holds every crown of a tile in its culling sphere", () => {
    fc.assert(
      fc.property(
        fc.array(treeArb, { minLength: 1, maxLength: 12 }),
        (trees) => {
          const tile = tileOf(trees);
          const sphere = forestExtentSphere(forestTileExtent(tile)!);
          for (const t of trees) {
            const h = Math.min(t.heightM, FOREST_MAX_HEIGHT_M);
            const top =
              t.leaf === "needle"
                ? FOREST_NEEDLE_LIFT_M + h
                : (FOREST_BROAD_LIFT + FOREST_BROAD_CROWN) * h;
            const r = Math.min(t.widthM, FOREST_MAX_WIDTH_M) / 2;
            for (const dy of [0, top]) {
              for (const [dx, dz] of [
                [-r, 0],
                [r, 0],
                [0, -r],
                [0, r],
              ] as const) {
                const p = new THREE.Vector3(
                  t.x + dx,
                  t.groundM + dy,
                  -t.y + dz,
                );
                expect(sphere.distanceToPoint(p)).toBeLessThanOrEqual(0.05);
              }
            }
          }
        },
      ),
    );
  });

  it("mixes each palette slot inside the looks' tones", () => {
    const toneList = fc.array(fc.integer({ min: 0, max: 0xffffff }), {
      minLength: 1,
      maxLength: FOREST_TONE_SLOTS,
    });
    const lookArb = fc.record({
      forestBroadleafTones: toneList,
      forestNeedleTones: toneList,
    });
    fc.assert(
      fc.property(
        fc.array(fc.tuple(lookArb, fc.integer({ min: 0, max: 10 })), {
          minLength: 1,
          maxLength: 4,
        }),
        (pairs) => {
          const looks = pairs.map(([l]) => l);
          const raw = pairs.map(([, w]) => w);
          const sum = raw.reduce((a, b) => a + b, 0);
          const weights =
            sum === 0 ? raw.map(() => 1 / raw.length) : raw.map((w) => w / sum);
          const out = new Float32Array(2 * FOREST_TONE_SLOTS * 3);
          mixForestTones(looks, weights, out);
          const c = new THREE.Color();
          for (let slot = 0; slot < 2 * FOREST_TONE_SLOTS; slot++) {
            const needle = slot >= FOREST_TONE_SLOTS;
            const j = slot % FOREST_TONE_SLOTS;
            for (let ch = 0; ch < 3; ch++) {
              let lo = Infinity;
              let hi = -Infinity;
              for (const [k, look] of looks.entries()) {
                if (weights[k] === 0) continue;
                const tones = needle
                  ? look.forestNeedleTones
                  : look.forestBroadleafTones;
                c.setHex(tones[j % tones.length]!, THREE.SRGBColorSpace);
                const v = [c.r, c.g, c.b][ch]!;
                lo = Math.min(lo, v);
                hi = Math.max(hi, v);
              }
              const got = out[slot * 3 + ch]!;
              expect(got).toBeGreaterThanOrEqual(lo - 1e-5);
              expect(got).toBeLessThanOrEqual(hi + 1e-5);
            }
          }
        },
      ),
    );
  });
  // WHY: the detail set's close and mid lists are what each crown shape
  // draws. Every tree must land in exactly one list, in the run's order, and
  // in the close one exactly when its foot is within its dithered hand-off of
  // the eye by the same decode the near ring's hand-off uses; otherwise a
  // tree would vanish, draw twice or switch shape at the wrong distance.
  it("puts each tree of a run in exactly one list, close by the shared decode", () => {
    fc.assert(
      fc.property(
        fc.array(treeArb, { minLength: 1, maxLength: 24 }),
        fc.record({
          x: fc.integer({ min: -500, max: 500 }),
          y: fc.integer({ min: -200, max: 200 }),
          z: fc.integer({ min: -500, max: 500 }),
          w: fc.double({ min: 0.5, max: 1.5, noNaN: true }),
        }),
        fc.record({
          x: fc.integer({ min: -600, max: 600 }),
          y: fc.integer({ min: -200, max: 3200 }),
          z: fc.integer({ min: -600, max: 600 }),
        }),
        fc.integer({ min: 10, max: 400 }),
        (trees, u, e, detailM) => {
          const { words } = tileOf(trees);
          const uniform = new THREE.Vector4(u.x, u.y, u.z, u.w);
          const eye = new THREE.Vector3(e.x, e.y, e.z);
          const n = words.length / 4;
          const close = new Uint32Array(words.length);
          const mid = new Uint32Array(words.length);
          const counts = partitionForestRun(
            words,
            uniform,
            eye,
            detailM,
            close,
            mid,
          );
          const want: number[] = [];
          const rest: number[] = [];
          for (let i = 0; i < n; i++) {
            const dither = ((words[i * 4 + 3] ?? 0) >>> 16) & 0xff;
            const near =
              forestTreeInFrame(words, i, uniform).distanceTo(eye) <=
              forestHandOffM(detailM, dither);
            (near ? want : rest).push(...words.subarray(i * 4, i * 4 + 4));
          }
          expect(counts.close.count).toBe(want.length / 4);
          expect(counts.mid.count).toBe(rest.length / 4);
          expect(Array.from(close.subarray(0, want.length))).toEqual(want);
          expect(Array.from(mid.subarray(0, rest.length))).toEqual(rest);
        },
      ),
    );
  });

  // WHY: the renderer uploads only the span of records a sort reports as
  // changed. A changed record outside the span would leave the GPU drawing
  // an old tree there, in the wrong place, until the list happens to change
  // again; a span wider than the changes would upload for nothing.
  it("reports exactly the span of records a second sort changed", () => {
    const eyeArb = fc.record({
      x: fc.integer({ min: -400, max: 400 }),
      z: fc.integer({ min: -400, max: 400 }),
    });
    fc.assert(
      fc.property(
        fc.array(treeArb, { minLength: 1, maxLength: 24 }),
        eyeArb,
        eyeArb,
        fc.integer({ min: 10, max: 400 }),
        (trees, a, b, detailM) => {
          const { words } = tileOf(trees);
          const uniform = new THREE.Vector4(0, 0, 0, 1);
          const close = new Uint32Array(words.length);
          const mid = new Uint32Array(words.length);
          const sort = (e: { x: number; z: number }) =>
            partitionForestRun(
              words,
              uniform,
              new THREE.Vector3(e.x, 0, e.z),
              detailM,
              close,
              mid,
            );
          sort(a);
          const before = { close: close.slice(), mid: mid.slice() };
          const second = sort(b);
          const held = { close, mid };
          for (const name of ["close", "mid"] as const) {
            const changed: number[] = [];
            for (let i = 0; i < words.length / 4; i++) {
              const at = [0, 1, 2, 3].map((w) => i * 4 + w);
              if (at.some((k) => held[name][k] !== before[name][k])) {
                changed.push(i);
              }
            }
            const { from, to } = second[name];
            expect([from, to]).toEqual(
              changed.length === 0 ? [0, 0] : [changed[0], changed.at(-1)! + 1],
            );
          }
        },
      ),
    );
  });
});

describe("forestCrownMatrix", () => {
  /**
   * The shadow's crown against the vertex shader's rule written out: scaled,
   * turned by `forestYaw`, lifted. A turn the other way shows as shadows that
   * do not fit their crowns, on uneven shapes only.
   */
  it("places a crown's corners where the shader does", () => {
    const unit = fc.double({ min: -1, max: 1, noNaN: true });
    fc.assert(
      fc.property(treeArb, fc.tuple(unit, unit, unit), (tree, [x, y, z]) => {
        const { words } = tileOf([tree]);
        const tile = new THREE.Vector4(120, 5, -80, 1.001);
        const needle = tree.leaf === "needle";
        const yaw = ((words[3]! & 0xff) * 2 * Math.PI) / 256;
        const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
        const [w, h] = [tree.widthM, tree.heightM];
        const [lx, ly, lz] = [
          x * w,
          y * (needle ? h : FOREST_BROAD_CROWN * h),
          z * w,
        ];
        const want = forestTreeInFrame(words, 0, tile)
          .clone()
          .add(
            new THREE.Vector3(
              lx * c + lz * s,
              ly + (needle ? FOREST_NEEDLE_LIFT_M : FOREST_BROAD_LIFT * h),
              -lx * s + lz * c,
            ),
          );
        const got = new THREE.Vector3(x, y, z).applyMatrix4(
          forestCrownMatrix(words, 0, tile, new THREE.Matrix4()),
        );
        expect(got.distanceTo(want)).toBeLessThan(1e-2);
      }),
    );
  });
});
