// Tests for the forest tree shape prototype: the crown builders in
// public/prototypes/forest-tree-shapes/tree-shapes.js and the variant catalog
// in variants.js. The comparison page imports both without a build, so the
// support module loads them the same way, by URL.
import { describe, expect, it } from "vitest";

import {
  catalog,
  crownBounds,
  edgeUse,
  entries,
  faceNormal,
  positionsOf,
  seeded,
  shapes,
  signedVolume,
  triangleAreas,
} from "./test-support/forest-tree-shapes.js";
import type { Variant } from "./test-support/forest-tree-shapes.js";

describe("tree shape builders", () => {
  it.each(entries)(
    "%s has the triangle count the cost table states",
    (_name, entry) => {
      // WHY: the triangle count is the cost the phone pays per tree, and the
      // page's table and the choice between variants rest on it.
      const g = entry.build({ seed: 7 });
      expect(g.index).toBeNull();
      expect(g.getAttribute("position").count).toBe(entry.triangles * 3);
    },
  );

  it.each(entries)("%s has no degenerate triangle", (_name, entry) => {
    // WHY: a zero-area triangle gets a NaN normal from computeVertexNormals,
    // which lights as a black or flickering facet on some GPUs.
    const areas = triangleAreas(positionsOf(entry.build({ seed: 7 })));
    expect(Math.min(...areas)).toBeGreaterThan(1e-5);
  });

  it.each(entries)(
    "%s fills the unit crown box: height 0..1, width in its range",
    (_name, entry) => {
      // WHY: the renderer scales the unit crown by the tree's width and crown
      // height; a crown off the unit box draws trees bigger or smaller than
      // the tile data says, or floating above their trunks.
      for (const seed of [1, 7, 99]) {
        const p = positionsOf(entry.build({ seed }));
        const { minY, maxY, maxR } = crownBounds(p);
        expect(minY).toBeCloseTo(0, 5);
        expect(maxY).toBeCloseTo(1, 5);
        expect(2 * maxR).toBeLessThanOrEqual(entry.width[1] + 1e-6);
        expect(2 * maxR).toBeGreaterThanOrEqual(entry.width[0]);
      }
    },
  );

  it.each(entries)("%s is deterministic for a seed", (_name, entry) => {
    // WHY: every tree of a forest borrows one shared crown, and a map that
    // reloads must look the same; a crown that changes per build would make
    // the forest shimmer between visits.
    expect(positionsOf(entry.build({ seed: 5 }))).toEqual(
      positionsOf(entry.build({ seed: 5 })),
    );
  });

  it.each(entries.filter(([name]) => seeded.has(name)))(
    "%s varies with the seed",
    (_name, entry) => {
      // WHY: the jittered shapes promise a seeded unevenness; a builder that
      // ignored its seed would hide that behind the same crown every time.
      expect(positionsOf(entry.build({ seed: 5 }))).not.toEqual(
        positionsOf(entry.build({ seed: 6 })),
      );
    },
  );

  it.each(entries)("%s is closed and wound outward", (_name, entry) => {
    // WHY: the crown material culls back faces, so an open edge shows a hole
    // into the crown and an inward winding shows the crown's inside.
    const p = positionsOf(entry.build({ seed: 3 }));
    for (const count of edgeUse(p).values()) expect(count).toBe(2);
    expect(signedVolume(p)).toBeGreaterThan(0);
  });

  it.each(entries)(
    "%s carries flat normals and the height shade",
    (_name, entry) => {
      // WHY: the renderer borrows the crown's normal and color attributes as
      // they are. A zero or bent normal lights a facet black or smooth; a
      // shade other than today's 0.86 + 0.18 * y changes the forest's tone
      // from foot to top against today's crowns.
      const g = entry.build({ seed: 3 });
      const p = positionsOf(g);
      const n = Array.from(g.getAttribute("normal").array as ArrayLike<number>);
      const c = Array.from(g.getAttribute("color").array as ArrayLike<number>);
      expect(n.length).toBe(p.length);
      expect(c.length).toBe(p.length);
      for (let t = 0; t < p.length; t += 9) {
        const face = faceNormal(p.slice(t, t + 9));
        for (let v = t; v < t + 9; v += 3) {
          const dot =
            n[v]! * face[0] + n[v + 1]! * face[1] + n[v + 2]! * face[2];
          expect(dot).toBeCloseTo(1, 4);
          const shade = 0.86 + 0.18 * p[v + 1]!;
          expect(c[v]).toBeCloseTo(shade, 5);
          expect(c[v + 1]).toBeCloseTo(shade, 5);
          expect(c[v + 2]).toBeCloseTo(shade, 5);
        }
      }
    },
  );

  it("the reference fir is the library's needle crown point for point", () => {
    // WHY: variant A is the yardstick every other variant is judged against,
    // so it has to be the crown the map draws today: crownHull(7, [[0.03, 0.5]]).
    const p = positionsOf(shapes.TREE_SHAPES.referenceFir!.build());
    expect(p.length).toBe(14 * 9);
    // First triangle of crownHull: the foot pole, ring point 0, ring point 1.
    expect(p.slice(0, 9).map((v) => +v.toFixed(5))).toEqual(
      [
        0,
        0,
        0,
        0.5,
        0.03,
        0,
        0.5 * Math.cos((2 * Math.PI) / 7),
        0.03,
        0.5 * Math.sin((2 * Math.PI) / 7),
      ].map((v) => +v.toFixed(5)),
    );
  });

  it("the reference broadleaf turns its odd bands the library's way", () => {
    // WHY: crownHull splits an odd band's quads along the other diagonal,
    // because odd rings sit half a step round. The reference broadleaf must
    // keep that order, or variant A is not the crown the map draws today.
    // Band 1 starts after 8 foot and 8 top triangles and the 16 of band 0.
    const p = positionsOf(shapes.TREE_SHAPES.referenceBroadleaf!.build());
    const ringPoint = (y: number, r: number, step: number): number[] => {
      const a = (step / 8) * Math.PI * 2;
      return [r * Math.cos(a), y, r * Math.sin(a)];
    };
    // Ring 1 (y 0.38, r 0.49) is half a step round; ring 2 (y 0.64) is not.
    const expected = [
      ...ringPoint(0.38, 0.49, 0.5),
      ...ringPoint(0.64, 0.48, 1),
      ...ringPoint(0.38, 0.49, 1.5),
    ];
    expect(p.slice(32 * 9, 33 * 9).map((v) => +v.toFixed(5))).toEqual(
      expected.map((v) => +v.toFixed(5)),
    );
  });
});

