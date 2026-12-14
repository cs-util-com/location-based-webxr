// Tests for the forest tree shape prototype: the crown builders in
// public/prototypes/forest-tree-shapes/tree-shapes.js and the variant catalog
// in variants.js. The comparison page imports both without a build, so the
// test loads them the same way, by URL.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { BufferGeometry } from "three";

type Builder = (options?: { seed?: number }) => BufferGeometry;
interface ShapeEntry {
  leaf: "needle" | "broad";
  triangles: number;
  width: [number, number];
  build: Builder;
}
interface Ring {
  shape: string;
  untilM: number;
}
interface Variant {
  id: string;
  name: string;
  note: string;
  needle: Ring[];
  broad: Ring[];
}
interface LeafCost {
  closeTriangles: number;
  perHa: number;
  nearRing: number;
  vertexWorkPerTree: number;
}

const folder = "../public/prototypes/forest-tree-shapes/";
const shapes = (await import(
  /* @vite-ignore */ new URL(`${folder}tree-shapes.js`, import.meta.url).href
)) as unknown as {
  TREE_SHAPES: Record<string, ShapeEntry>;
  revolvedCrown: (sides: number, rings: [number, number][]) => BufferGeometry;
};
const catalog = (await import(
  /* @vite-ignore */ new URL(`${folder}variants.js`, import.meta.url).href
)) as unknown as {
  NEAR_M: number;
  DETAIL_M: number;
  DEFAULT_DENSITY_PER_HA: number;
  VARIANTS: Variant[];
  variantCost: (
    v: Variant,
    density?: number,
  ) => { needle: LeafCost; broad: LeafCost };
  leafCost: (rings: Ring[], density: number) => LeafCost;
};

const positionsOf = (g: BufferGeometry): number[] =>
  Array.from(g.getAttribute("position").array as ArrayLike<number>);

function triangleAreas(p: number[]): number[] {
  const areas: number[] = [];
  for (let i = 0; i < p.length; i += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = p.slice(i, i + 9) as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    const ux = bx - ax,
      uy = by - ay,
      uz = bz - az;
    const vx = cx - ax,
      vy = cy - ay,
      vz = cz - az;
    const nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    areas.push(0.5 * Math.hypot(nx, ny, nz));
  }
  return areas;
}

/** Counts, per undirected edge, how many triangles use it. */
function edgeUse(p: number[]): Map<string, number> {
  const key = (i: number) =>
    `${p[i]!.toFixed(5)},${p[i + 1]!.toFixed(5)},${p[i + 2]!.toFixed(5)}`;
  const use = new Map<string, number>();
  for (let t = 0; t < p.length; t += 9) {
    const corners = [key(t), key(t + 3), key(t + 6)];
    for (let e = 0; e < 3; e++) {
      const a = corners[e]!;
      const b = corners[(e + 1) % 3]!;
      const edge = a < b ? `${a}|${b}` : `${b}|${a}`;
      use.set(edge, (use.get(edge) ?? 0) + 1);
    }
  }
  return use;
}

/** Signed volume by the divergence theorem: above 0 when wound outward. */
function signedVolume(p: number[]): number {
  let v = 0;
  for (let i = 0; i < p.length; i += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = p.slice(i, i + 9) as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    v +=
      (ax * (by * cz - bz * cy) -
        ay * (bx * cz - bz * cx) +
        az * (bx * cy - by * cx)) /
      6;
  }
  return v;
}

const entries = Object.entries(shapes.TREE_SHAPES);
const seeded = new Set([
  "tieredFir",
  "leaningFir",
  "detailFir",
  "clusterCrown",
  "facetedCrown",
  "detailCrown",
]);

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
        let minY = Infinity,
          maxY = -Infinity,
          maxR = 0;
        for (let i = 0; i < p.length; i += 3) {
          minY = Math.min(minY, p[i + 1]!);
          maxY = Math.max(maxY, p[i + 1]!);
          maxR = Math.max(maxR, Math.hypot(p[i]!, p[i + 2]!));
        }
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

  it.each(entries.filter(([name]) => seeded.has(name)))(
    "%s stays in its box and closed for any seed",
    (_name, entry) => {
      // WHY: some jittered crowns are not refitted to the unit box, so they
      // meet the 0.5 radius limit only through their margins; a seed the
      // three fixed ones miss must not push a crown past it or open a seam.
      fc.assert(
        fc.property(fc.integer({ min: 0, max: 2 ** 31 - 1 }), (seed) => {
          const p = positionsOf(entry.build({ seed }));
          let minY = Infinity,
            maxY = -Infinity,
            maxR = 0;
          for (let i = 0; i < p.length; i += 3) {
            minY = Math.min(minY, p[i + 1]!);
            maxY = Math.max(maxY, p[i + 1]!);
            maxR = Math.max(maxR, Math.hypot(p[i]!, p[i + 2]!));
          }
          expect(minY).toBeCloseTo(0, 5);
          expect(maxY).toBeCloseTo(1, 5);
          expect(2 * maxR).toBeLessThanOrEqual(entry.width[1] + 1e-6);
          expect(2 * maxR).toBeGreaterThanOrEqual(entry.width[0]);
          expect(Math.min(...triangleAreas(p))).toBeGreaterThan(1e-5);
          for (const count of edgeUse(p).values()) expect(count).toBe(2);
          expect(signedVolume(p)).toBeGreaterThan(0);
        }),
        { numRuns: 200 },
      );
    },
  );

  it.each(entries)(
    "%s carries flat normals and the height shade",
    (_name, entry) => {
      // WHY: the renderer borrows the crown's normal and color attributes as
      // they are; a missing one breaks the near material, a shade outside
      // 0.86..1.04 changes the forest's tone against today's.
      const g = entry.build({ seed: 3 });
      expect(g.getAttribute("normal").count).toBe(
        g.getAttribute("position").count,
      );
      const c = Array.from(g.getAttribute("color").array as ArrayLike<number>);
      expect(Math.min(...c)).toBeGreaterThanOrEqual(0.86 - 1e-6);
      expect(Math.max(...c)).toBeLessThanOrEqual(1.04 + 1e-6);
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
});

describe("tree shape variants", () => {
  it("lists A to G, each naming known shapes of the right leaf form", () => {
    // WHY: the page's switcher and labels come from this list; a variant
    // pointing at a broadleaf shape for its firs would mislead the choice.
    expect(catalog.VARIANTS.map((v) => v.id)).toEqual([
      "A",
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

  it("counts every ring's vertex work for the close-up variant", () => {
    // WHY: the renderer collapses an undrawn instance instead of skipping it,
    // so a detail ring makes every near tree pay the detail crown's vertices.
    const g = catalog.variantCost(
      catalog.VARIANTS.find((v) => v.id === "G")!,
      60,
    );
    expect(g.needle.vertexWorkPerTree).toBe(3 * (72 + 42));
    const inner = (Math.PI * 120 * 120) / 10000;
    const outer = (Math.PI * 400 * 400) / 10000 - inner;
    expect(g.needle.nearRing).toBe(
      Math.round(inner * 60 * 72 + outer * 60 * 42),
    );
  });

  it("refuses a density of zero", () => {
    // WHY: a zero or missing density would print a cost of 0 as if it were cheap.
    expect(() => catalog.leafCost(catalog.VARIANTS[0]!.needle, 0)).toThrow(
      RangeError,
    );
  });
});