describe("tree shape variants", () => {
  it("lists A, A wide and B to G, each naming known shapes of the right leaf form", () => {
    // WHY: the page's switcher and labels come from this list; a variant
    // pointing at a broadleaf shape for its firs would mislead the choice.
    expect(catalog.VARIANTS.map((v) => v.id)).toEqual([
      "A",
      "A wide",
      "B",
      "C",
      "D",
      "E",
      "F",
      "G",
    ]);
    for (const v of catalog.VARIANTS) {
      for (const [leaf, rings] of [
        ["needle", v.needle],
        ["broad", v.broad],
      ] as const) {
        for (const r of rings)
          expect(shapes.TREE_SHAPES[r.shape]?.leaf).toBe(leaf);
        expect(rings.at(-1)!.untilM).toBe(catalog.NEAR_M);
      }
    }
  });

  it("costs today's fir at 14 triangles a tree and 840 a hectare at 60 trees", () => {
    // WHY: the cost table is the frame budget's input; the reference row must
    // match the renderer's numbers or every comparison is off.
    expect(catalog.DEFAULT_DENSITY_PER_HA).toBe(60);
    const a = catalog.variantCost(catalog.VARIANTS[0]!);
    expect(a.needle).toMatchObject({
      closeTriangles: 14,
      perHa: 840,
      vertexWorkPerTree: 42,
    });
    expect(a.needle.nearRing).toBe(Math.round(Math.PI * 16 * 60 * 14));
    expect(a.broad.perHa).toBe(64 * 60);
  });

  it("A wide is today's meshes with fir widths half the data's heights", () => {
    // WHY: A wide asks whether wider data alone fixes the pointy firs. It must
    // draw A's meshes at A's cost, and its width range must be half of the
    // firs' 13-22 m height range (width and height are drawn apart, as in
    // the tile data), or the page compares a different question.
    const [a, wide] = catalog.VARIANTS as [Variant, Variant];
    expect(wide.needle).toEqual(a.needle);
    expect(wide.broad).toEqual(a.broad);
    expect(wide.needleWidthM).toEqual([13 / 2, 22 / 2]);
    expect(catalog.variantCost(wide)).toEqual(catalog.variantCost(a));
  });

  it("counts every ring's vertex work for the close-up variant", () => {
    // WHY: the renderer collapses an undrawn instance instead of skipping it,
    // so a detail ring makes every near tree pay the detail crown's vertices.
    const g = catalog.variantCost(
      catalog.VARIANTS.find((v) => v.id === "G")!,
      60,
    );
    // The tree nearest the eye wears the detail crown, not the outer one.
    expect(g.needle.closeTriangles).toBe(72);
    expect(g.broad.closeTriangles).toBe(100);
    expect(g.needle.perHa).toBe(72 * 60);
    expect(g.needle.vertexWorkPerTree).toBe(3 * (72 + 42));
    const inner = (Math.PI * 120 * 120) / 10000;
    const outer = (Math.PI * 400 * 400) / 10000 - inner;
    expect(g.needle.nearRing).toBe(
      Math.round(inner * 60 * 72 + outer * 60 * 42),
    );
  });

  it("refuses a leaf form without rings", () => {
    // WHY: a variant with no ring for a leaf form would cost nothing and draw
    // nothing; the catalog says so at once instead of printing a free row.
    expect(() => catalog.leafCost([], 60)).toThrow(
      new TypeError("a leaf form needs at least one ring"),
    );
  });

  it("refuses a density of zero", () => {
    // WHY: a zero or missing density would print a cost of 0 as if it were cheap.
    expect(() => catalog.leafCost(catalog.VARIANTS[0]!.needle, 0)).toThrow(
      RangeError,
    );
  });
});
